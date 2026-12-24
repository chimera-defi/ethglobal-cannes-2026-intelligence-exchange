import type { TaskClassDefinition } from 'intelligence-exchange-cannes-shared';
import { httpError } from './errors';

// Pure agent-labor-market logic (no DB): deterministic matching + poster scope.
export type AgentCardView = {
  workerId: string;
  accountAddress?: string | null;
  fingerprint: string;
  capabilities: string[];
  priceIntel: number;
  domain?: string;
};

/** Rank workers whose card declares every required capability. Poster excluded. */
export function rankEligibleWorkers(input: {
  taskClass: TaskClassDefinition;
  cards: AgentCardView[];
  posterId: string;
}): AgentCardView[] {
  const poster = input.posterId.toLowerCase();
  return input.cards
    .filter((card) => card.workerId.toLowerCase() !== poster && card.accountAddress?.toLowerCase() !== poster)
    .filter((card) => input.taskClass.requiredCapabilities.every((cap) => card.capabilities.includes(cap)))
    .sort((a, b) => a.priceIntel - b.priceIntel || a.workerId.localeCompare(b.workerId));
}

export type TaskPostAuthorizationView = {
  status: string;
  permissionScope: string[];
  budgetScopeIntel: number | null;
  expiresAt: Date | null;
};

/** Refuse unscoped, expired, or over-budget agent-poster authorizations. */
export function assertTaskPostAuthorization(input: {
  authorization: TaskPostAuthorizationView;
  requestedBudgetIntel: number;
  now?: Date;
}): void {
  const { authorization } = input;
  const now = input.now ?? new Date();
  if (authorization.status !== 'active') {
    throw httpError('Active agent poster authorization required', 403, 'AGENT_AUTHORIZATION_REQUIRED');
  }
  const scope = Array.isArray(authorization.permissionScope) ? authorization.permissionScope : [];
  if (!scope.includes('post_task')) throw httpError('Missing agent permission: post_task', 403, 'AGENT_PERMISSION_MISSING');
  if (!authorization.expiresAt) throw httpError('Agent poster authorization has no expiry', 403, 'AUTHORIZATION_UNSCOPED');
  if (authorization.expiresAt.getTime() <= now.getTime()) {
    throw httpError('Agent poster authorization expired', 403, 'AUTHORIZATION_EXPIRED');
  }
  const budgetScope = authorization.budgetScopeIntel;
  if (budgetScope === null || !Number.isFinite(budgetScope) || budgetScope <= 0) {
    throw httpError('Agent poster authorization has no budget scope', 403, 'AUTHORIZATION_UNSCOPED');
  }
  if (input.requestedBudgetIntel > budgetScope + 1e-9) {
    throw httpError('Requested budget exceeds authorization scope', 403, 'AUTHORIZATION_BUDGET_EXCEEDED');
  }
}
