import type {
  AiAgentConfig,
  AiChatSession,
  AiGuardianReport,
  AntiScamAutoRules,
  AutoTradePermission,
  BlockedThreatLog,
  BotEvent,
  CompoundPlanState,
  CompoundStrategyState,
  CopyPosition,
  CopyRule,
  CoreWalletChainId,
  DuplicateTokenPolicy,
  ExecutionMode,
  ExitMode,
  ProfitCardCertificate,
  RadarBotSettings,
  SecurityListItem,
  SubVaultSummary,
  SuspiciousTraderRecord,
  TradingJournalEntry,
  UserAiModelConfig,
  VaultId,
  WalletGuardrails,
  WalletOwnershipStatus,
  WalletSessionState,
} from '@dollarino/core';
import {
  createDefaultCompoundPlanState,
  createDefaultCompoundStrategy,
  createDefaultRadarSettings,
  normalizeCompoundPlanState,
  normalizeCompoundStrategy,
  rolloverDayIfNeeded,
  round2,
} from '@dollarino/core';
import type { Env } from '../env.js';
import { DEMO_WALLET_ADDRESS_LOWER, isRealOnChainWalletAddress } from '../services/wallet-auth.js';
import {
  attachPlatformPersistHook,
  exportPlatformSnapshot,
  importPlatformSnapshot,
  type SerializedPlatformState,
} from './platform-store.js';
import {
  attachAiLearningPersistHook,
  exportAiLearningSnapshot,
  importAiLearningSnapshot,
  type SerializedAiLearningState,
} from '../services/ai-learning-engine.js';

/**
 * Unified Persistence Store:
 *  - Uses Cloudflare D1 (`env.DB`) when bound on Cloudflare Workers / Wrangler.
 *  - Seamlessly uses a fast in-memory store persisted to disk locally without D1 bindings.
 */
interface RawWalletRow {
  wallet_address: string;
  chain_type: string;
  provider: WalletSessionState['provider'];
  main_wallet_balance_usd: number;
  vault_balance_usd: number;
  copy_vault_balance_usd?: number;
  radar_vault_balance_usd?: number;
  compound_vault_balance_usd?: number;
  vault_contract_address: string;
  session_key_id: string;
  session_key_active: number;
  execution_mode: ExecutionMode;
  kill_switch_engaged: number;
  auto_loop_enabled: number;
  last_heartbeat_at: string;
}

export function vaultForPositionSource(source: CopyPosition['source']): VaultId {
  if (source === 'quick_scalp') return 'radar';
  if (source === 'compound_hunter') return 'compound';
  return 'copy';
}

function ensureSubVaultBalances(row: RawWalletRow): {
  copy: number;
  radar: number;
  compound: number;
  total: number;
} {
  if (
    typeof row.copy_vault_balance_usd === 'number' &&
    typeof row.radar_vault_balance_usd === 'number' &&
    typeof row.compound_vault_balance_usd === 'number'
  ) {
    const copy = round2(Math.max(0, row.copy_vault_balance_usd));
    const radar = round2(Math.max(0, row.radar_vault_balance_usd));
    const compound = round2(Math.max(0, row.compound_vault_balance_usd));
    const total = round2(copy + radar + compound);
    row.copy_vault_balance_usd = copy;
    row.radar_vault_balance_usd = radar;
    row.compound_vault_balance_usd = compound;
    row.vault_balance_usd = total;
    return { copy, radar, compound, total };
  }
  // Seamless 1-time migration from legacy single vault_balance_usd (50% Copy / 25% Radar / 25% Compound)
  const legacy = round2(Math.max(0, row.vault_balance_usd ?? 200));
  const copy = round2(legacy * 0.5);
  const radar = round2(legacy * 0.25);
  const compound = round2(Math.max(0, legacy - copy - radar));
  row.copy_vault_balance_usd = copy;
  row.radar_vault_balance_usd = radar;
  row.compound_vault_balance_usd = compound;
  row.vault_balance_usd = round2(copy + radar + compound);
  return { copy, radar, compound, total: row.vault_balance_usd };
}

function buildSubVaultSummary(
  id: VaultId,
  freeBalanceUsd: number,
  allPositions: CopyPosition[]
): SubVaultSummary {
  const mine = allPositions.filter((p) => vaultForPositionSource(p.source) === id);
  const open = mine.filter((p) => p.status === 'open');
  const closed = mine.filter((p) => p.status === 'closed' && p.closeReason !== 'CONSOLIDATED_MERGE');
  const inPositionsUsd = round2(open.reduce((s, p) => s + p.remainingAmountUsd, 0));
  const unrealizedPnlUsd = round2(open.reduce((s, p) => s + p.unrealizedPnlUsd, 0));
  const realizedPnlUsd = round2(mine.reduce((s, p) => s + p.realizedPnlUsd, 0));
  const wins = closed.filter((p) => p.realizedPnlUsd > 0).length;
  return {
    id,
    freeBalanceUsd: round2(freeBalanceUsd),
    inPositionsUsd,
    unrealizedPnlUsd,
    realizedPnlUsd,
    totalEquityUsd: round2(freeBalanceUsd + inPositionsUsd + unrealizedPnlUsd),
    openPositionsCount: open.length,
    closedTradesCount: closed.length,
    winRatePct: closed.length > 0 ? round2((wins / closed.length) * 100) : 0,
  };
}

export const DEFAULT_WALLET_GUARDRAILS: WalletGuardrails = {
  dailyLossLimitUsd: 50,
  antiMevProtection: true,
  defaultSlippagePct: 1.5,
  duplicateTokenPolicy: 'merge_capped',
  maxPerTokenExposurePct: 25,
  maxPerTokenExposureUsd: 60,
  maxTotalOpenPositions: 12,
  minFreeVaultReservePct: 10,
  postSlCooldownMinutes: 20,
  maxEntryChasePct1h: 45,
  autoJournalOnClose: true,
  sleepSafeMode: false,
  profitSkimPct: 0,
  aiAutoGuardianEnabled: true,
  defaultExitMode: 'hybrid',
  aiConsensusScaleInEnabled: true,
  maxConsensusMultiplier: 1.8,
  useExclusiveExternalAi: false,
  exclusiveExternalAiModelId: undefined,
  botTermsAccepted: false,
  botTermsAcceptedAt: undefined,
  activeTradingEngines: {
    copyTrade: true,
    dexRadar: false,
    compound: false,
  },
};

const memWallets = new Map<string, RawWalletRow>();
const memRules = new Map<string, CopyRule>();
const memPositions = new Map<string, CopyPosition>();
const memEvents: BotEvent[] = [];
const memGuardrails = new Map<string, WalletGuardrails>();
const memSecurityLists = new Map<string, SecurityListItem[]>();
const memBlockedThreats = new Map<string, BlockedThreatLog[]>();
const memJournalEntries = new Map<string, TradingJournalEntry[]>();
const memAiConfigs = new Map<string, UserAiModelConfig[]>();
const memAiSessions = new Map<string, AiChatSession[]>();
const memSuspiciousTraders = new Map<string, SuspiciousTraderRecord[]>();
const memGuardianReports = new Map<string, AiGuardianReport[]>();
const memCompoundPlans = new Map<string, CompoundPlanState>();
const memProfitCards = new Map<string, ProfitCardCertificate>();
export interface WalletOwnershipMeta {
  ownershipStatus: WalletOwnershipStatus;
  verifiedAt?: string;
  verifiedChainId?: string;
  signaturePreview?: string;
  liveOnChainUsd?: number;
  liveOnChainScannedAt?: string;
}

const memWalletAssetApprovals = new Map<
  string,
  Record<string, { approved: boolean; approvedAt: string; signature?: string }>
>();
const memWalletOwnership = new Map<string, WalletOwnershipMeta>();
const memCompoundStrategies = new Map<string, CompoundStrategyState>();
const memRadarSettings = new Map<string, RadarBotSettings>();
const memAutoTradePermissions = new Map<string, AutoTradePermission>();
const memLinkedChains = new Map<string, Partial<Record<CoreWalletChainId, string>>>();
const memAiAgents = new Map<string, AiAgentConfig[]>();
const memAntiScamRules = new Map<string, AntiScamAutoRules>();

export const DEFAULT_ANTI_SCAM_RULES: AntiScamAutoRules = {
  autoBlockHoneypot: true,
  maxBuyTaxPct: 10,
  maxSellTaxPct: 10,
  minLpLockedPct: 40,
  maxTop10HolderPct: 55,
  autoQuarantineSuspiciousTraders: true,
  autoHideSpamDust: true,
  minSafeTokenScore: 60,
};

export interface SerializedStore {
  version: number;
  savedAt: string;
  wallets: RawWalletRow[];
  rules: CopyRule[];
  positions: CopyPosition[];
  events: BotEvent[];
  guardrails: Array<[string, Partial<WalletGuardrails>]>;
  securityLists?: Array<[string, SecurityListItem[]]>;
  blockedThreats?: Array<[string, BlockedThreatLog[]]>;
  journalEntries?: Array<[string, TradingJournalEntry[]]>;
  aiConfigs?: Array<[string, UserAiModelConfig[]]>;
  aiAgents?: Array<[string, AiAgentConfig[]]>;
  antiScamRules?: Array<[string, AntiScamAutoRules]>;
  aiSessions?: Array<[string, AiChatSession[]]>;
  suspiciousTraders?: Array<[string, SuspiciousTraderRecord[]]>;
  guardianReports?: Array<[string, AiGuardianReport[]]>;
  compoundPlans?: Array<[string, CompoundPlanState]>;
  profitCards?: Array<[string, ProfitCardCertificate]>;
  walletAssetApprovals?: Array<
    [string, Record<string, { approved: boolean; approvedAt: string; signature?: string }>]
  >;
  walletOwnership?: Array<[string, WalletOwnershipMeta]>;
  compoundStrategies?: Array<[string, CompoundStrategyState]>;
  radarSettings?: Array<[string, RadarBotSettings]>;
  autoTradePermissions?: Array<[string, AutoTradePermission]>;
  linkedChains?: Array<[string, Partial<Record<CoreWalletChainId, string>>]>;
  platformState?: SerializedPlatformState;
  aiLearningState?: SerializedAiLearningState;
}

let persistSaver: ((data: SerializedStore) => void) | null = null;

function persistLocalStore(): void {
  if (!persistSaver) return;
  try {
    persistSaver({
      version: 3,
      savedAt: new Date().toISOString(),
      wallets: Array.from(memWallets.values()),
      rules: Array.from(memRules.values()),
      positions: Array.from(memPositions.values()),
      events: memEvents.slice(0, 300),
      guardrails: Array.from(memGuardrails.entries()),
      securityLists: Array.from(memSecurityLists.entries()),
      blockedThreats: Array.from(memBlockedThreats.entries()),
      journalEntries: Array.from(memJournalEntries.entries()),
      aiConfigs: Array.from(memAiConfigs.entries()),
      aiAgents: Array.from(memAiAgents.entries()),
      antiScamRules: Array.from(memAntiScamRules.entries()),
      aiSessions: Array.from(memAiSessions.entries()),
      suspiciousTraders: Array.from(memSuspiciousTraders.entries()),
      guardianReports: Array.from(memGuardianReports.entries()),
      compoundPlans: Array.from(memCompoundPlans.entries()),
      profitCards: Array.from(memProfitCards.entries()),
      walletAssetApprovals: Array.from(memWalletAssetApprovals.entries()),
      walletOwnership: Array.from(memWalletOwnership.entries()),
      compoundStrategies: Array.from(memCompoundStrategies.entries()),
      radarSettings: Array.from(memRadarSettings.entries()),
      autoTradePermissions: Array.from(memAutoTradePermissions.entries()),
      linkedChains: Array.from(memLinkedChains.entries()),
      platformState: exportPlatformSnapshot(),
      aiLearningState: exportAiLearningSnapshot(),
    });
  } catch (err) {
    console.error('[Dollarino Store] Failed to persist state:', err);
  }
}

attachPlatformPersistHook(persistLocalStore);
attachAiLearningPersistHook(persistLocalStore);

export function getStoreTelemetrySummary() {
  const wallets = Array.from(memWallets.values());
  const rules = Array.from(memRules.values());
  const positions = Array.from(memPositions.values());
  const activeRules = rules.filter((r) => r.status === 'active');
  const liveRules = activeRules.filter((r) => r.mode === 'live_vault');
  const demoRules = activeRules.filter((r) => r.mode !== 'live_vault');
  const openPositions = positions.filter((p) => p.status === 'open');
  const liveWallets = wallets.filter((w) => w.execution_mode === 'live_vault' && w.auto_loop_enabled === 1);
  return {
    totalWalletSessions: wallets.length,
    liveAutoLoopWallets: liveWallets.length,
    totalCopyRules: rules.length,
    activeCopyRules: activeRules.length,
    activeLiveRules: liveRules.length,
    activeDemoRules: demoRules.length,
    openPositions: openPositions.length,
    totalPositions: positions.length,
    botEventsCount: memEvents.length,
  };
}

