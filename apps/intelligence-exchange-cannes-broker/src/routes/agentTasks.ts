import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { AgentTaskPostRequestSchema, TASK_CLASS_REGISTRY, type TaskClassId } from 'intelligence-exchange-cannes-shared';
import { requireSessionAccountAddress } from '../services/accessService';
import { listAgentCards } from '../services/agentCardService';
import { rankEligibleWorkers } from '../services/agentLaborMarket';
import { postAgentTask } from '../services/agentTaskService';
import { httpError } from '../services/errors';

export const agentTasksRouter = new Hono();

// POST /v1/cannes/agent-tasks — an authorized agent poster posts one task-class job
agentTasksRouter.post('/', zValidator('json', AgentTaskPostRequestSchema), async (c) => {
  const posterId = await requireSessionAccountAddress(c);
  try {
    return c.json(await postAgentTask({ posterId, ...c.req.valid('json') }), 201);
  } catch (err: unknown) {
    const status = (err as { status?: number }).status ?? 500;
    const code = (err as { code?: string }).code ?? 'AGENT_TASK_POST_FAILED';
    return c.json({ error: { code, message: String(err) } }, status as 400 | 401 | 403 | 409 | 500);
  }
});

// GET /v1/cannes/agent-tasks/:taskClassId/candidates — ranked eligible workers
agentTasksRouter.get('/:taskClassId/candidates', async (c) => {
  const taskClass = TASK_CLASS_REGISTRY[c.req.param('taskClassId') as TaskClassId];
  if (!taskClass) throw httpError('Unknown task class', 404, 'TASK_CLASS_NOT_FOUND');
  return c.json({
    taskClassId: taskClass.taskClassId,
    requiredCapabilities: taskClass.requiredCapabilities,
    candidates: rankEligibleWorkers({ taskClass, cards: await listAgentCards(), posterId: c.req.query('posterId') ?? '' }),
  });
});
