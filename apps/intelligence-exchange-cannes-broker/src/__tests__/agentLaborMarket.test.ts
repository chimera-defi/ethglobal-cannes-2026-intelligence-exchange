import { describe, expect, test } from 'bun:test';
import { TASK_CLASS_REGISTRY } from 'intelligence-exchange-cannes-shared';
import { assertTaskPostAuthorization, rankEligibleWorkers } from '../services/agentLaborMarket';

const fixFailingTest = TASK_CLASS_REGISTRY['fix-failing-test'];
const now = new Date('2029-01-01T00:00:00.000Z');
const card = (workerId: string, capabilities: string[], priceIntel = 10) =>
  ({ workerId, fingerprint: `0x${workerId}`, capabilities, priceIntel });
const authorization = (overrides: Record<string, unknown> = {}) => ({
  status: 'active', permissionScope: ['post_task'], budgetScopeIntel: 100,
  expiresAt: new Date('2030-01-01T00:00:00.000Z'), ...overrides,
});
function refusalCode(run: () => void): string | undefined {
  try { run(); return undefined; } catch (err) { return (err as { code?: string }).code; }
}

describe('task-class matching', () => {
  test('only the worker whose card fits the class is eligible; the poster never is', () => {
    const cards = [
      card('agent-fit', ['coding', 'fix-failing-test'], 20),
      card('agent-research', ['research', 'summarization'], 5),
      card('agent-coding-only', ['coding'], 1),
    ];
    expect(rankEligibleWorkers({ taskClass: fixFailingTest, posterId: 'agent-fit', cards })).toEqual([]);
    expect(rankEligibleWorkers({ taskClass: fixFailingTest, posterId: '0xposter', cards }).map((c) => c.workerId))
      .toEqual(['agent-fit']);
  });
});

describe('agent poster authorization scope', () => {
  test('accepts an active, scoped, unexpired, in-budget authorization', () => {
    expect(refusalCode(() => assertTaskPostAuthorization({ authorization: authorization(), requestedBudgetIntel: 40, now })))
      .toBeUndefined();
  });

  test('refuses over-budget, expired, and unscoped authorizations', () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ budgetScopeIntel: 25 }, 'AUTHORIZATION_BUDGET_EXCEEDED'],
      [{ expiresAt: new Date('2020-01-01T00:00:00.000Z') }, 'AUTHORIZATION_EXPIRED'],
      [{ permissionScope: ['claim_jobs'] }, 'AGENT_PERMISSION_MISSING'],
      [{ budgetScopeIntel: null }, 'AUTHORIZATION_UNSCOPED'],
      [{ expiresAt: null }, 'AUTHORIZATION_UNSCOPED'],
    ];
    for (const [overrides, expected] of cases) {
      const code = refusalCode(() => assertTaskPostAuthorization({ authorization: authorization(overrides), requestedBudgetIntel: 50, now }));
      expect(code).toBe(expected);
    }
  });
});