export async function pauseAllBotsForWallets(env: Env, wallets: string[]): Promise<number> {
  const lowerSet = new Set(wallets.map((w) => w.trim().toLowerCase()).filter(Boolean));
  if (lowerSet.size === 0) return 0;
  let paused = 0;
  const nowIso = new Date().toISOString();
  for (const w of memWallets.values()) {
    if (lowerSet.has(w.wallet_address.toLowerCase())) {
      w.auto_loop_enabled = 0;
      w.kill_switch_engaged = 1;
      w.last_heartbeat_at = nowIso;
    }
  }
  for (const r of memRules.values()) {
    if (lowerSet.has(r.walletAddress.toLowerCase()) && r.status === 'active') {
      r.status = 'paused';
      r.updatedAt = nowIso;
      paused++;
      if (env.DB) {
        await env.DB.prepare('UPDATE copy_rules SET status = ?, updated_at = ? WHERE id = ?')
          .bind('paused', nowIso, r.id)
          .run()
          .catch(() => undefined);
      }
    }
  }
  persistLocalStore();
  return paused;
}

/**
 * Attaches an optional local disk persistence adapter (used by Node dev-server;
 * Cloudflare Workers continue using native D1 `env.DB` with zero Node imports).
 */
export function attachPersistenceBackend(
  loader: () => SerializedStore | null,
  saver: (data: SerializedStore) => void
): void {
  persistSaver = saver;
  try {
    const loaded = loader();
    if (!loaded) return;
    memWallets.clear();
    for (const w of loaded.wallets || []) memWallets.set(w.wallet_address, w);
    memRules.clear();
    for (const r of loaded.rules || []) memRules.set(r.id, r);
    memPositions.clear();
    for (const p of loaded.positions || []) memPositions.set(p.id, p);
    memEvents.length = 0;
    for (const e of (loaded.events || []).slice(0, 300)) memEvents.push(e);
    memGuardrails.clear();
    for (const [k, v] of loaded.guardrails || []) {
      memGuardrails.set(k, { ...DEFAULT_WALLET_GUARDRAILS, ...v });
    }
    memSecurityLists.clear();
    for (const [k, v] of loaded.securityLists || []) memSecurityLists.set(k, v);
    memBlockedThreats.clear();
    for (const [k, v] of loaded.blockedThreats || []) memBlockedThreats.set(k, v);
    memJournalEntries.clear();
    for (const [k, v] of loaded.journalEntries || []) memJournalEntries.set(k, v);
    memAiConfigs.clear();
    for (const [k, v] of loaded.aiConfigs || []) memAiConfigs.set(k, v);
    memAiSessions.clear();
    for (const [k, v] of loaded.aiSessions || []) memAiSessions.set(k, v);
    memSuspiciousTraders.clear();
    for (const [k, v] of loaded.suspiciousTraders || []) memSuspiciousTraders.set(k, v);
    memGuardianReports.clear();
    for (const [k, v] of loaded.guardianReports || []) memGuardianReports.set(k, v);
    memCompoundPlans.clear();
    for (const [k, v] of loaded.compoundPlans || []) memCompoundPlans.set(k, v);
    memProfitCards.clear();
    for (const [k, v] of loaded.profitCards || []) memProfitCards.set(k, v);
    memWalletAssetApprovals.clear();
    for (const [k, v] of loaded.walletAssetApprovals || []) memWalletAssetApprovals.set(k, v);
    memWalletOwnership.clear();
    for (const [k, v] of loaded.walletOwnership || []) memWalletOwnership.set(k, v);
    memCompoundStrategies.clear();
    for (const [k, v] of loaded.compoundStrategies || []) memCompoundStrategies.set(k, normalizeCompoundStrategy(v));
    memRadarSettings.clear();
    for (const [k, v] of loaded.radarSettings || []) memRadarSettings.set(k, v);
    memAutoTradePermissions.clear();
    for (const [k, v] of loaded.autoTradePermissions || []) memAutoTradePermissions.set(k, v);
    memLinkedChains.clear();
    for (const [k, v] of loaded.linkedChains || []) memLinkedChains.set(k, v);
    memAiAgents.clear();
    for (const [k, v] of loaded.aiAgents || []) memAiAgents.set(k, v);
    memAntiScamRules.clear();
    for (const [k, v] of loaded.antiScamRules || []) {
      memAntiScamRules.set(k, { ...DEFAULT_ANTI_SCAM_RULES, ...v });
    }
    if (loaded.platformState) {
      importPlatformSnapshot(loaded.platformState);
    }
    if (loaded.aiLearningState) {
      importAiLearningSnapshot(loaded.aiLearningState);
    }
    console.log(
      `[Dollarino Store] Hydrated persisted state: ${memWallets.size} wallets, ${memRules.size} rules, ${memPositions.size} positions, ${memEvents.length} events`
    );
  } catch (err) {
    console.error('[Dollarino Store] Failed to hydrate persisted state:', err);
  }
}

export function getWalletGuardrails(walletAddress: string): WalletGuardrails {
  const existing = memGuardrails.get(walletAddress);
  return existing ? { ...DEFAULT_WALLET_GUARDRAILS, ...existing } : { ...DEFAULT_WALLET_GUARDRAILS };
}

export function setWalletGuardrails(
  walletAddress: string,
  patch: Partial<WalletGuardrails>
): WalletGuardrails {
  const cur = getWalletGuardrails(walletAddress);
  const validPolicies: DuplicateTokenPolicy[] = ['merge_capped', 'no_duplicate', 'separate'];
  const next: WalletGuardrails = {
    dailyLossLimitUsd:
      patch.dailyLossLimitUsd !== undefined ? Math.max(0, round2(Number(patch.dailyLossLimitUsd))) : cur.dailyLossLimitUsd,
    antiMevProtection:
      patch.antiMevProtection !== undefined ? Boolean(patch.antiMevProtection) : cur.antiMevProtection,
    defaultSlippagePct:
      patch.defaultSlippagePct !== undefined
        ? Math.max(0.2, Math.min(15, round2(Number(patch.defaultSlippagePct))))
        : cur.defaultSlippagePct,
    duplicateTokenPolicy:
      patch.duplicateTokenPolicy && validPolicies.includes(patch.duplicateTokenPolicy)
        ? patch.duplicateTokenPolicy
        : cur.duplicateTokenPolicy,
    maxPerTokenExposurePct:
      patch.maxPerTokenExposurePct !== undefined
        ? Math.max(5, Math.min(100, round2(Number(patch.maxPerTokenExposurePct))))
        : cur.maxPerTokenExposurePct,
    maxPerTokenExposureUsd:
      patch.maxPerTokenExposureUsd !== undefined
        ? Math.max(5, Math.min(100_000, round2(Number(patch.maxPerTokenExposureUsd))))
        : cur.maxPerTokenExposureUsd,
    maxTotalOpenPositions:
      patch.maxTotalOpenPositions !== undefined
        ? Math.max(1, Math.min(50, Math.round(Number(patch.maxTotalOpenPositions))))
        : cur.maxTotalOpenPositions,
    minFreeVaultReservePct:
      patch.minFreeVaultReservePct !== undefined
        ? Math.max(0, Math.min(60, round2(Number(patch.minFreeVaultReservePct))))
        : cur.minFreeVaultReservePct,
    postSlCooldownMinutes:
      patch.postSlCooldownMinutes !== undefined
        ? Math.max(0, Math.min(1440, Math.round(Number(patch.postSlCooldownMinutes))))
        : cur.postSlCooldownMinutes,
    maxEntryChasePct1h:
      patch.maxEntryChasePct1h !== undefined
        ? Math.max(5, Math.min(300, round2(Number(patch.maxEntryChasePct1h))))
        : cur.maxEntryChasePct1h,
    autoJournalOnClose:
      patch.autoJournalOnClose !== undefined ? Boolean(patch.autoJournalOnClose) : cur.autoJournalOnClose,
    sleepSafeMode:
      patch.sleepSafeMode !== undefined ? Boolean(patch.sleepSafeMode) : cur.sleepSafeMode ?? false,
    profitSkimPct:
      patch.profitSkimPct !== undefined
        ? Math.max(0, Math.min(50, Math.round(Number(patch.profitSkimPct))))
        : cur.profitSkimPct ?? 0,
    aiAutoGuardianEnabled:
      patch.aiAutoGuardianEnabled !== undefined
        ? Boolean(patch.aiAutoGuardianEnabled)
        : cur.aiAutoGuardianEnabled ?? true,
    defaultExitMode:
      patch.defaultExitMode && (['hybrid', 'custom_tpsl', 'mirror_sell'] as ExitMode[]).includes(patch.defaultExitMode)
        ? patch.defaultExitMode
        : cur.defaultExitMode ?? 'hybrid',
    aiConsensusScaleInEnabled:
      patch.aiConsensusScaleInEnabled !== undefined
        ? Boolean(patch.aiConsensusScaleInEnabled)
        : cur.aiConsensusScaleInEnabled ?? true,
    maxConsensusMultiplier:
      patch.maxConsensusMultiplier !== undefined
        ? Math.max(1.1, Math.min(2.5, round2(Number(patch.maxConsensusMultiplier))))
        : cur.maxConsensusMultiplier ?? 1.8,
    useExclusiveExternalAi:
      patch.useExclusiveExternalAi !== undefined
        ? Boolean(patch.useExclusiveExternalAi)
        : cur.useExclusiveExternalAi ?? false,
    exclusiveExternalAiModelId:
      patch.exclusiveExternalAiModelId !== undefined
        ? patch.exclusiveExternalAiModelId || undefined
        : cur.exclusiveExternalAiModelId,
    botTermsAccepted:
      patch.botTermsAccepted !== undefined
        ? Boolean(patch.botTermsAccepted)
        : cur.botTermsAccepted ?? false,
    botTermsAcceptedAt:
      patch.botTermsAcceptedAt !== undefined
        ? patch.botTermsAcceptedAt || undefined
        : cur.botTermsAcceptedAt,
    activeTradingEngines: patch.activeTradingEngines
      ? {
          copyTrade: Boolean(patch.activeTradingEngines.copyTrade),
          dexRadar: Boolean(patch.activeTradingEngines.dexRadar),
          compound: Boolean(patch.activeTradingEngines.compound),
        }
      : cur.activeTradingEngines ?? { copyTrade: true, dexRadar: false, compound: false },
  };
  memGuardrails.set(walletAddress, next);
  persistLocalStore();
  return next;
}

