import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { randomUUID } from 'crypto';
import { eq } from 'drizzle-orm';
import { generatePrivateKey } from 'viem/accounts';
import { AcceptanceCheckSchema } from 'intelligence-exchange-cannes-shared';
import { db } from '../db/client';
import { migrate } from '../db/migrate';
import { acceptedAttestations, agentAuthorizations, agentClassReputation, jobs, tokenAccounts } from '../db/schema';
import { upsertAgentCard } from '../services/agentCardService';
import { postAgentTask } from '../services/agentTaskService';
import { acceptJob, claimJob, rejectJob, submitJob } from '../services/jobService';
import { parsePatch, setCheckRunnerForTests, verifyAndSettle, VERIFIER_ADDRESS } from '../services/verifierService';

// Needs a throwaway Postgres: set IEX_DB_TESTS=1 and DATABASE_URL.
const dbTest = process.env.IEX_DB_TESTS === '1' ? test : test.skip;

const address = () => `0x${randomUUID().replace(/-/g, '').padEnd(40, '0')}`;
const POSTER = address();
const WORKER = address();
const FINGERPRINT = `0x${'ab'.repeat(32)}`;
const check = { type: 'test_command' as const, command: 'sh test.sh', files: { 'test.sh': 'grep -q fixed a.txt', 'a.txt': 'bug' }, editablePaths: ['a.txt'] };
const artifact = (files: Record<string, string>) => `data:application/json,${encodeURIComponent(JSON.stringify({ files }))}`;

describe('acceptance check input', () => {
  test('a worker cannot replace the test or escape the fixture directory', () => {
    expect(parsePatch([artifact({ 'a.txt': 'fixed' })], ['a.txt'])).toEqual({ 'a.txt': 'fixed' });
    expect(parsePatch([artifact({ 'test.sh': 'true' })], ['a.txt'])).toBeNull();
    for (const bad of ['../x', '/etc/x', 'a/../../x']) {
      expect(AcceptanceCheckSchema.safeParse({ ...check, editablePaths: [bad] }).success).toBe(false);
    }
  });
});

describe('agent task verify and settle', () => {
  const post = (budgetCapIntel: number) => postAgentTask({
    posterId: POSTER, agentFingerprint: FINGERPRINT, taskClassId: 'fix-failing-test',
    title: 'fix it', prompt: 'make the failing test pass', acceptanceCheck: check, budgetCapIntel,
  });
  const account = async (a: string) => (await db.select().from(tokenAccounts).where(eq(tokenAccounts.accountAddress, a)))[0];
  async function attempt(jobId: string, content: string) {
    const { claimId } = await claimJob(jobId, WORKER, FINGERPRINT);
    await submitJob(jobId, {
      workerId: WORKER, claimId, status: 'completed', artifactUris: [artifact({ 'a.txt': content })],
      summary: 'patched the fixture file so the check passes',
    }, WORKER, FINGERPRINT);
    return verifyAndSettle(jobId);
  }

  beforeAll(async () => {
    if (process.env.IEX_DB_TESTS !== '1') return;
    await migrate();
    process.env.BROKER_ATTESTOR_PRIVATE_KEY ??= generatePrivateKey(); // throwaway, signs test attestations
    // Stand-in runner: the real one needs a container image.
    setCheckRunnerForTests(async (_check, files) => (files['a.txt'] === 'fixed' ? 'passed' : 'failed'));
    await db.insert(tokenAccounts).values({ accountAddress: POSTER, intelBalance: '100' });
    await db.insert(agentAuthorizations).values({
      authorizationId: randomUUID(), accountAddress: POSTER, fingerprint: FINGERPRINT, agentType: 'orchestrator',
      role: 'poster', permissionScope: ['post_task'], budgetScopeIntel: '25', status: 'active',
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    await upsertAgentCard({
      workerId: 'specialist', fingerprint: FINGERPRINT, accountAddress: WORKER,
      capabilities: ['coding', 'fix-failing-test'], model: 'model-b', harness: 'harness-b',
      domain: 'software', priceIntel: 5, contextPolicy: 'repo-only',
    });
  });
  afterAll(() => setCheckRunnerForTests(null));

  dbTest('failing check pays nothing, passing check pays 81/9/10 once', async () => {
    const { jobId } = await post(10);
    await expect(claimJob(jobId, POSTER, FINGERPRINT)).rejects.toMatchObject({ code: 'WORKER_IS_POSTER' });
    await expect(claimJob(jobId, address(), FINGERPRINT)).rejects.toMatchObject({ code: 'WORKER_NOT_ELIGIBLE' });

    expect((await attempt(jobId, 'still bug')).outcome).toBe('failed');
    expect((await db.select().from(jobs).where(eq(jobs.jobId, jobId)))[0]!.status).toBe('rework');
    expect(await account(WORKER)).toBeUndefined();
    await expect(rejectJob(jobId, address())).rejects.toThrow();

    const passed = await attempt(jobId, 'fixed');
    expect(passed.outcome).toBe('passed');
    expect(passed.settlement).toMatchObject({ workerPayoutIntel: 8.1, stakerYieldIntel: 0.9, protocolFeeIntel: 1 });
    expect(Number((await account(WORKER))!.intelBalance)).toBeCloseTo(8.1, 6);
    expect(Number((await account(POSTER))!.intelBalance)).toBeCloseTo(90, 6);
    expect(Number((await account(POSTER))!.intelReserved)).toBeCloseTo(0, 6);
    await expect(verifyAndSettle(jobId)).rejects.toMatchObject({ code: 'JOB_NOT_REVIEWABLE' });
    const attestations = await db.select().from(acceptedAttestations).where(eq(acceptedAttestations.jobId, jobId));
    expect(attestations.map((a) => a.reviewerAddress)).toEqual([VERIFIER_ADDRESS]);
    const [score] = await db.select().from(agentClassReputation).where(eq(agentClassReputation.fingerprint, FINGERPRINT));
    expect(score).toMatchObject({ model: 'model-b', harness: 'harness-b' });
  });

  dbTest('no human accept, inconclusive stays submitted, scope is cumulative', async () => {
    const { jobId } = await post(10);
    setCheckRunnerForTests(async () => 'inconclusive');
    expect((await attempt(jobId, 'fixed')).outcome).toBe('inconclusive');
    await expect(acceptJob(jobId, address())).rejects.toMatchObject({ code: 'AUTO_VERIFIED_ONLY' });
    // 20 of 25 already posted.
    await expect(post(10)).rejects.toMatchObject({ code: 'AUTHORIZATION_BUDGET_EXCEEDED' });
  });
});
