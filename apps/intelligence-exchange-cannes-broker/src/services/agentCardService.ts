import { sql } from 'drizzle-orm';
import { db } from '../db/client';
import { agentCards } from '../db/schema';
import { httpError } from './errors';
import { normalizeAccountAddress } from './identityService';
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
  const accountAddress = input.accountAddress ? normalizeAccountAddress(input.accountAddress) : null;
  const row = {
    workerId: input.workerId,
    fingerprint: input.fingerprint,
    accountAddress,
    capabilities: input.capabilities,
    model: input.model,
    harness: input.harness,
    domain: input.domain,
    priceIntel: input.priceIntel.toFixed(8),
    contextPolicy: input.contextPolicy,
    createdAt: now,
    updatedAt: now,
  };
  const { workerId: _workerId, createdAt: _createdAt, ...updatable } = row;
  const updated = await db.insert(agentCards).values(row)
    .onConflictDoUpdate({
      target: agentCards.workerId,
      set: updatable,
      setWhere: accountAddress === null
        ? sql`${agentCards.accountAddress} IS NULL`
        : sql`lower(${agentCards.accountAddress}) = ${accountAddress}`,
    })
    .returning({ workerId: agentCards.workerId });
  if (updated.length === 0) {
    throw httpError('Worker id is already registered to another agent', 409, 'WORKER_CARD_OWNERSHIP_MISMATCH');
  }
  return row;
}

export async function listAgentCards(): Promise<AgentCardView[]> {
  const cards = await db.select().from(agentCards);
  return cards.map((card) => ({
    workerId: card.workerId,
    accountAddress: card.accountAddress,
    fingerprint: card.fingerprint,
    capabilities: Array.isArray(card.capabilities) ? card.capabilities as string[] : [],
    priceIntel: Number.parseFloat(card.priceIntel),
    domain: card.domain,
  }));
}