export function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function deriveDeterministicVaultAddress(walletAddress: string): string {
  let hash = 2166136261;
  for (let i = 0; i < walletAddress.length; i++) {
    hash ^= walletAddress.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex1 = (hash >>> 0).toString(16).padStart(8, '0');
  const hex2 = Math.imul(hash ^ 0x9e3779b9, 2654435761 >>> 0).toString(16).padStart(8, '0');
  return `0xD011A${hex1}${hex2}7A9C3F41B2E08D6F5C1E2A9`.slice(0, 42);
}

export async function getOrCreateWalletSession(
  env: Env,
  walletAddress: string,
  opts?: {
    provider?: WalletSessionState['provider'];
    chainType?: string;
    mainWalletBalanceUsd?: number;
    forceUpdateBalance?: boolean;
  }
): Promise<WalletSessionState> {
  const cleanAddr = walletAddress.trim() || '0x71C7656EC7ab88b098defB751B7401B5f6d8976F';
  const isRealOnChain = isRealOnChainWalletAddress(cleanAddr);
  const nowIso = new Date().toISOString();

  if (env.DB) {
    const existing = await env.DB.prepare('SELECT * FROM wallet_sessions WHERE wallet_address = ?')
      .bind(cleanAddr)
      .first<RawWalletRow>();

    if (!existing) {
      const vaultAddr = deriveDeterministicVaultAddress(cleanAddr);
      const sessionKeyId = `sk_dl_${Math.random().toString(36).slice(2, 10)}`;
      // ZERO FAKE BALANCES for real on-chain wallets! Demo / synthetic test wallets keep sandbox balances.
      const mainBal = isRealOnChain
        ? typeof opts?.mainWalletBalanceUsd === 'number'
          ? round2(Math.max(0, opts.mainWalletBalanceUsd))
          : 0
        : opts?.mainWalletBalanceUsd ?? 1000;
      const vaultBal = isRealOnChain ? 0 : 200;
      const copyBal = isRealOnChain ? 0 : 100;
      const radarBal = isRealOnChain ? 0 : 50;
      const compoundBal = isRealOnChain ? 0 : 50;
      await env.DB.prepare(
        `INSERT INTO wallet_sessions
         (wallet_address, chain_type, provider, main_wallet_balance_usd, vault_balance_usd, copy_vault_balance_usd, radar_vault_balance_usd, compound_vault_balance_usd, vault_contract_address, session_key_id, session_key_active, execution_mode, kill_switch_engaged, auto_loop_enabled, last_heartbeat_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'paper', 0, 0, ?, ?, ?)`
      )
        .bind(
          cleanAddr,
          opts?.chainType ?? 'multichain',
          opts?.provider ?? 'trust_wallet',
          mainBal,
          vaultBal,
          copyBal,
          radarBal,
          compoundBal,
          vaultAddr,
          sessionKeyId,
          nowIso,
          nowIso,
          nowIso
        )
        .run();
    } else if (opts?.provider || (opts?.forceUpdateBalance && typeof opts?.mainWalletBalanceUsd === 'number')) {
      await env.DB.prepare(
        `UPDATE wallet_sessions SET provider = COALESCE(?, provider), main_wallet_balance_usd = COALESCE(?, main_wallet_balance_usd), updated_at = ? WHERE wallet_address = ?`
      )
        .bind(
          opts?.provider ?? null,
          opts?.forceUpdateBalance ? round2(Math.max(0, opts?.mainWalletBalanceUsd ?? 0)) : null,
          nowIso,
          cleanAddr
        )
        .run();
    }
  } else {
    let row = memWallets.get(cleanAddr);
    if (!row) {
      const mainBal = isRealOnChain
        ? typeof opts?.mainWalletBalanceUsd === 'number'
          ? round2(Math.max(0, opts.mainWalletBalanceUsd))
          : 0
        : opts?.mainWalletBalanceUsd ?? 1000;
      row = {
        wallet_address: cleanAddr,
        chain_type: opts?.chainType ?? 'multichain',
        provider: opts?.provider ?? 'trust_wallet',
        main_wallet_balance_usd: mainBal,
        vault_balance_usd: isRealOnChain ? 0 : 200,
        copy_vault_balance_usd: isRealOnChain ? 0 : 100,
        radar_vault_balance_usd: isRealOnChain ? 0 : 50,
        compound_vault_balance_usd: isRealOnChain ? 0 : 50,
        vault_contract_address: deriveDeterministicVaultAddress(cleanAddr),
        session_key_id: `sk_dl_${Math.random().toString(36).slice(2, 10)}`,
        session_key_active: 1,
        execution_mode: 'paper',
        kill_switch_engaged: 0,
        auto_loop_enabled: 0,
        last_heartbeat_at: nowIso,
      };
      memWallets.set(cleanAddr, row);
    } else {
      ensureSubVaultBalances(row);
      if (opts?.provider) row.provider = opts.provider;
      if (opts?.forceUpdateBalance && typeof opts?.mainWalletBalanceUsd === 'number') {
        row.main_wallet_balance_usd = round2(Math.max(0, opts.mainWalletBalanceUsd));
      }
      row.last_heartbeat_at = nowIso;
    }
    persistLocalStore();
  }

  return getWalletSessionState(env, cleanAddr);
}

export async function getWalletSessionState(env: Env, walletAddress: string): Promise<WalletSessionState> {
  let row: RawWalletRow | null = null;
  if (env.DB) {
    row = await env.DB.prepare('SELECT * FROM wallet_sessions WHERE wallet_address = ?')
      .bind(walletAddress)
      .first<RawWalletRow>();
  } else {
    row = memWallets.get(walletAddress) ?? null;
  }

  if (!row) {
    return getOrCreateWalletSession(env, walletAddress);
  }

  const rules = await listCopyRules(env, walletAddress);
  const positions = await listPositions(env, walletAddress);
  const openPos = positions.filter((p) => p.status === 'open');
  const activeRules = rules.filter((r) => r.status === 'active');

  const allocatedTotalUsd = round2(activeRules.reduce((s, r) => s + r.allocatedBudgetUsd, 0));
  const inPositionsUsd = round2(openPos.reduce((s, p) => s + p.remainingAmountUsd, 0));
  const unrealizedTotal = round2(openPos.reduce((s, p) => s + p.unrealizedPnlUsd, 0));
  const totalRealizedPnlUsd = round2(positions.reduce((s, p) => s + p.realizedPnlUsd, 0));

  const guardrails = getWalletGuardrails(row.wallet_address);
  const sub = ensureSubVaultBalances(row);
  const vaults = {
    copy: buildSubVaultSummary('copy', sub.copy, positions),
    radar: buildSubVaultSummary('radar', sub.radar, positions),
    compound: buildSubVaultSummary('compound', sub.compound, positions),
  };

  const ownershipMeta = getWalletOwnershipMeta(row.wallet_address);
  const compoundStrategy = getCompoundStrategyState(row.wallet_address);
  const radarSettings = getRadarBotSettings(row.wallet_address);
  const autoTradePermission = getAutoTradePermission(row.wallet_address);
  const linkedChains = getLinkedChains(row.wallet_address);

  return {
    walletAddress: row.wallet_address,
    chainType: row.chain_type,
    provider: row.provider,
    ownershipStatus: ownershipMeta.ownershipStatus,
    verifiedAt: ownershipMeta.verifiedAt,
    verifiedChainId: ownershipMeta.verifiedChainId,
    liveOnChainUsd: ownershipMeta.liveOnChainUsd,
    liveOnChainScannedAt: ownershipMeta.liveOnChainScannedAt,
    linkedChains,
    autoTradePermission,
    compoundStrategy,
    radarSettings,
    mainWalletBalanceUsd: round2(row.main_wallet_balance_usd),
    vaultBalanceUsd: sub.total,
    copyVaultBalanceUsd: sub.copy,
    radarVaultBalanceUsd: sub.radar,
    compoundVaultBalanceUsd: sub.compound,
    vaults,
    vaultContractAddress: row.vault_contract_address,
    sessionKeyId: row.session_key_id,
    sessionKeyActive: row.session_key_active === 1,
    executionMode: row.execution_mode === 'live_vault' ? 'live_vault' : 'paper',
    killSwitchEngaged: row.kill_switch_engaged === 1,
    autoLoopEnabled: row.auto_loop_enabled === 1,
    lastHeartbeatAt: row.last_heartbeat_at || new Date().toISOString(),
    allocatedTotalUsd,
    inPositionsUsd,
    todayPnlUsd: round2(unrealizedTotal + totalRealizedPnlUsd),
    totalRealizedPnlUsd,
    activeBotsCount: activeRules.length,
    openPositionsCount: openPos.length,
    dailyLossLimitUsd: guardrails.dailyLossLimitUsd,
    antiMevProtection: guardrails.antiMevProtection,
    defaultSlippagePct: guardrails.defaultSlippagePct,
    duplicateTokenPolicy: guardrails.duplicateTokenPolicy,
    maxPerTokenExposurePct: guardrails.maxPerTokenExposurePct,
    maxPerTokenExposureUsd: guardrails.maxPerTokenExposureUsd,
    maxTotalOpenPositions: guardrails.maxTotalOpenPositions,
    minFreeVaultReservePct: guardrails.minFreeVaultReservePct,
    postSlCooldownMinutes: guardrails.postSlCooldownMinutes,
    maxEntryChasePct1h: guardrails.maxEntryChasePct1h,
    autoJournalOnClose: guardrails.autoJournalOnClose,
    sleepSafeMode: guardrails.sleepSafeMode ?? false,
    profitSkimPct: guardrails.profitSkimPct ?? 0,
    aiAutoGuardianEnabled: guardrails.aiAutoGuardianEnabled ?? true,
    defaultExitMode: guardrails.defaultExitMode ?? 'hybrid',
    aiConsensusScaleInEnabled: guardrails.aiConsensusScaleInEnabled ?? true,
    maxConsensusMultiplier: guardrails.maxConsensusMultiplier ?? 1.8,
    useExclusiveExternalAi: guardrails.useExclusiveExternalAi ?? false,
    exclusiveExternalAiModelId: guardrails.exclusiveExternalAiModelId,
    botTermsAccepted: guardrails.botTermsAccepted ?? false,
    botTermsAcceptedAt: guardrails.botTermsAcceptedAt,
    activeTradingEngines: guardrails.activeTradingEngines ?? {
      copyTrade: true,
      dexRadar: false,
      compound: false,
    },
  };
}

export async function updateWalletRow(
  env: Env,
  walletAddress: string,
  patch: Partial<{
    mainWalletBalanceUsd: number;
    vaultBalanceUsd: number;
    sessionKeyActive: boolean;
    sessionKeyId: string;
    executionMode: ExecutionMode;
    killSwitchEngaged: boolean;
    autoLoopEnabled: boolean;
    lastHeartbeatAt: string;
  }>
): Promise<void> {
  const nowIso = new Date().toISOString();
  if (env.DB) {
    const sets: string[] = ['updated_at = ?'];
    const vals: unknown[] = [nowIso];
    if (patch.mainWalletBalanceUsd !== undefined) {
      sets.push('main_wallet_balance_usd = ?');
      vals.push(round2(patch.mainWalletBalanceUsd));
    }
    if (patch.vaultBalanceUsd !== undefined) {
      sets.push('vault_balance_usd = ?');
      vals.push(round2(patch.vaultBalanceUsd));
    }
    if (patch.sessionKeyActive !== undefined) {
      sets.push('session_key_active = ?');
      vals.push(patch.sessionKeyActive ? 1 : 0);
    }
    if (patch.sessionKeyId !== undefined) {
      sets.push('session_key_id = ?');
      vals.push(patch.sessionKeyId);
    }
    if (patch.executionMode !== undefined) {
      sets.push('execution_mode = ?');
      vals.push(patch.executionMode);
    }
    if (patch.killSwitchEngaged !== undefined) {
      sets.push('kill_switch_engaged = ?');
      vals.push(patch.killSwitchEngaged ? 1 : 0);
    }
    if (patch.autoLoopEnabled !== undefined) {
      sets.push('auto_loop_enabled = ?');
      vals.push(patch.autoLoopEnabled ? 1 : 0);
    }
    if (patch.lastHeartbeatAt !== undefined) {
      sets.push('last_heartbeat_at = ?');
      vals.push(patch.lastHeartbeatAt);
    }
    vals.push(walletAddress);
    await env.DB.prepare(`UPDATE wallet_sessions SET ${sets.join(', ')} WHERE wallet_address = ?`)
      .bind(...vals)
      .run();
  } else {
    const row = memWallets.get(walletAddress);
    if (!row) return;
    if (patch.mainWalletBalanceUsd !== undefined) row.main_wallet_balance_usd = round2(patch.mainWalletBalanceUsd);
    if (patch.vaultBalanceUsd !== undefined) row.vault_balance_usd = round2(patch.vaultBalanceUsd);
    if (patch.sessionKeyActive !== undefined) row.session_key_active = patch.sessionKeyActive ? 1 : 0;
    if (patch.sessionKeyId !== undefined) row.session_key_id = patch.sessionKeyId;
    if (patch.executionMode !== undefined) row.execution_mode = patch.executionMode;
    if (patch.killSwitchEngaged !== undefined) row.kill_switch_engaged = patch.killSwitchEngaged ? 1 : 0;
    if (patch.autoLoopEnabled !== undefined) row.auto_loop_enabled = patch.autoLoopEnabled ? 1 : 0;
    if (patch.lastHeartbeatAt !== undefined) row.last_heartbeat_at = patch.lastHeartbeatAt;
    persistLocalStore();
  }
}

export async function listAllWalletAddresses(env: Env): Promise<string[]> {
  if (env.DB) {
    const res = await env.DB.prepare('SELECT wallet_address FROM wallet_sessions WHERE kill_switch_engaged = 0').all<{
      wallet_address: string;
    }>();
    return (res.results ?? []).map((r) => r.wallet_address);
  }
  return Array.from(memWallets.values())
    .filter((w) => w.kill_switch_engaged === 0)
    .map((w) => w.wallet_address);
}

// High-efficiency cached list of ONLY wallets that currently have open positions, active rules, or scanning compound plans
let activeWalletsCache: { expiresAt: number; addresses: string[] } | null = null;

export function invalidateActiveTradingWalletsCache() {
  activeWalletsCache = null;
}

export async function listActiveTradingWalletAddresses(env: Env): Promise<string[]> {
  const now = Date.now();
  if (activeWalletsCache && activeWalletsCache.expiresAt > now) {
    return activeWalletsCache.addresses;
  }

  const set = new Set<string>();
  for (const [addr, plan] of memCompoundPlans.entries()) {
    if (plan.config.enabled && plan.status === 'scanning') set.add(addr);
  }

  if (env.DB) {
    const res = await env.DB.prepare(
      `SELECT DISTINCT wallet_address FROM copy_positions WHERE status = 'open'
       UNION
       SELECT DISTINCT wallet_address FROM copy_rules WHERE status = 'active'`
    ).all<{ wallet_address: string }>();
    for (const r of res.results ?? []) {
      if (r.wallet_address) set.add(r.wallet_address);
    }
  } else {
    for (const p of memPositions.values()) {
      if (p.status === 'open') set.add(p.walletAddress);
    }
    for (const r of memRules.values()) {
      if (r.status === 'active') set.add(r.walletAddress);
    }
  }

  const addresses = Array.from(set);
  activeWalletsCache = {
    expiresAt: now + 120_000, // 2-minute TTL, invalidated immediately on rule/position/compound writes
    addresses,
  };
  return addresses;
}

// Per-wallet async mutex to prevent read-modify-write race conditions across concurrent ticks & user actions
const walletLocks = new Map<string, Promise<unknown>>();

export async function withWalletLock<T>(walletAddress: string, fn: () => Promise<T>): Promise<T> {
  const prev = walletLocks.get(walletAddress) || Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => gate);
  walletLocks.set(walletAddress, chained);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (walletLocks.get(walletAddress) === chained) {
      walletLocks.delete(walletAddress);
    }
  }
}

