import { primaryKey, pgTable, text, timestamp, numeric, integer, boolean, jsonb, uuid } from 'drizzle-orm/pg-core';

// ─── Principal / Identity ──────────────────────────────────────────────────────

export const accounts = pgTable('accounts', {
  accountAddress: text('account_address').primaryKey(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const authChallenges = pgTable('auth_challenges', {
  challengeId: uuid('challenge_id').primaryKey(),
  accountAddress: text('account_address').notNull(),
  purpose: text('purpose').notNull(),
  nonce: text('nonce').notNull(),
  message: text('message').notNull(),
  metadata: jsonb('metadata').notNull().default({}),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const webSessions = pgTable('web_sessions', {
  sessionId: uuid('session_id').primaryKey(),
  accountAddress: text('account_address').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const worldVerifications = pgTable('world_verifications', {
  verificationId: uuid('verification_id').primaryKey(),
  accountAddress: text('account_address').notNull(),
  role: text('role').notNull(),
  nullifierHash: text('nullifier_hash').notNull(),
  verificationLevel: text('verification_level').notNull(),
  verifiedAt: timestamp('verified_at', { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const agentAuthorizations = pgTable('agent_authorizations', {
  authorizationId: uuid('authorization_id').primaryKey(),
  accountAddress: text('account_address').notNull(),
  fingerprint: text('fingerprint').notNull(),
  agentType: text('agent_type').notNull(),
  agentVersion: text('agent_version'),
  role: text('role').notNull(),
  permissionScope: jsonb('permission_scope').notNull().default([]),
  // Budget-scoped, time-boxed agent posters (role "poster" + permission "post_task").
  budgetScopeIntel: numeric('budget_scope_intel', { precision: 24, scale: 8 }),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  status: text('status').notNull().default('pending_registration'),
  onChainTokenId: integer('on_chain_token_id'),
  registrationTxHash: text('registration_tx_hash'),
  agentbookHumanId: text('agentbook_human_id'),
  agentbookRegisteredAt: timestamp('agentbook_registered_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  activatedAt: timestamp('activated_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
});

// ─── Ideas ───────────────────────────────────────────────────────────────────

export const ideas = pgTable('ideas', {
  ideaId: text('idea_id').primaryKey(),
  posterId: text('poster_id').notNull(),
  title: text('title').notNull(),
  prompt: text('prompt').notNull(),
  targetArtifact: text('target_artifact'),
  budgetUsd: numeric('budget_usd', { precision: 10, scale: 2 }).notNull(),
  fundingStatus: text('funding_status').notNull().default('unfunded'),
  worldIdNullifierHash: text('world_id_nullifier_hash'),
  escrowTxHash: text('escrow_tx_hash'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// ─── Build Briefs ─────────────────────────────────────────────────────────────

export const briefs = pgTable('briefs', {
  briefId: text('brief_id').primaryKey(),
  ideaId: text('idea_id').notNull().references(() => ideas.ideaId),
  summary: text('summary').notNull(),
  acceptanceRubric: jsonb('acceptance_rubric').notNull().default({}),
  dossierUri: text('dossier_uri'),
  generatedAt: timestamp('generated_at', { withTimezone: true }).notNull().defaultNow(),
});

// ─── Milestones ───────────────────────────────────────────────────────────────

export const milestones = pgTable('milestones', {
  milestoneId: text('milestone_id').primaryKey(),
  briefId: text('brief_id').notNull().references(() => briefs.briefId),
  ideaId: text('idea_id').notNull(),
  milestoneType: text('milestone_type').notNull(), // brief | tasks | scaffold | review
  title: text('title').notNull(),
  description: text('description').notNull(),
  budgetUsd: numeric('budget_usd', { precision: 10, scale: 2 }).notNull(),
  order: integer('order').notNull().default(0),
});

// ─── Jobs (milestone job queue entries) ──────────────────────────────────────

export const jobs = pgTable('jobs', {
  jobId: text('job_id').primaryKey(),
  milestoneId: text('milestone_id').notNull().references(() => milestones.milestoneId),
  briefId: text('brief_id').notNull(),
  ideaId: text('idea_id').notNull(),
  milestoneType: text('milestone_type').notNull(),
  budgetUsd: numeric('budget_usd', { precision: 10, scale: 2 }).notNull(),
  // Agent labor market: acceptance check + poster identity (worker != poster).
  taskClass: text('task_class'),
  acceptanceCheck: jsonb('acceptance_check'),
  posterId: text('poster_id'),
  authorizationId: text('authorization_id'),
  budgetCapIntel: numeric('budget_cap_intel', { precision: 24, scale: 8 }),
  status: text('status').notNull().default('created'),
  leaseExpiry: timestamp('lease_expiry', { withTimezone: true }),
  activeClaimId: text('active_claim_id'),
  activeClaimWorkerId: text('active_claim_worker_id'),
  onChainSettled: boolean('on_chain_settled').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// ─── Job Events (append-only ledger — NEVER UPDATE, NEVER DELETE) ─────────────

export const jobEvents = pgTable('job_events', {
  eventId: text('event_id').primaryKey(),
  jobId: text('job_id').notNull().references(() => jobs.jobId),
  state: text('state').notNull(),
  actorId: text('actor_id'),
  payload: jsonb('payload'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// ─── Claims ───────────────────────────────────────────────────────────────────

export const claims = pgTable('claims', {
  claimId: text('claim_id').primaryKey(),
  jobId: text('job_id').notNull().references(() => jobs.jobId),
  workerId: text('worker_id').notNull(),
  accountAddress: text('account_address'),
  agentFingerprint: text('agent_fingerprint'),
  agentMetadata: jsonb('agent_metadata'),
  claimedAt: timestamp('claimed_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  status: text('status').notNull().default('active'), // active | expired | submitted | cancelled
});

// ─── Submissions ──────────────────────────────────────────────────────────────

export const submissions = pgTable('submissions', {
  submissionId: text('submission_id').primaryKey(),
  jobId: text('job_id').notNull().references(() => jobs.jobId),
  claimId: text('claim_id').notNull().references(() => claims.claimId),
  workerId: text('worker_id').notNull(),
  accountAddress: text('account_address'),
  agentFingerprint: text('agent_fingerprint'),
  artifactUris: jsonb('artifact_uris').notNull().default([]),
  traceUri: text('trace_uri'),
  summary: text('summary'),
  agentMetadata: jsonb('agent_metadata'),
  scoreBreakdown: jsonb('score_breakdown'),
  scoreStatus: text('score_status').default('pending'), // pending | passed | failed | rework
  telemetry: jsonb('telemetry'),
  submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
});

export const agentSpendEvents = pgTable('agent_spend_events', {
  eventId: text('event_id').primaryKey(),
  jobId: text('job_id').notNull().references(() => jobs.jobId),
  workerId: text('worker_id').notNull(),
  vendor: text('vendor').notNull(),
  purpose: text('purpose').notNull(),
  amountUsd: numeric('amount_usd', { precision: 10, scale: 4 }).notNull(),
  settlementRail: text('settlement_rail').notNull().default('demo'),
  txHash: text('tx_hash'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// ─── Tokenomics (stable -> INTEL minting and settlement ledger) ──────────────

export const tokenAccounts = pgTable('token_accounts', {
  accountAddress: text('account_address').primaryKey(),
  stableDepositedUsd: numeric('stable_deposited_usd', { precision: 18, scale: 6 }).notNull().default('0'),
  // ixp_balance / ixp_reserved renamed to intel_balance / intel_reserved (DB migration required for existing deployments)
  intelBalance: numeric('intel_balance', { precision: 24, scale: 8 }).notNull().default('0'),
  intelReserved: numeric('intel_reserved', { precision: 24, scale: 8 }).notNull().default('0'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const tokenLedgerEntries = pgTable('token_ledger_entries', {
  entryId: uuid('entry_id').primaryKey(),
  accountAddress: text('account_address').notNull(),
  entryType: text('entry_type').notNull(),
  deltaIntel: numeric('delta_intel', { precision: 24, scale: 8 }).notNull(),
  deltaStableUsd: numeric('delta_stable_usd', { precision: 18, scale: 6 }).notNull().default('0'),
  referenceType: text('reference_type'),
  referenceId: text('reference_id'),
  metadata: jsonb('metadata').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const ideaTokenReserves = pgTable('idea_token_reserves', {
  ideaId: text('idea_id').primaryKey().references(() => ideas.ideaId),
  posterId: text('poster_id').notNull(),
  stableFundedUsd: numeric('stable_funded_usd', { precision: 18, scale: 6 }).notNull().default('0'),
  avgMintPriceUsdPerIntel: numeric('avg_mint_price_usd_per_intel', { precision: 24, scale: 8 }).notNull().default('1'),
  intelMinted: numeric('intel_minted', { precision: 24, scale: 8 }).notNull().default('0'),
  intelReserved: numeric('intel_reserved', { precision: 24, scale: 8 }).notNull().default('0'),
  intelSpent: numeric('intel_spent', { precision: 24, scale: 8 }).notNull().default('0'),
  intelProtocolFee: numeric('intel_protocol_fee', { precision: 24, scale: 8 }).notNull().default('0'),
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// ─── Agent Identities (mirrors on-chain registry) ─────────────────────────────

export const agentIdentities = pgTable('agent_identities', {
  fingerprint: text('fingerprint').primaryKey(),
  accountAddress: text('account_address'),
  agentType: text('agent_type').notNull(),
  agentVersion: text('agent_version'),
  role: text('role'),
  permissionsHash: text('permissions_hash'),
  operatorAddress: text('operator_address'),
  onChainTokenId: integer('on_chain_token_id'),
  registrationTxHash: text('registration_tx_hash'),
  agentbookHumanId: text('agentbook_human_id'),
  agentbookRegisteredAt: timestamp('agentbook_registered_at', { withTimezone: true }),
  acceptedCount: integer('accepted_count').notNull().default(0),
  avgScore: numeric('avg_score', { precision: 5, scale: 2 }).notNull().default('0'),
  consecutiveAccepts: integer('consecutive_accepts').notNull().default(0),
  registeredAt: timestamp('registered_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// ─── Agent Cards (worker capability profile for task-class matching) ─────────

export const agentCards = pgTable('agent_cards', {
  workerId: text('worker_id').primaryKey(),
  fingerprint: text('fingerprint').notNull(),
  accountAddress: text('account_address'),
  capabilities: jsonb('capabilities').notNull().default([]),
  model: text('model').notNull(),
  harness: text('harness').notNull(),
  domain: text('domain').notNull(),
  priceIntel: numeric('price_intel', { precision: 24, scale: 8 }).notNull().default('0'),
  contextPolicy: text('context_policy').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const agentClassReputation = pgTable('agent_class_reputation', {
  fingerprint: text('fingerprint').notNull(),
  taskClass: text('task_class').notNull(),
  model: text('model').notNull(),
  harness: text('harness').notNull(),
  passed: integer('passed').notNull().default(0),
  failed: integer('failed').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.fingerprint, t.taskClass, t.model, t.harness] })]);

export const agentkitUsageCounters = pgTable('agentkit_usage_counters', {
  endpoint: text('endpoint').notNull(),
  humanId: text('human_id').notNull(),
  uses: integer('uses').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const agentkitNonces = pgTable('agentkit_nonces', {
  nonce: text('nonce').primaryKey(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// ─── Escrow Releases ─────────────────────────────────────────────────────────

export const escrowReleases = pgTable('escrow_releases', {
  releaseId: text('release_id').primaryKey(),
  jobId: text('job_id').notNull().references(() => jobs.jobId),
  ideaId: text('idea_id').notNull(),
  milestoneId: text('milestone_id').notNull(),
  payer: text('payer').notNull(),
  payee: text('payee').notNull(),
  amountUsd: numeric('amount_usd', { precision: 10, scale: 2 }).notNull(),
  txHash: text('tx_hash'),
  status: text('status').notNull().default('pending'), // pending | confirmed | failed
  releasedAt: timestamp('released_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const chainSyncs = pgTable('chain_syncs', {
  syncId: uuid('sync_id').primaryKey(),
  eventType: text('event_type').notNull(),
  txHash: text('tx_hash').notNull(),
  contractAddress: text('contract_address'),
  blockNumber: integer('block_number'),
  subjectId: text('subject_id').notNull(),
  payload: jsonb('payload').notNull().default({}),
  status: text('status').notNull().default('confirmed'),
  confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const chainEvents = pgTable('chain_events', {
  eventId: uuid('event_id').primaryKey(),
  syncId: uuid('sync_id'),
  eventType: text('event_type').notNull(),
  txHash: text('tx_hash').notNull(),
  subjectId: text('subject_id').notNull(),
  payload: jsonb('payload').notNull().default({}),
  recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
});

export const acceptedAttestations = pgTable('accepted_attestations', {
  attestationId: uuid('attestation_id').primaryKey(),
  jobId: text('job_id').notNull().references(() => jobs.jobId),
  agentFingerprint: text('agent_fingerprint').notNull(),
  score: integer('score').notNull(),
  reviewerAddress: text('reviewer_address').notNull(),
  payoutReleased: boolean('payout_released').notNull().default(false),
  attestorAddress: text('attestor_address').notNull(),
  signature: text('signature').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// ─── AIU Index Snapshots ──────────────────────────────────────────────────────
// Time series of the Accepted Intelligence Unit index — the market-discovered
// price of one unit of verified AI work output. Snapshot saved on each acceptance.

export const aiuSnapshots = pgTable('aiu_snapshots', {
  snapshotId: uuid('snapshot_id').primaryKey(),
  computedAt: timestamp('computed_at', { withTimezone: true }).notNull(),
  totalAcceptedJobs: integer('total_accepted_jobs').notNull().default(0),
  totalIntelPaidOut: numeric('total_intel_paid_out', { precision: 24, scale: 8 }).notNull().default('0'),
  aiuPriceIntel: numeric('aiu_price_intel', { precision: 24, scale: 8 }).notNull().default('0'),
  periodAcceptedJobs: integer('period_accepted_jobs').notNull().default(0),
  periodIntelPaidOut: numeric('period_intel_paid_out', { precision: 24, scale: 8 }).notNull().default('0'),
  acceptanceRate: numeric('acceptance_rate', { precision: 5, scale: 4 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
