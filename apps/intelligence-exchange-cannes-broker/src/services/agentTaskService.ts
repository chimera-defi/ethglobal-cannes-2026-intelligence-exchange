import { randomUUID } from 'crypto';
import { and, eq } from 'drizzle-orm';
import { TASK_CLASS_REGISTRY, type AcceptanceCheck, type TaskClassId } from 'intelligence-exchange-cannes-shared';
import { db } from '../db/client';
import { agentAuthorizations, briefs, ideas, jobs, milestones } from '../db/schema';
import { httpError } from './errors';
import { normalizeAccountAddress } from './identityService';
import { logJobEvent } from './jobEvents';
import { reserveIntelFromBalance } from './tokenomicsService';
import { assertTaskPostAuthorization } from './agentLaborMarket';

/** Post one task-class job as an agent poster: a single job with a deterministic
 *  acceptance check, backed by one INTEL reservation from the prefunded balance. */
export async function postAgentTask(input: {
  posterId: string;
  agentFingerprint: string;
  taskClassId: TaskClassId;
  title: string;
  prompt: string;
  acceptanceCheck: AcceptanceCheck;
  budgetCapIntel: number;
}) {
  const taskClass = TASK_CLASS_REGISTRY[input.taskClassId];
  const posterId = normalizeAccountAddress(input.posterId);
  const [authorization] = await db.select().from(agentAuthorizations).where(and(
    eq(agentAuthorizations.accountAddress, posterId),
    eq(agentAuthorizations.fingerprint, input.agentFingerprint),
    eq(agentAuthorizations.role, 'poster'),
    eq(agentAuthorizations.status, 'active'),
  ));
  if (!authorization) throw httpError('Active agent poster authorization required', 403, 'AGENT_AUTHORIZATION_REQUIRED');

  assertTaskPostAuthorization({
    authorization: {
      status: authorization.status,
      permissionScope: Array.isArray(authorization.permissionScope) ? authorization.permissionScope as string[] : [],
      budgetScopeIntel: authorization.budgetScopeIntel === null ? null : Number.parseFloat(authorization.budgetScopeIntel),
      expiresAt: authorization.expiresAt ?? null,
    },
    requestedBudgetIntel: input.budgetCapIntel,
  });

  const [ideaId, briefId, milestoneId, jobId] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const now = new Date();
  const budgetUsd = input.budgetCapIntel.toFixed(2);

  await db.transaction(async (tx) => {
    await reserveIntelFromBalance({
      accountAddress: posterId,
      amountIntel: input.budgetCapIntel,
      referenceType: 'agent_task',
      referenceId: jobId,
      tx,
    });
    await tx.insert(ideas).values({ ideaId, posterId, title: input.title, prompt: input.prompt, budgetUsd, fundingStatus: 'funded', createdAt: now, updatedAt: now });
    await tx.insert(briefs).values({
      briefId, ideaId, summary: `Task class ${taskClass.taskClassId}: ${input.title}`,
      acceptanceRubric: { taskClass: taskClass.taskClassId, acceptanceCheck: input.acceptanceCheck }, generatedAt: now,
    });
    await tx.insert(milestones).values({ milestoneId, briefId, ideaId, milestoneType: 'tasks', title: input.title, description: input.prompt, budgetUsd, order: 0 });
    await tx.insert(jobs).values({
      jobId, milestoneId, briefId, ideaId, milestoneType: 'tasks', budgetUsd,
      taskClass: taskClass.taskClassId, acceptanceCheck: input.acceptanceCheck, posterId,
      authorizationId: authorization.authorizationId, budgetCapIntel: input.budgetCapIntel.toFixed(8),
      status: 'queued', createdAt: now, updatedAt: now,
    });
  });
  await logJobEvent(jobId, 'queued', posterId, { taskClass: taskClass.taskClassId, budgetCapIntel: input.budgetCapIntel });
  return { jobId, ideaId, taskClassId: taskClass.taskClassId, budgetCapIntel: input.budgetCapIntel, status: 'queued' as const };
}