/**
 * Atomic Sub-Vault balance delta adjustment (strictly isolates Copy / Radar / Compound vaults).
 */
export async function adjustSubVaultBalanceUsd(
  env: Env,
  walletAddress: string,
  vault: VaultId,
  deltaUsd: number
): Promise<number> {
  const cleanDelta = round2(deltaUsd);
  const nowIso = new Date().toISOString();
  if (env.DB) {
    const col =
      vault === 'radar'
        ? 'radar_vault_balance_usd'
        : vault === 'compound'
          ? 'compound_vault_balance_usd'
          : 'copy_vault_balance_usd';
    // Ensure legacy NULL sub-vault columns are initialized from vault_balance_usd before applying delta
    await env.DB.prepare(
      `UPDATE wallet_sessions
       SET copy_vault_balance_usd = COALESCE(copy_vault_balance_usd, ROUND(vault_balance_usd * 0.50, 2)),
           radar_vault_balance_usd = COALESCE(radar_vault_balance_usd, ROUND(vault_balance_usd * 0.25, 2)),
           compound_vault_balance_usd = COALESCE(compound_vault_balance_usd, ROUND(vault_balance_usd * 0.25, 2))
       WHERE wallet_address = ? AND copy_vault_balance_usd IS NULL`
    )
      .bind(walletAddress)
      .run();
    await env.DB.prepare(
      `UPDATE wallet_sessions
       SET ${col} = MAX(0, ROUND(COALESCE(${col}, 0) + ?, 2)),
           vault_balance_usd = ROUND(
             MAX(0, ROUND(COALESCE(copy_vault_balance_usd, 0) + CASE WHEN ? = 'copy' THEN ? ELSE 0 END, 2)) +
             MAX(0, ROUND(COALESCE(radar_vault_balance_usd, 0) + CASE WHEN ? = 'radar' THEN ? ELSE 0 END, 2)) +
             MAX(0, ROUND(COALESCE(compound_vault_balance_usd, 0) + CASE WHEN ? = 'compound' THEN ? ELSE 0 END, 2)),
             2
           ),
           updated_at = ?
       WHERE wallet_address = ?`
    )
      .bind(cleanDelta, vault, cleanDelta, vault, cleanDelta, vault, cleanDelta, nowIso, walletAddress)
      .run();
    const row = await env.DB.prepare(
      `SELECT copy_vault_balance_usd, radar_vault_balance_usd, compound_vault_balance_usd FROM wallet_sessions WHERE wallet_address = ?`
    )
      .bind(walletAddress)
      .first<{
        copy_vault_balance_usd: number;
        radar_vault_balance_usd: number;
        compound_vault_balance_usd: number;
      }>();
    if (!row) return 0;
    return vault === 'radar'
      ? round2(row.radar_vault_balance_usd ?? 0)
      : vault === 'compound'
        ? round2(row.compound_vault_balance_usd ?? 0)
        : round2(row.copy_vault_balance_usd ?? 0);
  }
  const row = memWallets.get(walletAddress);
  if (!row) return 0;
  const sub = ensureSubVaultBalances(row);
  if (vault === 'copy') {
    row.copy_vault_balance_usd = round2(Math.max(0, sub.copy + cleanDelta));
  } else if (vault === 'radar') {
    row.radar_vault_balance_usd = round2(Math.max(0, sub.radar + cleanDelta));
  } else {
    row.compound_vault_balance_usd = round2(Math.max(0, sub.compound + cleanDelta));
  }
  row.vault_balance_usd = round2(
    (row.copy_vault_balance_usd ?? 0) +
      (row.radar_vault_balance_usd ?? 0) +
      (row.compound_vault_balance_usd ?? 0)
  );
  row.last_heartbeat_at = nowIso;
  persistLocalStore();
  return vault === 'copy'
    ? row.copy_vault_balance_usd!
    : vault === 'radar'
      ? row.radar_vault_balance_usd!
      : row.compound_vault_balance_usd!;
}

/**
 * Atomic Vault balance delta adjustment (defaults to 'copy' vault for backwards compatibility).
 */
export async function adjustVaultBalanceUsd(
  env: Env,
  walletAddress: string,
  deltaUsd: number,
  vault: VaultId = 'copy'
): Promise<number> {
  return adjustSubVaultBalanceUsd(env, walletAddress, vault, deltaUsd);
}

// ==================== COPY RULES ====================

