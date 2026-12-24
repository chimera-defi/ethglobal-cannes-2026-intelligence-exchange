import { randomUUID } from 'crypto';
import { spawn } from 'child_process';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { and, eq, sql } from 'drizzle-orm';
import { AcceptanceCheckSchema, type AcceptanceCheck } from 'intelligence-exchange-cannes-shared';
import { db } from '../db/client';
import { agentCards, agentClassReputation, claims, jobs, submissions } from '../db/schema';
import { httpError } from './errors';
import { deriveDeterministicAddress } from './identityService';
import { acceptJob } from './jobService';
import { logJobEvent } from './jobEvents';

/** Reviewer of record for machine-verified acceptances. Never a poster or worker. */
export const VERIFIER_ADDRESS = deriveDeterministicAddress('broker-verifier');

export type CheckOutcome = 'passed' | 'failed' | 'inconclusive';
export type CheckRunner = (check: AcceptanceCheck, files: Record<string, string>) => Promise<CheckOutcome>;

/** Read `{"files":{path: content}}` from the first data: JSON artifact. Only the
 *  check's editablePaths may be supplied, so a worker cannot replace the test. */
export function parsePatch(artifactUris: string[], editablePaths: string[]): Record<string, string> | null {
  const uri = artifactUris.find((u) => u.startsWith('data:application/json'));
  if (!uri) return null;
  try {
    const comma = uri.indexOf(',');
    const body = uri.slice(comma + 1);
    const text = uri.slice(0, comma).endsWith(';base64')
      ? Buffer.from(body, 'base64').toString('utf8')
      : decodeURIComponent(body);
    const files = (JSON.parse(text) as { files?: unknown }).files;
    if (!files || typeof files !== 'object') return null;
    const entries = Object.entries(files);
    if (!entries.length) return null;
    if (!entries.every(([path, content]) => editablePaths.includes(path) && typeof content === 'string')) return null;
    return Object.fromEntries(entries) as Record<string, string>;
  } catch {
    return null;
  }
}

/** Run the check in a throwaway container: no network, no env, read-only, capped.
 *  Without VERIFIER_SANDBOX_IMAGE nothing runs; untrusted code never runs on the host. */
export const dockerRunner: CheckRunner = async (check, files) => {
  const image = process.env.VERIFIER_SANDBOX_IMAGE;
  if (!image) return 'inconclusive';
  const dir = await mkdtemp(join(tmpdir(), 'iex-verify-'));
  const name = `iex-verify-${randomUUID()}`;
  try {
    await chmod(dir, 0o755);
    for (const [path, content] of Object.entries(files)) {
      await mkdir(dirname(join(dir, path)), { recursive: true, mode: 0o755 });
      await writeFile(join(dir, path), content, { mode: 0o644 });
    }
    const args = ['run', '--rm', '--name', name, '--network', 'none', '--read-only', '--tmpfs', '/tmp',
      '--memory', '256m', '--cpus', '1', '--pids-limit', '128', '--cap-drop', 'ALL',
      '--security-opt', 'no-new-privileges', '--user', '65534:65534',
      '-v', `${dir}:/work:ro`, '-w', '/work', '--entrypoint', 'sh', image, '-c', check.command];
    return await new Promise<CheckOutcome>((resolve) => {
      let timedOut = false;
      const child = spawn('docker', args, { stdio: 'ignore' });
      const timer = setTimeout(() => {
        timedOut = true;
        spawn('docker', ['kill', name], { stdio: 'ignore' });
      }, Number(process.env.VERIFIER_TIMEOUT_MS ?? 60_000));
      child.on('error', () => { clearTimeout(timer); resolve('inconclusive'); });
      child.on('close', (code) => {
        clearTimeout(timer);
        // 125 = docker itself failed (image, daemon): not the worker's fault.
        resolve(timedOut ? 'failed' : code === 0 ? 'passed' : code === 125 ? 'inconclusive' : 'failed');
      });
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};

let runner: CheckRunner = dockerRunner;
export function setCheckRunnerForTests(next: CheckRunner | null) {
  runner = next ?? dockerRunner;
}

async function recordOutcome(fingerprint: string, taskClass: string, workerId: string, passed: boolean) {
  const [card] = await db.select().from(agentCards)
    .where(and(eq(agentCards.accountAddress, workerId.toLowerCase()), eq(agentCards.fingerprint, fingerprint)));
  const t = agentClassReputation;
  await db.insert(t).values({
    fingerprint, taskClass, model: card?.model ?? 'unknown', harness: card?.harness ?? 'unknown',
    passed: passed ? 1 : 0, failed: passed ? 0 : 1, updatedAt: new Date(),
  }).onConflictDoUpdate({
    target: [t.fingerprint, t.taskClass, t.model, t.harness],
    set: {
      passed: sql`${t.passed} + ${passed ? 1 : 0}`,
      failed: sql`${t.failed} + ${passed ? 0 : 1}`,
      updatedAt: new Date(),
    },
  });
}

/** Verify a submitted agent task. Pass: auto-accept and settle. Fail: rework, no
 *  payout. Inconclusive: stays submitted so it can be re-run. */
export async function verifyAndSettle(jobId: string) {
  const [job] = await db.select().from(jobs).where(eq(jobs.jobId, jobId));
  if (!job) throw httpError('Job not found', 404, 'JOB_NOT_FOUND');
  if (!job.taskClass) throw httpError('Job has no registered check', 409, 'JOB_NOT_AUTO_VERIFIABLE');
  if (job.status !== 'submitted' || !job.activeClaimId) {
    throw httpError(`Job not in submitted state: ${job.status}`, 409, 'JOB_NOT_REVIEWABLE');
  }
  const [sub] = await db.select().from(submissions).where(eq(submissions.claimId, job.activeClaimId));
  if (!sub?.agentFingerprint) throw httpError('Submission missing', 409, 'AGENT_FINGERPRINT_REQUIRED');

  const check = AcceptanceCheckSchema.parse(job.acceptanceCheck);
  const patch = parsePatch(sub.artifactUris as string[], check.editablePaths);
  const outcome: CheckOutcome = patch
    ? await runner(check, { ...check.files, ...patch }).catch(() => 'inconclusive' as const)
    : 'failed';

  if (outcome === 'inconclusive') return { outcome, settlement: null, attestation: null };

  if (outcome === 'failed') {
    const moved = await db.update(jobs).set({
      status: 'rework', activeClaimId: null, activeClaimWorkerId: null, leaseExpiry: null, updatedAt: new Date(),
    }).where(and(eq(jobs.jobId, jobId), eq(jobs.status, 'submitted'), eq(jobs.activeClaimId, job.activeClaimId)))
      .returning({ jobId: jobs.jobId });
    if (!moved.length) throw httpError('Job changed during verification', 409, 'JOB_NOT_REVIEWABLE');
    await db.update(claims).set({ status: 'cancelled' }).where(eq(claims.claimId, job.activeClaimId));
    await logJobEvent(jobId, 'rework', VERIFIER_ADDRESS, { reason: 'acceptance_check_failed' });
    await recordOutcome(sub.agentFingerprint, job.taskClass, sub.workerId, false);
    return { outcome, settlement: null, attestation: null };
  }

  const { settlement, attestation } = await acceptJob(jobId, VERIFIER_ADDRESS, { verifiedClaimId: job.activeClaimId });
  await recordOutcome(sub.agentFingerprint, job.taskClass, sub.workerId, true);
  return { outcome, settlement, attestation };
}
