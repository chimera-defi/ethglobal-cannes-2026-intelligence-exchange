import { db } from '../db/client';
import { agentCards } from '../db/schema';
import type { AgentCardView } from './agentLaborMarket';

/** Upsert the capability card persisted for a registered worker agent. */
export async function upsertAgentCard(input: {
  workerId: string;
  fingerprint: string;
  accountAddress?: string;
  capabilities: string[];
  model: string;
  harness: string;
  domain: string;
  priceIntel: number;
  contextPolicy: string;
}) {
  const now = new Date();
  const row = {
    workerId: input.workerId,
    fingerprint: input.fingerprint,
    accountAddress: input.accountAddress ?? null,
    capabilities: input.capabilities,
    model: input.model,
    harness: input.harness,
    domain: input.domain,
    priceIntel: input.priceIntel.toFixed(8),
    contextPolicy: input.contextPolicy,
    createdAt: now,
    updatedAt: now,
  };
  const { workerId, createdAt, ...updatable } = row;
  await db.insert(agentCards).values(row)
    .onConflictDoUpdate({ target: agentCards.workerId, set: updatable });
  return row;
}

export async function listAgentCards(): Promise<AgentCardView[]> {
  const cards = await db.select().from(agentCards);
  return cards.map((card) => ({
    workerId: card.workerId,
    fingerprint: card.fingerprint,
    capabilities: Array.isArray(card.capabilities) ? card.capabilities as string[] : [],
    priceIntel: Number.parseFloat(card.priceIntel),
    domain: card.domain,
  }));
}