function mapRuleRow(r: Record<string, unknown>): CopyRule {
  return {
    id: String(r.id),
    walletAddress: String(r.wallet_address),
    traderId: String(r.trader_id),
    traderName: String(r.trader_name),
    traderAddress: String(r.trader_address),
    chain: String(r.chain) as CopyRule['chain'],
    status: String(r.status) as CopyRule['status'],
    mode: String(r.mode) as CopyRule['mode'],
    allocatedBudgetUsd: Number(r.allocated_budget_usd),
    spentBudgetUsd: Number(r.spent_budget_usd),
    perTradeMode: String(r.per_trade_mode) as CopyRule['perTradeMode'],
    perTradeValue: Number(r.per_trade_value),
    maxOpenPositions: Number(r.max_open_positions),
    tpslUnit: String(r.tpsl_unit) as CopyRule['tpslUnit'],
    slValue: Number(r.sl_value),
    trailingSlEnabled: Number(r.trailing_sl_enabled) === 1,
    autoBreakevenAfterTp1: Number(r.auto_breakeven_after_tp1) === 1,
    tp1Target: Number(r.tp1_target),
    tp1SellPct: Number(r.tp1_sell_pct),
    tp2Target: Number(r.tp2_target),
    tp2SellPct: Number(r.tp2_sell_pct),
    tp3Target: Number(r.tp3_target),
    tp3SellPct: Number(r.tp3_sell_pct),
    exitMode: String(r.exit_mode) as CopyRule['exitMode'],
    maxSlippagePct: Number(r.max_slippage_pct),
    maxEntryDeviationPct: Number(r.max_entry_deviation_pct),
    speedTier: String(r.speed_tier) as CopyRule['speedTier'],
    antiRugMinScore: Number(r.anti_rug_min_score),
    minLiquidityUsd: Number(r.min_liquidity_usd),
    totalTrades: Number(r.total_trades),
    realizedPnlUsd: Number(r.realized_pnl_usd),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export async function listCopyRules(env: Env, walletAddress: string): Promise<CopyRule[]> {
  if (env.DB) {
    const res = await env.DB.prepare('SELECT * FROM copy_rules WHERE wallet_address = ? ORDER BY created_at DESC')
      .bind(walletAddress)
      .all<Record<string, unknown>>();
    return (res.results ?? []).map(mapRuleRow);
  }
  return Array.from(memRules.values())
    .filter((r) => r.walletAddress === walletAddress)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function upsertCopyRule(env: Env, rule: CopyRule): Promise<CopyRule> {
  if (env.DB) {
    await env.DB.prepare(
      `INSERT INTO copy_rules (
        id, wallet_address, trader_id, trader_name, trader_address, chain, status, mode,
        allocated_budget_usd, spent_budget_usd, per_trade_mode, per_trade_value, max_open_positions,
        tpsl_unit, sl_value, trailing_sl_enabled, auto_breakeven_after_tp1,
        tp1_target, tp1_sell_pct, tp2_target, tp2_sell_pct, tp3_target, tp3_sell_pct,
        exit_mode, max_slippage_pct, max_entry_deviation_pct, speed_tier, anti_rug_min_score, min_liquidity_usd,
        total_trades, realized_pnl_usd, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        status=excluded.status, mode=excluded.mode, allocated_budget_usd=excluded.allocated_budget_usd,
        spent_budget_usd=excluded.spent_budget_usd, per_trade_mode=excluded.per_trade_mode,
        per_trade_value=excluded.per_trade_value, max_open_positions=excluded.max_open_positions,
        tpsl_unit=excluded.tpsl_unit, sl_value=excluded.sl_value, trailing_sl_enabled=excluded.trailing_sl_enabled,
        auto_breakeven_after_tp1=excluded.auto_breakeven_after_tp1,
        tp1_target=excluded.tp1_target, tp1_sell_pct=excluded.tp1_sell_pct,
        tp2_target=excluded.tp2_target, tp2_sell_pct=excluded.tp2_sell_pct,
        tp3_target=excluded.tp3_target, tp3_sell_pct=excluded.tp3_sell_pct,
        exit_mode=excluded.exit_mode, max_slippage_pct=excluded.max_slippage_pct,
        max_entry_deviation_pct=excluded.max_entry_deviation_pct, speed_tier=excluded.speed_tier,
        anti_rug_min_score=excluded.anti_rug_min_score, min_liquidity_usd=excluded.min_liquidity_usd,
        total_trades=excluded.total_trades, realized_pnl_usd=excluded.realized_pnl_usd, updated_at=excluded.updated_at`
    )
      .bind(
        rule.id,
        rule.walletAddress,
        rule.traderId,
        rule.traderName,
        rule.traderAddress,
        rule.chain,
        rule.status,
        rule.mode,
        rule.allocatedBudgetUsd,
        rule.spentBudgetUsd,
        rule.perTradeMode,
        rule.perTradeValue,
        rule.maxOpenPositions,
        rule.tpslUnit,
        rule.slValue,
        rule.trailingSlEnabled ? 1 : 0,
        rule.autoBreakevenAfterTp1 ? 1 : 0,
        rule.tp1Target,
        rule.tp1SellPct,
        rule.tp2Target,
        rule.tp2SellPct,
        rule.tp3Target,
        rule.tp3SellPct,
        rule.exitMode,
        rule.maxSlippagePct,
        rule.maxEntryDeviationPct,
        rule.speedTier,
        rule.antiRugMinScore,
        rule.minLiquidityUsd,
        rule.totalTrades,
        rule.realizedPnlUsd,
        rule.createdAt,
        rule.updatedAt
      )
      .run();
  } else {
    memRules.set(rule.id, { ...rule });
    persistLocalStore();
  }
  invalidateActiveTradingWalletsCache();
  return rule;
}

export async function deleteCopyRule(env: Env, walletAddress: string, ruleId: string): Promise<boolean> {
  invalidateActiveTradingWalletsCache();
  if (env.DB) {
    const res = await env.DB.prepare('DELETE FROM copy_rules WHERE id = ? AND wallet_address = ?')
      .bind(ruleId, walletAddress)
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }
  const existing = memRules.get(ruleId);
  if (existing && existing.walletAddress === walletAddress) {
    memRules.delete(ruleId);
    persistLocalStore();
    return true;
  }
  return false;
}

// ==================== POSITIONS ====================

function mapPositionRow(r: Record<string, unknown>): CopyPosition {
  return {
    id: String(r.id),
    walletAddress: String(r.wallet_address),
    ruleId: r.rule_id ? String(r.rule_id) : undefined,
    traderId: r.trader_id ? String(r.trader_id) : undefined,
    traderName: r.trader_name ? String(r.trader_name) : undefined,
    source: String(r.source) as CopyPosition['source'],
    mode: String(r.mode) as CopyPosition['mode'],
    chain: String(r.chain) as CopyPosition['chain'],
    tokenAddress: String(r.token_address),
    tokenSymbol: String(r.token_symbol),
    tokenName: String(r.token_name),
    tokenImage: r.token_image ? String(r.token_image) : undefined,
    pairAddress: r.pair_address ? String(r.pair_address) : undefined,
    entryPriceUsd: Number(r.entry_price_usd),
    currentPriceUsd: Number(r.current_price_usd),
    highestPriceUsd: Number(r.highest_price_usd),
    initialAmountUsd: Number(r.initial_amount_usd),
    remainingAmountUsd: Number(r.remaining_amount_usd),
    remainingPct: Number(r.remaining_pct),
    realizedPnlUsd: Number(r.realized_pnl_usd),
    unrealizedPnlUsd: Number(r.unrealized_pnl_usd),
    tpslUnit: String(r.tpsl_unit) as CopyPosition['tpslUnit'],
    slPriceUsd: Number(r.sl_price_usd),
    slValue: Number(r.sl_value),
    trailingSlEnabled: Number(r.trailing_sl_enabled) === 1,
    autoBreakevenAfterTp1: Number(r.auto_breakeven_after_tp1) === 1,
    breakevenActive: Number(r.breakeven_active) === 1,
    tp1PriceUsd: Number(r.tp1_price_usd),
    tp1Target: Number(r.tp1_target),
    tp1SellPct: Number(r.tp1_sell_pct),
    tp1Hit: Number(r.tp1_hit) === 1,
    tp2PriceUsd: Number(r.tp2_price_usd),
    tp2Target: Number(r.tp2_target),
    tp2SellPct: Number(r.tp2_sell_pct),
    tp2Hit: Number(r.tp2_hit) === 1,
    tp3PriceUsd: Number(r.tp3_price_usd),
    tp3Target: Number(r.tp3_target),
    tp3SellPct: Number(r.tp3_sell_pct),
    tp3Hit: Number(r.tp3_hit) === 1,
    safetyScore: Number(r.safety_score),
    status: String(r.status) as CopyPosition['status'],
    closeReason: r.close_reason ? String(r.close_reason) : undefined,
    openedAt: String(r.opened_at),
    closedAt: r.closed_at ? String(r.closed_at) : undefined,
    updatedAt: String(r.updated_at),
  };
}

export async function listPositions(env: Env, walletAddress: string, status?: 'open' | 'closed'): Promise<CopyPosition[]> {
  if (env.DB) {
    const sql = status
      ? 'SELECT * FROM copy_positions WHERE wallet_address = ? AND status = ? ORDER BY opened_at DESC LIMIT 100'
      : 'SELECT * FROM copy_positions WHERE wallet_address = ? ORDER BY opened_at DESC LIMIT 100';
    const stmt = status ? env.DB.prepare(sql).bind(walletAddress, status) : env.DB.prepare(sql).bind(walletAddress);
    const res = await stmt.all<Record<string, unknown>>();
    return (res.results ?? []).map(mapPositionRow);
  }
  return Array.from(memPositions.values())
    .filter((p) => p.walletAddress === walletAddress && (!status || p.status === status))
    .sort((a, b) => b.openedAt.localeCompare(a.openedAt))
    .slice(0, 100);
}

export async function upsertPosition(env: Env, pos: CopyPosition): Promise<CopyPosition> {
  if (env.DB) {
    await env.DB.prepare(
      `INSERT INTO copy_positions (
        id, wallet_address, rule_id, trader_id, trader_name, source, mode, chain,
        token_address, token_symbol, token_name, token_image, pair_address,
        entry_price_usd, current_price_usd, highest_price_usd, initial_amount_usd, remaining_amount_usd, remaining_pct,
        realized_pnl_usd, unrealized_pnl_usd, tpsl_unit, sl_price_usd, sl_value,
        trailing_sl_enabled, auto_breakeven_after_tp1, breakeven_active,
        tp1_price_usd, tp1_target, tp1_sell_pct, tp1_hit,
        tp2_price_usd, tp2_target, tp2_sell_pct, tp2_hit,
        tp3_price_usd, tp3_target, tp3_sell_pct, tp3_hit,
        safety_score, status, close_reason, opened_at, closed_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        entry_price_usd=excluded.entry_price_usd, initial_amount_usd=excluded.initial_amount_usd,
        current_price_usd=excluded.current_price_usd, highest_price_usd=excluded.highest_price_usd,
        remaining_amount_usd=excluded.remaining_amount_usd, remaining_pct=excluded.remaining_pct,
        realized_pnl_usd=excluded.realized_pnl_usd, unrealized_pnl_usd=excluded.unrealized_pnl_usd,
        sl_price_usd=excluded.sl_price_usd, sl_value=excluded.sl_value,
        trailing_sl_enabled=excluded.trailing_sl_enabled, auto_breakeven_after_tp1=excluded.auto_breakeven_after_tp1,
        breakeven_active=excluded.breakeven_active,
        tp1_price_usd=excluded.tp1_price_usd, tp1_target=excluded.tp1_target, tp1_hit=excluded.tp1_hit,
        tp2_price_usd=excluded.tp2_price_usd, tp2_target=excluded.tp2_target, tp2_hit=excluded.tp2_hit,
        tp3_price_usd=excluded.tp3_price_usd, tp3_target=excluded.tp3_target, tp3_hit=excluded.tp3_hit,
        status=excluded.status, close_reason=excluded.close_reason, closed_at=excluded.closed_at, updated_at=excluded.updated_at`
    )
      .bind(
        pos.id,
        pos.walletAddress,
        pos.ruleId ?? null,
        pos.traderId ?? null,
        pos.traderName ?? null,
        pos.source,
        pos.mode,
        pos.chain,
        pos.tokenAddress,
        pos.tokenSymbol,
        pos.tokenName,
        pos.tokenImage ?? null,
        pos.pairAddress ?? null,
        pos.entryPriceUsd,
        pos.currentPriceUsd,
        pos.highestPriceUsd,
        pos.initialAmountUsd,
        pos.remainingAmountUsd,
        pos.remainingPct,
        pos.realizedPnlUsd,
        pos.unrealizedPnlUsd,
        pos.tpslUnit,
        pos.slPriceUsd,
        pos.slValue,
        pos.trailingSlEnabled ? 1 : 0,
        pos.autoBreakevenAfterTp1 ? 1 : 0,
        pos.breakevenActive ? 1 : 0,
        pos.tp1PriceUsd,
        pos.tp1Target,
        pos.tp1SellPct,
        pos.tp1Hit ? 1 : 0,
        pos.tp2PriceUsd,
        pos.tp2Target,
        pos.tp2SellPct,
        pos.tp2Hit ? 1 : 0,
        pos.tp3PriceUsd,
        pos.tp3Target,
        pos.tp3SellPct,
        pos.tp3Hit ? 1 : 0,
        pos.safetyScore,
        pos.status,
        pos.closeReason ?? null,
        pos.openedAt,
        pos.closedAt ?? null,
        pos.updatedAt
      )
      .run();
  } else {
    memPositions.set(pos.id, { ...pos });
    persistLocalStore();
  }
  invalidateActiveTradingWalletsCache();
  return pos;
}

// ==================== EVENTS ====================

export async function recordBotEvent(
  env: Env,
  ev: Omit<BotEvent, 'id' | 'createdAt'>
): Promise<BotEvent> {
  const full: BotEvent = {
    ...ev,
    id: makeId('ev'),
    createdAt: new Date().toISOString(),
  };

  if (env.DB) {
    await env.DB.prepare(
      `INSERT INTO bot_events (id, wallet_address, level, category, title, detail, chain, token_symbol, pnl_usd, latency_ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        full.id,
        full.walletAddress,
        full.level,
        full.category,
        full.title,
        full.detail,
        full.chain ?? null,
        full.tokenSymbol ?? null,
        full.pnlUsd ?? null,
        full.latencyMs ?? null,
        full.createdAt
      )
      .run();
  } else {
    memEvents.unshift(full);
    if (memEvents.length > 300) memEvents.length = 300;
    persistLocalStore();
  }
  return full;
}

export async function listBotEvents(env: Env, walletAddress: string, limit = 40): Promise<BotEvent[]> {
  if (env.DB) {
    const res = await env.DB.prepare(
      'SELECT * FROM bot_events WHERE wallet_address = ? ORDER BY created_at DESC LIMIT ?'
    )
      .bind(walletAddress, limit)
      .all<Record<string, unknown>>();
    return (res.results ?? []).map((r) => ({
      id: String(r.id),
      walletAddress: String(r.wallet_address),
      level: String(r.level) as BotEvent['level'],
      category: String(r.category) as BotEvent['category'],
      title: String(r.title),
      detail: String(r.detail),
      chain: r.chain ? (String(r.chain) as BotEvent['chain']) : undefined,
      tokenSymbol: r.token_symbol ? String(r.token_symbol) : undefined,
      pnlUsd: r.pnl_usd !== null && r.pnl_usd !== undefined ? Number(r.pnl_usd) : undefined,
      latencyMs: r.latency_ms !== null && r.latency_ms !== undefined ? Number(r.latency_ms) : undefined,
      createdAt: String(r.created_at),
    }));
  }
  return memEvents.filter((e) => e.walletAddress === walletAddress).slice(0, limit);
}

// ==================== SECURITY WHITELIST / BLACKLIST & THREAT LOG ====================

export function listSecurityItems(walletAddress: string): SecurityListItem[] {
  return [...(memSecurityLists.get(walletAddress) ?? [])].sort((a, b) => b.addedAt.localeCompare(a.addedAt));
}

export function upsertSecurityItem(
  walletAddress: string,
  item: Omit<SecurityListItem, 'addedAt'>
): SecurityListItem[] {
  const cur = memSecurityLists.get(walletAddress) ?? [];
  const norm = item.tokenAddress.trim().toLowerCase();
  const filtered = cur.filter(
    (x) => !(x.tokenAddress.trim().toLowerCase() === norm && x.chain === item.chain)
  );
  const next: SecurityListItem = {
    ...item,
    tokenAddress: item.tokenAddress.trim(),
    addedAt: new Date().toISOString(),
  };
  const updated = [next, ...filtered].slice(0, 200);
  memSecurityLists.set(walletAddress, updated);
  persistLocalStore();
  return updated;
}

export function removeSecurityItem(walletAddress: string, tokenAddress: string, chain?: string): SecurityListItem[] {
  const cur = memSecurityLists.get(walletAddress) ?? [];
  const norm = tokenAddress.trim().toLowerCase();
  const updated = cur.filter(
    (x) => !(x.tokenAddress.trim().toLowerCase() === norm && (!chain || x.chain === chain))
  );
  memSecurityLists.set(walletAddress, updated);
  persistLocalStore();
  return updated;
}

export function getTokenSecurityListStatus(
  walletAddress: string,
  chain: string,
  tokenAddress: string
): 'whitelist' | 'blacklist' | null {
  const cur = memSecurityLists.get(walletAddress) ?? [];
  const norm = tokenAddress.trim().toLowerCase();
  const hit = cur.find((x) => x.tokenAddress.trim().toLowerCase() === norm && x.chain === chain);
  return hit ? hit.listType : null;
}

export function listBlockedThreats(walletAddress: string, limit = 60): BlockedThreatLog[] {
  return (memBlockedThreats.get(walletAddress) ?? []).slice(0, limit);
}

export function recordBlockedThreat(
  walletAddress: string,
  threat: Omit<BlockedThreatLog, 'id' | 'walletAddress' | 'blockedAt'>
): BlockedThreatLog {
  const cur = memBlockedThreats.get(walletAddress) ?? [];
  const entry: BlockedThreatLog = {
    ...threat,
    id: makeId('thr'),
    walletAddress,
    blockedAt: new Date().toISOString(),
  };
  // Deduplicate rapid identical token threat logs within 2 minutes
  const recentDup = cur.find(
    (x) =>
      x.tokenAddress.toLowerCase() === entry.tokenAddress.toLowerCase() &&
      x.chain === entry.chain &&
      Date.now() - new Date(x.blockedAt).getTime() < 120_000
  );
  if (recentDup) return recentDup;
  memBlockedThreats.set(walletAddress, [entry, ...cur].slice(0, 120));
  persistLocalStore();
  return entry;
}

// ==================== TRADING JOURNAL ====================

export function listJournalEntries(walletAddress: string, limit = 100): TradingJournalEntry[] {
  return (memJournalEntries.get(walletAddress) ?? [])
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);
}

export function addJournalEntry(
  walletAddress: string,
  entry: Omit<TradingJournalEntry, 'id' | 'walletAddress' | 'createdAt' | 'updatedAt'>
): TradingJournalEntry {
  const nowIso = new Date().toISOString();
  const full: TradingJournalEntry = {
    ...entry,
    id: makeId('jrn'),
    walletAddress,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const cur = memJournalEntries.get(walletAddress) ?? [];
  memJournalEntries.set(walletAddress, [full, ...cur].slice(0, 250));
  persistLocalStore();
  return full;
}

export function updateJournalEntry(
  walletAddress: string,
  entryId: string,
  patch: Partial<Pick<TradingJournalEntry, 'title' | 'summary' | 'mood' | 'userNote' | 'tags' | 'disciplineScore'>>
): TradingJournalEntry | null {
  const cur = memJournalEntries.get(walletAddress) ?? [];
  const idx = cur.findIndex((e) => e.id === entryId);
  if (idx === -1) return null;
  const updated: TradingJournalEntry = {
    ...cur[idx]!,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  const next = [...cur];
  next[idx] = updated;
  memJournalEntries.set(walletAddress, next);
  persistLocalStore();
  return updated;
}

export function deleteJournalEntry(walletAddress: string, entryId: string): boolean {
  const cur = memJournalEntries.get(walletAddress) ?? [];
  const next = cur.filter((e) => e.id !== entryId);
  if (next.length === cur.length) return false;
  memJournalEntries.set(walletAddress, next);
  persistLocalStore();
  return true;
}

// ==================== AI MODELS (BYOAI) & CHAT SESSIONS ====================

export function maskSecretKey(raw?: string): string {
  const s = (raw || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '••••••';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

export function listUserAiConfigs(walletAddress: string, includeSecrets = false): UserAiModelConfig[] {
  const list = memAiConfigs.get(walletAddress) ?? [];
  if (includeSecrets) return list.map((x) => ({ ...x }));
  return list.map((x) => ({
    ...x,
    apiKey: undefined,
    apiKeyMasked: maskSecretKey(x.apiKey),
  }));
}

export function upsertUserAiConfig(
  walletAddress: string,
  cfg: Omit<UserAiModelConfig, 'id' | 'createdAt' | 'apiKeyMasked'> & { id?: string }
): UserAiModelConfig {
  const cur = memAiConfigs.get(walletAddress) ?? [];
  const existing = cfg.id ? cur.find((c) => c.id === cfg.id) : undefined;
  const full: UserAiModelConfig = {
    ...cfg,
    id: existing?.id || cfg.id || makeId('ai'),
    apiKey: cfg.apiKey?.trim() || existing?.apiKey || '',
    apiKeyMasked: maskSecretKey(cfg.apiKey?.trim() || existing?.apiKey || ''),
    createdAt: existing?.createdAt || new Date().toISOString(),
  };
  const next = [full, ...cur.filter((c) => c.id !== full.id)].slice(0, 12);
  memAiConfigs.set(walletAddress, next);
  persistLocalStore();
  return { ...full, apiKey: undefined };
}

export function deleteUserAiConfig(walletAddress: string, id: string): boolean {
  const cur = memAiConfigs.get(walletAddress) ?? [];
  const next = cur.filter((c) => c.id !== id);
  if (next.length === cur.length) return false;
  memAiConfigs.set(walletAddress, next);
  persistLocalStore();
  return true;
}

export function listAiSessions(walletAddress: string): AiChatSession[] {
  return (memAiSessions.get(walletAddress) ?? [])
    .slice()
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 30);
}

export function getAiSession(walletAddress: string, sessionId: string): AiChatSession | null {
  return (memAiSessions.get(walletAddress) ?? []).find((s) => s.id === sessionId) ?? null;
}

export function upsertAiSession(walletAddress: string, session: AiChatSession): AiChatSession {
  const cur = memAiSessions.get(walletAddress) ?? [];
  const next = [session, ...cur.filter((s) => s.id !== session.id)].slice(0, 30);
  memAiSessions.set(walletAddress, next);
  persistLocalStore();
  return session;
}

export function deleteAiSession(walletAddress: string, sessionId: string): boolean {
  const cur = memAiSessions.get(walletAddress) ?? [];
  const next = cur.filter((s) => s.id !== sessionId);
  if (next.length === cur.length) return false;
  memAiSessions.set(walletAddress, next);
  persistLocalStore();
  return true;
}

// ==================== FULL BACKUP & RESTORE ====================

export async function exportWalletBackup(env: Env, walletAddress: string) {
  const session = await getWalletSessionState(env, walletAddress);
  const [rules, positions, events] = await Promise.all([
    listCopyRules(env, walletAddress),
    listPositions(env, walletAddress),
    listBotEvents(env, walletAddress, 150),
  ]);
  return {
    schema: 'dollarino-wallet-backup-v2',
    exportedAt: new Date().toISOString(),
    walletAddress,
    session,
    guardrails: getWalletGuardrails(walletAddress),
    rules,
    positions,
    events,
    securityLists: listSecurityItems(walletAddress),
    blockedThreats: listBlockedThreats(walletAddress, 100),
    journalEntries: listJournalEntries(walletAddress, 200),
    aiModels: listUserAiConfigs(walletAddress, false), // Never export raw API secrets in plaintext backup
  };
}

export async function restoreWalletBackup(
  env: Env,
  walletAddress: string,
  payload: {
    guardrails?: Partial<WalletGuardrails>;
    rules?: CopyRule[];
    positions?: CopyPosition[];
    securityLists?: SecurityListItem[];
    journalEntries?: TradingJournalEntry[];
    session?: Partial<Pick<WalletSessionState, 'mainWalletBalanceUsd' | 'vaultBalanceUsd' | 'executionMode' | 'autoLoopEnabled'>>;
  }
): Promise<{
  restoredRules: number;
  restoredPositions: number;
  restoredJournal: number;
  restoredSecurityItems: number;
}> {
  await getOrCreateWalletSession(env, walletAddress);

  if (payload.guardrails) {
    setWalletGuardrails(walletAddress, payload.guardrails);
  }
  if (payload.session) {
    await updateWalletRow(env, walletAddress, {
      mainWalletBalanceUsd:
        typeof payload.session.mainWalletBalanceUsd === 'number'
          ? Math.max(0, round2(payload.session.mainWalletBalanceUsd))
          : undefined,
      vaultBalanceUsd:
        typeof payload.session.vaultBalanceUsd === 'number'
          ? Math.max(0, round2(payload.session.vaultBalanceUsd))
          : undefined,
      executionMode: payload.session.executionMode === 'live_vault' ? 'live_vault' : 'paper',
      autoLoopEnabled:
        typeof payload.session.autoLoopEnabled === 'boolean' ? payload.session.autoLoopEnabled : undefined,
    });
  }

  let restoredRules = 0;
  if (Array.isArray(payload.rules)) {
    for (const r of payload.rules.slice(0, 40)) {
      if (!r || !r.id || !r.traderId) continue;
      await upsertCopyRule(env, { ...r, walletAddress });
      restoredRules++;
    }
  }

  let restoredPositions = 0;
  if (Array.isArray(payload.positions)) {
    for (const p of payload.positions.slice(0, 120)) {
      if (!p || !p.id || !p.tokenAddress) continue;
      await upsertPosition(env, { ...p, walletAddress });
      restoredPositions++;
    }
  }

  let restoredSecurityItems = 0;
  if (Array.isArray(payload.securityLists)) {
    memSecurityLists.set(
      walletAddress,
      payload.securityLists
        .filter((x) => x && x.tokenAddress && (x.listType === 'whitelist' || x.listType === 'blacklist'))
        .slice(0, 200)
    );
    restoredSecurityItems = memSecurityLists.get(walletAddress)?.length ?? 0;
  }

  let restoredJournal = 0;
  if (Array.isArray(payload.journalEntries)) {
    memJournalEntries.set(
      walletAddress,
      payload.journalEntries
        .filter((x) => x && x.id && x.title)
        .map((x) => ({ ...x, walletAddress }))
        .slice(0, 250)
    );
    restoredJournal = memJournalEntries.get(walletAddress)?.length ?? 0;
  }

  persistLocalStore();
  return { restoredRules, restoredPositions, restoredJournal, restoredSecurityItems };
}

// ============================================================================
// SUSPICIOUS TRADERS WATCHLIST (AI SCAM/ANOMALY QUARANTINE) & GUARDIAN REPORTS
// ============================================================================
export function listSuspiciousTraders(walletAddress: string): SuspiciousTraderRecord[] {
  return [...(memSuspiciousTraders.get(walletAddress) || [])].sort((a, b) =>
    b.flaggedAt.localeCompare(a.flaggedAt)
  );
}

export function upsertSuspiciousTrader(
  walletAddress: string,
  record: Omit<SuspiciousTraderRecord, 'id' | 'walletAddress' | 'flaggedAt' | 'updatedAt'> & { id?: string }
): SuspiciousTraderRecord {
  const list = memSuspiciousTraders.get(walletAddress) || [];
  const now = new Date().toISOString();
  const idx = list.findIndex((r) => r.traderId === record.traderId);
  const full: SuspiciousTraderRecord = {
    ...record,
    id: record.id || (idx >= 0 ? list[idx].id : makeId('susp')),
    walletAddress,
    flaggedAt: idx >= 0 ? list[idx].flaggedAt : now,
    updatedAt: now,
  };
  const next = idx >= 0 ? list.map((r, i) => (i === idx ? full : r)) : [full, ...list];
  memSuspiciousTraders.set(walletAddress, next.slice(0, 100));
  persistLocalStore();
  return full;
}

export function updateSuspiciousTraderStatus(
  walletAddress: string,
  recordId: string,
  status: SuspiciousTraderRecord['status']
): SuspiciousTraderRecord | null {
  const list = memSuspiciousTraders.get(walletAddress) || [];
  const idx = list.findIndex((r) => r.id === recordId || r.traderId === recordId);
  if (idx < 0) return null;
  const updated: SuspiciousTraderRecord = {
    ...list[idx],
    status,
    updatedAt: new Date().toISOString(),
  };
  const next = list.map((r, i) => (i === idx ? updated : r));
  memSuspiciousTraders.set(walletAddress, next);
  persistLocalStore();
  return updated;
}

export function listAiGuardianReports(walletAddress: string, limit = 30): AiGuardianReport[] {
  return [...(memGuardianReports.get(walletAddress) || [])]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);
}

export function addAiGuardianReport(
  walletAddress: string,
  report: Omit<AiGuardianReport, 'id' | 'walletAddress' | 'createdAt'>
): AiGuardianReport {
  const list = memGuardianReports.get(walletAddress) || [];
  const full: AiGuardianReport = {
    ...report,
    id: makeId('grd'),
    walletAddress,
    createdAt: new Date().toISOString(),
  };
  memGuardianReports.set(walletAddress, [full, ...list].slice(0, 80));
  persistLocalStore();
  return full;
}

// ============================================================================
// COMPOUND PROFIT ENGINE (DOLLARINO MEME HUNTER) PERSISTENCE
// ============================================================================
export function getCompoundPlanState(walletAddress: string, defaultCapitalUsd?: number): CompoundPlanState {
  const existing = memCompoundPlans.get(walletAddress);
  if (!existing) {
    const initialCap =
      defaultCapitalUsd !== undefined
        ? Math.max(0, defaultCapitalUsd)
        : isRealOnChainWalletAddress(walletAddress)
          ? 0
          : 50;
    const fresh = createDefaultCompoundPlanState(walletAddress, initialCap);
    memCompoundPlans.set(walletAddress, fresh);
    persistLocalStore();
    return fresh;
  }
  const rolled = normalizeCompoundPlanState(rolloverDayIfNeeded(existing));
  if (rolled !== existing) {
    memCompoundPlans.set(walletAddress, rolled);
    persistLocalStore();
  }
  return rolled;
}

export function saveCompoundPlanState(walletAddress: string, next: CompoundPlanState): CompoundPlanState {
  const normalized: CompoundPlanState = normalizeCompoundPlanState({
    ...next,
    walletAddress,
    updatedAt: new Date().toISOString(),
  });
  memCompoundPlans.set(walletAddress, normalized);
  invalidateActiveTradingWalletsCache();
  persistLocalStore();
  return normalized;
}

// ============================================================================
// AUTHENTIC VERIFIABLE PROFIT CARD CERTIFICATES (TAMPER-PROOF REGISTRY)
// ============================================================================
export function saveProfitCardCertificate(cert: ProfitCardCertificate): ProfitCardCertificate {
  memProfitCards.set(cert.code.toUpperCase(), cert);
  persistLocalStore();
  return cert;
}

export function getProfitCardCertificate(code: string): ProfitCardCertificate | null {
  return memProfitCards.get(code.trim().toUpperCase()) || null;
}

export function listProfitCardCertificates(walletAddress: string, limit = 20): ProfitCardCertificate[] {
  return Array.from(memProfitCards.values())
    .filter((c) => c.walletAddress.toLowerCase() === walletAddress.toLowerCase())
    .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))
    .slice(0, limit);
}

// ============================================================================
// CONNECTED WALLET MULTI-ASSET TRADING PERMISSIONS (UNIVERSAL ALLOWANCE)
// ============================================================================
export function getWalletAssetApprovals(
  walletAddress: string
): Record<string, { approved: boolean; approvedAt: string; signature?: string }> {
  return { ...(memWalletAssetApprovals.get(walletAddress.toLowerCase()) || {}) };
}

export function setWalletAssetApprovals(
  walletAddress: string,
  keys: string[],
  approved: boolean,
  signature?: string
): Record<string, { approved: boolean; approvedAt: string; signature?: string }> {
  const k = walletAddress.toLowerCase();
  const cur = { ...(memWalletAssetApprovals.get(k) || {}) };
  const nowIso = new Date().toISOString();
  for (const key of keys) {
    cur[key] = { approved, approvedAt: nowIso, signature };
  }
  memWalletAssetApprovals.set(k, cur);
  persistLocalStore();
  return cur;
}

// ============================================================================
// CRYPTOGRAPHIC WALLET OWNERSHIP & LIVE ON-CHAIN SNAPSHOT REGISTRY
// ============================================================================
export function getWalletOwnershipMeta(walletAddress: string): WalletOwnershipMeta {
  const clean = walletAddress.trim();
  const key = clean.toLowerCase();
  const saved = memWalletOwnership.get(key);
  if (saved) return { ...saved };
  if (key === DEMO_WALLET_ADDRESS_LOWER || !isRealOnChainWalletAddress(clean)) {
    return { ownershipStatus: 'demo' };
  }
  return { ownershipStatus: 'watch_only' };
}

export function setWalletOwnershipVerified(
  walletAddress: string,
  meta: { verifiedAt: string; verifiedChainId?: string; signaturePreview?: string }
): WalletOwnershipMeta {
  const key = walletAddress.trim().toLowerCase();
  const prev = memWalletOwnership.get(key);
  const next: WalletOwnershipMeta = {
    ...prev,
    ownershipStatus: 'verified_owner',
    verifiedAt: meta.verifiedAt,
    verifiedChainId: meta.verifiedChainId || prev?.verifiedChainId,
    signaturePreview: meta.signaturePreview || prev?.signaturePreview,
  };
  memWalletOwnership.set(key, next);
  persistLocalStore();
  return next;
}

export function setWalletLiveOnChainSnapshot(
  walletAddress: string,
  totalUsd: number
): WalletOwnershipMeta {
  const clean = walletAddress.trim();
  const key = clean.toLowerCase();
  const prev = getWalletOwnershipMeta(clean);
  const next: WalletOwnershipMeta = {
    ...prev,
    liveOnChainUsd: round2(Math.max(0, totalUsd)),
    liveOnChainScannedAt: new Date().toISOString(),
  };
  memWalletOwnership.set(key, next);
  persistLocalStore();
  return next;
}

// ============================================================================
// INLINE COMPOUND STRATEGY (COPY-TRADE & DEX RADAR) + RADAR SETTINGS + AUTO-TRADE PERMISSION + LINKED CHAINS
// ============================================================================
export function getCompoundStrategyState(walletAddress: string): CompoundStrategyState {
  const key = walletAddress.trim().toLowerCase();
  const saved = memCompoundStrategies.get(key);
  if (!saved) {
    const fresh = createDefaultCompoundStrategy(50);
    memCompoundStrategies.set(key, fresh);
    return fresh;
  }
  return normalizeCompoundStrategy(saved);
}

export function saveCompoundStrategyState(
  walletAddress: string,
  patch: Partial<CompoundStrategyState>
): CompoundStrategyState {
  const key = walletAddress.trim().toLowerCase();
  const cur = getCompoundStrategyState(walletAddress);
  const curCopy = cur.copyTradeConfig!;
  const curRadar = cur.dexRadarConfig!;

  const copyPatch = patch.copyTradeConfig ?? (
    patch.allocatedCapitalUsd !== undefined ||
    patch.activeTradeStakeUsd !== undefined ||
    patch.reserveBackingUsd !== undefined ||
    patch.profitLockTriggerPct !== undefined ||
    patch.trailingRetracePct !== undefined ||
    patch.reinvestToTradePct !== undefined ||
    patch.reserveSharePct !== undefined
      ? {
          allocatedCapitalUsd: patch.allocatedCapitalUsd ?? curCopy.allocatedCapitalUsd,
          activeTradeStakeUsd: patch.activeTradeStakeUsd ?? curCopy.activeTradeStakeUsd,
          reserveBackingUsd: patch.reserveBackingUsd ?? curCopy.reserveBackingUsd,
          profitLockTriggerPct: patch.profitLockTriggerPct ?? curCopy.profitLockTriggerPct,
          trailingRetracePct: patch.trailingRetracePct ?? curCopy.trailingRetracePct,
          reinvestToTradePct: patch.reinvestToTradePct ?? curCopy.reinvestToTradePct,
          reserveSharePct: patch.reserveSharePct ?? curCopy.reserveSharePct,
        }
      : undefined
  );

  const nextCopy = copyPatch ? { ...curCopy, ...copyPatch } : curCopy;
  const nextRadar = patch.dexRadarConfig ? { ...curRadar, ...patch.dexRadarConfig } : curRadar;

  const next = normalizeCompoundStrategy({
    ...cur,
    ...patch,
    copyTradeConfig: nextCopy,
    dexRadarConfig: nextRadar,
    updatedAt: new Date().toISOString(),
  });
  memCompoundStrategies.set(key, next);
  persistLocalStore();
  return next;
}

export function getRadarBotSettings(walletAddress: string): RadarBotSettings {
  const key = walletAddress.trim().toLowerCase();
  const saved = memRadarSettings.get(key);
  if (!saved) {
    const fresh = createDefaultRadarSettings();
    memRadarSettings.set(key, fresh);
    return fresh;
  }
  return { ...createDefaultRadarSettings(), ...saved };
}

export function saveRadarBotSettings(
  walletAddress: string,
  patch: Partial<RadarBotSettings>
): RadarBotSettings {
  const key = walletAddress.trim().toLowerCase();
  const cur = getRadarBotSettings(walletAddress);
  const next: RadarBotSettings = {
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : cur.enabled,
    chains: Array.isArray(patch.chains) && patch.chains.length > 0 ? patch.chains : cur.chains,
    minLiquidityUsd:
      patch.minLiquidityUsd !== undefined ? Math.max(0, round2(Number(patch.minLiquidityUsd))) : cur.minLiquidityUsd,
    minSafetyScore:
      patch.minSafetyScore !== undefined ? Math.max(0, Math.min(100, Math.round(Number(patch.minSafetyScore)))) : cur.minSafetyScore,
    autoRefreshEnabled:
      patch.autoRefreshEnabled !== undefined ? Boolean(patch.autoRefreshEnabled) : cur.autoRefreshEnabled,
    quickScalpDefaultUsd:
      patch.quickScalpDefaultUsd !== undefined ? Math.max(1, round2(Number(patch.quickScalpDefaultUsd))) : cur.quickScalpDefaultUsd,
    hideHighRisk: patch.hideHighRisk !== undefined ? Boolean(patch.hideHighRisk) : cur.hideHighRisk,
  };
  memRadarSettings.set(key, next);
  persistLocalStore();
  return next;
}

export function getAutoTradePermission(walletAddress: string): AutoTradePermission {
  const key = walletAddress.trim().toLowerCase();
  const saved = memAutoTradePermissions.get(key);
  if (saved) return { ...saved };
  return {
    authorized: false,
    maxPerTradeUsd: 50,
    dailyLimitUsd: 250,
    chains: ['solana', 'ethereum', 'tron', 'bsc'],
  };
}

export function setAutoTradePermission(
  walletAddress: string,
  patch: Partial<AutoTradePermission>
): AutoTradePermission {
  const key = walletAddress.trim().toLowerCase();
  const cur = getAutoTradePermission(walletAddress);
  const next: AutoTradePermission = {
    ...cur,
    ...patch,
    authorized: patch.authorized !== undefined ? Boolean(patch.authorized) : cur.authorized,
    maxPerTradeUsd:
      patch.maxPerTradeUsd !== undefined ? Math.max(1, round2(Number(patch.maxPerTradeUsd))) : cur.maxPerTradeUsd,
    dailyLimitUsd:
      patch.dailyLimitUsd !== undefined ? Math.max(5, round2(Number(patch.dailyLimitUsd))) : cur.dailyLimitUsd,
    chains: patch.chains && patch.chains.length > 0 ? patch.chains : cur.chains,
  };
  memAutoTradePermissions.set(key, next);
  persistLocalStore();
  return next;
}

export function getLinkedChains(walletAddress: string): Partial<Record<CoreWalletChainId, string>> {
  const key = walletAddress.trim().toLowerCase();
  const saved = { ...(memLinkedChains.get(key) || {}) };
  const clean = walletAddress.trim();
  if (/^0x[a-fA-F0-9]{40}$/.test(clean)) {
    if (!saved.ethereum) saved.ethereum = clean;
    if (!saved.bsc) saved.bsc = clean;
  } else if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(clean)) {
    if (!saved.tron) saved.tron = clean;
  } else if (clean.length >= 32 && clean.length <= 44) {
    if (!saved.solana) saved.solana = clean;
  }
  return saved;
}

export function setLinkedChains(
  walletAddress: string,
  patch: Partial<Record<CoreWalletChainId, string>>
): Partial<Record<CoreWalletChainId, string>> {
  const key = walletAddress.trim().toLowerCase();
  const cur = getLinkedChains(walletAddress);
  const next: Partial<Record<CoreWalletChainId, string>> = { ...cur };
  for (const chain of ['solana', 'ethereum', 'tron', 'bsc'] as CoreWalletChainId[]) {
    if (patch[chain] !== undefined) {
      const val = (patch[chain] || '').trim();
      if (val) next[chain] = val;
      else delete next[chain];
    }
  }
  memLinkedChains.set(key, next);
  persistLocalStore();
  return next;
}

/**
 * Allows the user to set ANY custom balance on their Demo wallet (Main Wallet + optional Copy/Radar vaults).
 */
export async function setDemoWalletBalanceUsd(
  env: Env,
  walletAddress: string,
  params: {
    mainWalletBalanceUsd?: number;
    copyVaultBalanceUsd?: number;
    radarVaultBalanceUsd?: number;
  }
): Promise<WalletSessionState> {
  await getOrCreateWalletSession(env, walletAddress);
  const row = memWallets.get(walletAddress);
  if (row) {
    if (params.mainWalletBalanceUsd !== undefined) {
      row.main_wallet_balance_usd = round2(Math.max(0, Math.min(10_000_000, params.mainWalletBalanceUsd)));
    }
    const sub = ensureSubVaultBalances(row);
    if (params.copyVaultBalanceUsd !== undefined) {
      row.copy_vault_balance_usd = round2(Math.max(0, Math.min(10_000_000, params.copyVaultBalanceUsd)));
    }
    if (params.radarVaultBalanceUsd !== undefined) {
      row.radar_vault_balance_usd = round2(Math.max(0, Math.min(10_000_000, params.radarVaultBalanceUsd)));
    }
    row.vault_balance_usd = round2(
      (row.copy_vault_balance_usd ?? sub.copy) +
        (row.radar_vault_balance_usd ?? sub.radar) +
        (row.compound_vault_balance_usd ?? sub.compound)
    );
    persistLocalStore();
  }
  if (env.DB) {
    const sets: string[] = ['updated_at = ?'];
    const vals: unknown[] = [new Date().toISOString()];
    if (params.mainWalletBalanceUsd !== undefined) {
      sets.push('main_wallet_balance_usd = ?');
      vals.push(round2(Math.max(0, Math.min(10_000_000, params.mainWalletBalanceUsd))));
    }
    vals.push(walletAddress);
    await env.DB.prepare(`UPDATE wallet_sessions SET ${sets.join(', ')} WHERE wallet_address = ?`)
      .bind(...vals)
      .run();
  }
  return getWalletSessionState(env, walletAddress);
}

export type StatsResetScope =
  | 'all'
  | 'positions'
  | 'events'
  | 'compound'
  | 'journal'
  | 'profit_cards'
  | 'security_logs';

/**
 * Resets a wallet's historical statistics across one specific section or all sections.
 * Preserves wallet balances, connected keys, and AI configurations unless resetDemoWalletToFresh is called.
 */
export async function resetWalletStats(
  env: Env,
  walletAddress: string,
  scope: StatsResetScope = 'all'
): Promise<{
  scope: StatsResetScope;
  clearedPositions: number;
  clearedEvents: number;
  clearedJournal: number;
  clearedProfitCards: number;
  clearedSecurityLogs: number;
}> {
  const cleanAddr = walletAddress.trim();
  const lower = cleanAddr.toLowerCase();
  let clearedPositions = 0;
  let clearedEvents = 0;
  let clearedJournal = 0;
  let clearedProfitCards = 0;
  let clearedSecurityLogs = 0;

  if (scope === 'all' || scope === 'positions') {
    for (const [id, pos] of memPositions.entries()) {
      if (pos.walletAddress.toLowerCase() === lower) {
        memPositions.delete(id);
        clearedPositions++;
      }
    }
    if (env.DB) {
      await env.DB.prepare('DELETE FROM copy_positions WHERE LOWER(wallet_address) = ?').bind(lower).run();
    }
  }

  if (scope === 'all' || scope === 'events') {
    for (let i = memEvents.length - 1; i >= 0; i--) {
      if (memEvents[i]!.walletAddress.toLowerCase() === lower) {
        memEvents.splice(i, 1);
        clearedEvents++;
      }
    }
    if (env.DB) {
      await env.DB.prepare('DELETE FROM bot_events WHERE LOWER(wallet_address) = ?').bind(lower).run();
    }
  }

  if (scope === 'all' || scope === 'compound') {
    const existingPlan = memCompoundPlans.get(cleanAddr) ?? memCompoundPlans.get(lower);
    const cap = existingPlan?.config.allocatedCapitalUsd ?? (isRealOnChainWalletAddress(cleanAddr) ? 0 : 50);
    const freshPlan = createDefaultCompoundPlanState(cleanAddr, cap);
    if (existingPlan) {
      freshPlan.config = { ...existingPlan.config };
    }
    memCompoundPlans.set(cleanAddr, freshPlan);
    if (lower !== cleanAddr) memCompoundPlans.delete(lower);

    const existingStrat = memCompoundStrategies.get(lower) ?? memCompoundStrategies.get(cleanAddr);
    const freshStrat = createDefaultCompoundStrategy(50);
    if (existingStrat) {
      freshStrat.enabledOnCopyTrade = existingStrat.enabledOnCopyTrade;
      freshStrat.enabledOnDexRadar = existingStrat.enabledOnDexRadar;
      freshStrat.aiEnabled = existingStrat.aiEnabled;
      freshStrat.aiRiskProfile = existingStrat.aiRiskProfile;
      freshStrat.activeTradeStakeUsd = existingStrat.activeTradeStakeUsd;
      freshStrat.reserveBackingUsd = existingStrat.reserveBackingUsd;
      freshStrat.profitLockTriggerPct = existingStrat.profitLockTriggerPct;
      freshStrat.reinvestToTradePct = existingStrat.reinvestToTradePct;
      freshStrat.reserveSharePct = existingStrat.reserveSharePct;
    }
    memCompoundStrategies.set(lower, freshStrat);
    if (lower !== cleanAddr) memCompoundStrategies.delete(cleanAddr);
  }

  if (scope === 'all' || scope === 'journal') {
    for (const key of Array.from(memJournalEntries.keys())) {
      if (key.toLowerCase() === lower) {
        clearedJournal += memJournalEntries.get(key)?.length ?? 0;
        memJournalEntries.delete(key);
      }
    }
  }

  if (scope === 'all' || scope === 'profit_cards') {
    for (const [code, cert] of memProfitCards.entries()) {
      if (cert.walletAddress.toLowerCase() === lower) {
        memProfitCards.delete(code);
        clearedProfitCards++;
      }
    }
  }

  if (scope === 'all' || scope === 'security_logs') {
    for (const key of Array.from(memBlockedThreats.keys())) {
      if (key.toLowerCase() === lower) {
        clearedSecurityLogs += memBlockedThreats.get(key)?.length ?? 0;
        memBlockedThreats.delete(key);
      }
    }
    for (const key of Array.from(memGuardianReports.keys())) {
      if (key.toLowerCase() === lower) {
        clearedSecurityLogs += memGuardianReports.get(key)?.length ?? 0;
        memGuardianReports.delete(key);
      }
    }
    for (const key of Array.from(memSuspiciousTraders.keys())) {
      if (key.toLowerCase() === lower) {
        memSuspiciousTraders.delete(key);
      }
    }
  }

  persistLocalStore();
  return {
    scope,
    clearedPositions,
    clearedEvents,
    clearedJournal,
    clearedProfitCards,
    clearedSecurityLogs,
  };
}

/**
 * Resets a Demo / Sandbox wallet back to brand-new day-1 factory defaults:
 * - Default balances ($1,000 Main Demo Wallet + $200 Vaults: $100 Copy / $50 Radar / $50 Compound)
 * - Wipes all rules, positions, logs, journal, profit cards, security alerts, and resets strategies.
 */
export async function resetDemoWalletToFresh(
  env: Env,
  walletAddress: string,
  initialMainUsd = 1000
): Promise<WalletSessionState> {
  const cleanAddr = walletAddress.trim();
  const lower = cleanAddr.toLowerCase();
  const isReal = isRealOnChainWalletAddress(cleanAddr);
  const cleanMain = round2(Math.max(0, Math.min(10_000_000, initialMainUsd)));
  const nowIso = new Date().toISOString();

  // Clear all rules for this wallet
  for (const [id, rule] of memRules.entries()) {
    if (rule.walletAddress.toLowerCase() === lower) {
      memRules.delete(id);
    }
  }

  // Clear all stats & history
  await resetWalletStats(env, cleanAddr, 'all');

  // Reset configs back to factory defaults
  memGuardrails.set(cleanAddr, { ...DEFAULT_WALLET_GUARDRAILS });
  memCompoundPlans.set(cleanAddr, createDefaultCompoundPlanState(cleanAddr, isReal ? 0 : 50));
  memCompoundStrategies.set(lower, createDefaultCompoundStrategy(isReal ? 0 : 50));
  memRadarSettings.set(lower, createDefaultRadarSettings());
  if (lower !== cleanAddr) {
    memCompoundStrategies.delete(cleanAddr);
    memRadarSettings.delete(cleanAddr);
  }
  memSecurityLists.delete(cleanAddr);
  memSecurityLists.delete(lower);

  const row = memWallets.get(cleanAddr);
  if (row) {
    if (!isReal) {
      row.main_wallet_balance_usd = cleanMain;
      row.copy_vault_balance_usd = 100;
      row.radar_vault_balance_usd = 50;
      row.compound_vault_balance_usd = 50;
      row.vault_balance_usd = 200;
      row.execution_mode = 'paper';
    }
    row.kill_switch_engaged = 0;
    row.auto_loop_enabled = 0;
    row.session_key_active = 1;
    row.last_heartbeat_at = nowIso;
  } else {
    await getOrCreateWalletSession(env, cleanAddr, {
      mainWalletBalanceUsd: isReal ? undefined : cleanMain,
    });
  }

  if (env.DB) {
    await env.DB.prepare('DELETE FROM copy_rules WHERE LOWER(wallet_address) = ?').bind(lower).run();
    if (!isReal) {
      await env.DB.prepare(
        `UPDATE wallet_sessions
         SET main_wallet_balance_usd = ?, vault_balance_usd = 200, execution_mode = 'paper', kill_switch_engaged = 0, auto_loop_enabled = 0, updated_at = ?
         WHERE LOWER(wallet_address) = ?`
      )
        .bind(cleanMain, nowIso, lower)
        .run();
    }
  }

  persistLocalStore();
  return getWalletSessionState(env, cleanAddr);
}

// ============================================================================
// MULTI-AI PARALLEL COUNCIL AGENTS & ANTI-SCAM AUTO RULES (v3.0.0)
// ============================================================================

export function listAiAgents(walletAddress: string, includeSecrets = false): AiAgentConfig[] {
  const key = walletAddress.trim().toLowerCase();
  const list = memAiAgents.get(key) ?? memAiAgents.get(walletAddress) ?? [];
  if (includeSecrets) return list.map((x) => ({ ...x, hasApiKey: Boolean((x.apiKey || '').trim()) }));
  return list.map((x) => ({
    ...x,
    apiKey: undefined,
    hasApiKey: Boolean((x.apiKey || '').trim()),
    apiKeyMasked: maskSecretKey(x.apiKey),
  }));
}

export function upsertAiAgent(
  walletAddress: string,
  agent: Omit<AiAgentConfig, 'id' | 'createdAt' | 'updatedAt' | 'apiKeyMasked' | 'hasApiKey'> & { id?: string }
): AiAgentConfig {
  const key = walletAddress.trim().toLowerCase();
  const cur = memAiAgents.get(key) ?? memAiAgents.get(walletAddress) ?? [];
  const existing = agent.id ? cur.find((a) => a.id === agent.id) : undefined;
  const nowIso = new Date().toISOString();
  const cleanKey = agent.apiKey?.trim() || existing?.apiKey || '';
  const full: AiAgentConfig = {
    ...existing,
    ...agent,
    id: existing?.id || agent.id || makeId('agent'),
    name: (agent.name || existing?.name || 'AI Agent').trim().slice(0, 64),
    provider: agent.provider,
    model: (agent.model || existing?.model || 'gpt-4o-mini').trim(),
    baseUrl: agent.baseUrl?.trim() || existing?.baseUrl || undefined,
    apiKey: cleanKey,
    apiKeyMasked: maskSecretKey(cleanKey),
    hasApiKey: Boolean(cleanKey),
    role: agent.role || existing?.role || 'custom',
    roleTitleFa: (agent.roleTitleFa || existing?.roleTitleFa || 'تحلیلگر هوشمند').trim(),
    roleTitleEn: (agent.roleTitleEn || existing?.roleTitleEn || 'AI Strategist').trim(),
    strategyPrompt: (agent.strategyPrompt ?? existing?.strategyPrompt ?? '').trim().slice(0, 4000),
    scopes:
      Array.isArray(agent.scopes) && agent.scopes.length > 0
        ? agent.scopes
        : existing?.scopes || ['copy_trade', 'dex_radar', 'compound', 'anti_scam', 'portfolio', 'chat'],
    weight: Math.max(1, Math.min(100, Math.round(Number(agent.weight ?? existing?.weight ?? 50)))),
    temperature: Math.max(0, Math.min(1.5, Number(agent.temperature ?? existing?.temperature ?? 0.35))),
    enabled: agent.enabled !== undefined ? Boolean(agent.enabled) : existing?.enabled ?? true,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
  };
  const next = [full, ...cur.filter((a) => a.id !== full.id)].slice(0, 16);
  memAiAgents.set(key, next);
  persistLocalStore();
  return { ...full, apiKey: undefined };
}

export function patchAiAgent(
  walletAddress: string,
  agentId: string,
  patch: Partial<AiAgentConfig>
): AiAgentConfig | null {
  const key = walletAddress.trim().toLowerCase();
  const cur = memAiAgents.get(key) ?? memAiAgents.get(walletAddress) ?? [];
  const existing = cur.find((a) => a.id === agentId);
  if (!existing) return null;
  const cleanKey = patch.apiKey !== undefined && patch.apiKey.trim() ? patch.apiKey.trim() : existing.apiKey || '';
  const updated: AiAgentConfig = {
    ...existing,
    ...patch,
    id: existing.id,
    apiKey: cleanKey,
    apiKeyMasked: maskSecretKey(cleanKey),
    hasApiKey: Boolean(cleanKey),
    weight:
      patch.weight !== undefined
        ? Math.max(1, Math.min(100, Math.round(Number(patch.weight))))
        : existing.weight,
    updatedAt: new Date().toISOString(),
  };
  const next = cur.map((a) => (a.id === agentId ? updated : a));
  memAiAgents.set(key, next);
  persistLocalStore();
  return { ...updated, apiKey: undefined };
}

export function deleteAiAgent(walletAddress: string, agentId: string): boolean {
  const key = walletAddress.trim().toLowerCase();
  const cur = memAiAgents.get(key) ?? memAiAgents.get(walletAddress) ?? [];
  const next = cur.filter((a) => a.id !== agentId);
  if (next.length === cur.length) return false;
  memAiAgents.set(key, next);
  persistLocalStore();
  return true;
}

export function getAntiScamAutoRules(walletAddress: string): AntiScamAutoRules {
  const key = walletAddress.trim().toLowerCase();
  const saved = memAntiScamRules.get(key) ?? memAntiScamRules.get(walletAddress);
  return saved ? { ...DEFAULT_ANTI_SCAM_RULES, ...saved } : { ...DEFAULT_ANTI_SCAM_RULES };
}

export function saveAntiScamAutoRules(
  walletAddress: string,
  patch: Partial<AntiScamAutoRules>
): AntiScamAutoRules {
  const key = walletAddress.trim().toLowerCase();
  const cur = getAntiScamAutoRules(walletAddress);
  const next: AntiScamAutoRules = {
    autoBlockHoneypot: patch.autoBlockHoneypot !== undefined ? Boolean(patch.autoBlockHoneypot) : cur.autoBlockHoneypot,
    maxBuyTaxPct:
      patch.maxBuyTaxPct !== undefined ? Math.max(0, Math.min(50, round2(Number(patch.maxBuyTaxPct)))) : cur.maxBuyTaxPct,
    maxSellTaxPct:
      patch.maxSellTaxPct !== undefined ? Math.max(0, Math.min(50, round2(Number(patch.maxSellTaxPct)))) : cur.maxSellTaxPct,
    minLpLockedPct:
      patch.minLpLockedPct !== undefined ? Math.max(0, Math.min(100, Math.round(Number(patch.minLpLockedPct)))) : cur.minLpLockedPct,
    maxTop10HolderPct:
      patch.maxTop10HolderPct !== undefined ? Math.max(10, Math.min(100, Math.round(Number(patch.maxTop10HolderPct)))) : cur.maxTop10HolderPct,
    autoQuarantineSuspiciousTraders:
      patch.autoQuarantineSuspiciousTraders !== undefined
        ? Boolean(patch.autoQuarantineSuspiciousTraders)
        : cur.autoQuarantineSuspiciousTraders,
    autoHideSpamDust: patch.autoHideSpamDust !== undefined ? Boolean(patch.autoHideSpamDust) : cur.autoHideSpamDust,
    minSafeTokenScore:
      patch.minSafeTokenScore !== undefined ? Math.max(10, Math.min(95, Math.round(Number(patch.minSafeTokenScore)))) : cur.minSafeTokenScore,
  };
  memAntiScamRules.set(key, next);
  persistLocalStore();
  return next;
}





