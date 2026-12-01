export type ChainId = 'solana' | 'ethereum' | 'tron' | 'bsc' | 'base' | 'arbitrum';
export type CoreWalletChainId = 'solana' | 'ethereum' | 'tron' | 'bsc';
export type VaultId = 'copy' | 'radar' | 'compound';

export interface SubVaultSummary {
  id: VaultId;
  freeBalanceUsd: number;
  inPositionsUsd: number;
  unrealizedPnlUsd: number;
  realizedPnlUsd: number;
  totalEquityUsd: number;
  openPositionsCount: number;
  closedTradesCount: number;
  winRatePct: number;
}

export type TpSlUnit = 'percent' | 'usd';
export type PerTradeMode = 'fixed_usd' | 'percent_of_budget';
export type ExitMode = 'hybrid' | 'custom_tpsl' | 'mirror_sell';
export type SpeedTier = 'fast' | 'turbo' | 'anti_mev';
export type ExecutionMode = 'paper' | 'live_vault';

export interface TpLevelConfig {
  target: number; // % gain (e.g. 25) or $ profit (e.g. 2.5)
  sellPct: number; // % of initial position to sell at this TP (e.g. 40)
}

export interface TraderHolding {
  symbol: string;
  name: string;
  tokenAddress: string;
  chain: ChainId;
  amountTokens: number;
  valueUsd: number;
  avgEntryUsd: number;
  currentPriceUsd: number;
  unrealizedPnlUsd: number;
  unrealizedPnlPct: number;
  sharePct: number;
  logoColor: string;
}

export interface TraderHistoricalTrade {
  id: string;
  timestamp: number; // ms epoch
  daysAgo: number;
  chain: ChainId;
  tokenSymbol: string;
  tokenName: string;
  tokenAddress: string;
  entryPriceUsd: number;
  exitPriceUsd: number;
  peakPriceUsd: number; // highest price reached while trader held
  troughPriceUsd: number; // lowest price reached while trader held
  sizeUsd: number;
  pnlUsd: number;
  pnlPct: number;
  holdMinutes: number;
  txHash: string;
  peakBeforeTrough: boolean; // path ordering for realistic intratrade SL/TP replay
}

export interface CopyabilityAudit {
  score: number; // 0..100
  isCopyable: boolean;
  mevBotRisk: 'low' | 'medium' | 'high';
  insiderRisk: 'low' | 'medium' | 'high';
  delayResiliencePct: number; // how much profit remains with 1-2s copy delay
  flags: string[];
}

export interface SmartTrader {
  id: string;
  name: string;
  handle: string;
  address: string;
  chain: ChainId;
  avatarGradient: [string, string];
  verified: boolean;
  tags: string[]; // e.g. ['اسکلپر سریع', 'سود مستمر', 'میم‌کوین']
  // Key Metrics
  pnl24hUsd: number;
  pnl24hPct: number;
  pnl7dUsd: number;
  pnl7dPct: number;
  pnl30dUsd: number;
  pnl30dPct: number;
  realizedPnl30dUsd: number;
  unrealizedPnlUsd: number;
  totalPortfolioUsd: number;
  winRatePct: number;
  trades24h: number;
  trades30d: number;
  wins30d: number;
  losses30d: number;
  avgHoldMinutes: number;
  profitFactor: number;
  maxDrawdownPct: number;
  consistencyScore: number; // 0..100
  bestTradePct: number;
  worstTradePct: number;
  followersCount: number;
  activeTokens: string[];
  copyability: CopyabilityAudit;
  equityCurve7d: number[]; // normalized cumulative % series
  equityCurve30d: number[];
  holdings: TraderHolding[];
  recentTrades: TraderHistoricalTrade[];
  dataSource?: string;
  lastUpdatedAt?: string;
}

export interface SimulationConfig {
  timeframeDays: 1 | 7 | 30;
  allocatedBudgetUsd: number; // e.g. $10 out of $1000
  perTradeMode: PerTradeMode;
  perTradeValue: number; // $ or % of budget
  tpslUnit: TpSlUnit; // 'percent' | 'usd'
  slValue: number; // positive magnitude: e.g. 15 (%) or 1.5 ($)
  trailingSlEnabled: boolean;
  autoBreakevenAfterTp1: boolean;
  tp1: TpLevelConfig;
  tp2: TpLevelConfig;
  tp3: TpLevelConfig;
  exitMode: ExitMode;
  copyDelaySeconds: number; // e.g. 0.5, 1, 2, 5
  slippagePct: number; // e.g. 1.0
  maxEntryDeviationPct: number; // skip trade if price already pumped > X%
}

export interface SimulatedTradeResult {
  tradeId: string;
  timestamp: number;
  tokenSymbol: string;
  sizeUsd: number;
  mirrorPnlUsd: number;
  mirrorPnlPct: number;
  customPnlUsd: number;
  customPnlPct: number;
  outcome: 'TP3' | 'TP2' | 'TP1' | 'SL' | 'BREAKEVEN' | 'TRAILING_SL' | 'MIRROR' | 'SKIPPED';
  tpHits: number; // 0..3
  holdMinutes: number;
}

export interface SimulationStrategySummary {
  initialBudgetUsd: number;
  finalBalanceUsd: number;
  netPnlUsd: number;
  roiPct: number;
  tradesExecuted: number;
  tradesSkipped: number;
  wins: number;
  losses: number;
  winRatePct: number;
  maxDrawdownPct: number;
  profitFactor: number;
  avgTradePnlUsd: number;
  tp1Hits: number;
  tp2Hits: number;
  tp3Hits: number;
  slHits: number;
  breakevenHits: number;
  trailingSlHits: number;
  bestTradeUsd?: number;
  worstTradeUsd?: number;
  avgHoldMinutes?: number;
  estimatedFeesUsd?: number;
  sharpeLikeScore?: number;
  projectedMonthlyRoiPct?: number;
  equityCurve: Array<{ label: string; balanceUsd: number; pnlPct: number }>;
}

export interface SimulationComparisonResult {
  traderId: string;
  traderName: string;
  timeframeDays: 1 | 7 | 30;
  config: SimulationConfig;
  mirror: SimulationStrategySummary;
  custom: SimulationStrategySummary;
  advantageUsd: number;
  advantagePct: number;
  trades: SimulatedTradeResult[];
}

export interface CopyRule {
  id: string;
  walletAddress: string;
  traderId: string;
  traderName: string;
  traderAddress: string;
  chain: ChainId;
  status: 'active' | 'paused' | 'stopped';
  mode: ExecutionMode;
  allocatedBudgetUsd: number;
  spentBudgetUsd: number;
  perTradeMode: PerTradeMode;
  perTradeValue: number;
  maxOpenPositions: number;
  tpslUnit: TpSlUnit;
  slValue: number;
  trailingSlEnabled: boolean;
  autoBreakevenAfterTp1: boolean;
  tp1Target: number;
  tp1SellPct: number;
  tp2Target: number;
  tp2SellPct: number;
  tp3Target: number;
  tp3SellPct: number;
  exitMode: ExitMode;
  maxSlippagePct: number;
  maxEntryDeviationPct: number;
  speedTier: SpeedTier;
  antiRugMinScore: number;
  minLiquidityUsd: number;
  totalTrades: number;
  realizedPnlUsd: number;
  /** Strict follow-from-now timestamp: only mirror trades opened by this trader AFTER this timestamp */
  followedAt?: string;
  /** When multiple followed traders buy the same token, merge & let AI safely scale-in instead of duplicate buys */
  aiConsensusScaleInEnabled?: boolean;
  /** Cap total multi-wallet scale-in multiplier (e.g. 1.8x base stake even if 10 wallets buy the same meme coin) */
  maxConsensusMultiplier?: number;
  /** Apply inline Compound Strategy ($50/$10/$40 + 3% Profit Lock + 30%/70% split) to this rule */
  useCompoundStrategy?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CopyPosition {
  id: string;
  walletAddress: string;
  ruleId?: string;
  traderId?: string;
  traderName?: string;
  source: 'copy_bot' | 'quick_scalp' | 'compound_hunter';
  mode: ExecutionMode;
  exitMode?: ExitMode;
  chain: ChainId;
  tokenAddress: string;
  tokenSymbol: string;
  tokenName: string;
  tokenImage?: string;
  pairAddress?: string;
  entryPriceUsd: number;
  currentPriceUsd: number;
  highestPriceUsd: number;
  initialAmountUsd: number;
  remainingAmountUsd: number;
  remainingPct: number;
  realizedPnlUsd: number;
  unrealizedPnlUsd: number;
  tpslUnit: TpSlUnit;
  slPriceUsd: number;
  slValue: number;
  trailingSlEnabled: boolean;
  autoBreakevenAfterTp1: boolean;
  breakevenActive: boolean;
  /** Inline Compound Strategy Profit-Lock & Trend-Trailing fields */
  compoundManaged?: boolean;
  profitLockTriggerPct?: number;
  profitLockArmed?: boolean;
  profitLockFloorPriceUsd?: number;
  trailingRetracePct?: number;
  tp1PriceUsd: number;
  tp1Target: number;
  tp1SellPct: number;
  tp1Hit: boolean;
  tp2PriceUsd: number;
  tp2Target: number;
  tp2SellPct: number;
  tp2Hit: boolean;
  tp3PriceUsd: number;
  tp3Target: number;
  tp3SellPct: number;
  tp3Hit: boolean;
  safetyScore: number;
  contributors?: PositionContributor[];
  confluenceCount?: number;
  /** 0..99 AI-calculated multi-wallet consensus confidence score */
  consensusConfidencePct?: number;
  /** Number of controlled AI scale-in top-ups executed on this position */
  aiScaleInCount?: number;
  estimatedFeesUsd?: number;
  poolLiquidityUsd?: number;
  entrySlippagePct?: number;
  entryFeeUsd?: number;
  lastMergedAt?: string;
  status: 'open' | 'closed';
  closeReason?: string;
  openedAt: string;
  closedAt?: string;
  updatedAt: string;
}

export type DuplicateTokenPolicy = 'merge_capped' | 'no_duplicate' | 'separate';

export interface PositionContributor {
  ruleId: string;
  traderId: string;
  traderName: string;
  addedUsd: number;
  entryPriceUsd: number;
  addedAt: string;
  signalOnly?: boolean;
}

export interface WalletGuardrails {
  dailyLossLimitUsd: number;
  antiMevProtection: boolean;
  defaultSlippagePct: number;
  duplicateTokenPolicy: DuplicateTokenPolicy;
  maxPerTokenExposurePct: number;
  maxPerTokenExposureUsd: number;
  maxTotalOpenPositions: number;
  minFreeVaultReservePct: number;
  postSlCooldownMinutes: number;
  maxEntryChasePct1h: number;
  autoJournalOnClose: boolean;
  sleepSafeMode?: boolean;
  profitSkimPct?: number;
  aiAutoGuardianEnabled?: boolean;
  /** Default copy-trade exit mode: mirror trader buy/sell vs TP/SL+Trailing vs Hybrid */
  defaultExitMode?: ExitMode;
  /** Deduplicate multi-wallet buys and let AI perform controlled fractional scale-in */
  aiConsensusScaleInEnabled?: boolean;
  /** Max multiplier over base stake when multiple followed wallets buy the same coin */
  maxConsensusMultiplier?: number;
  /** When enabled, ALL AI features across the app strictly use the user's configured external AI (e.g. Arena AI) with NO fallback to Built-in AI */
  useExclusiveExternalAi?: boolean;
  exclusiveExternalAiModelId?: string;
  /** User must explicitly read & accept risk/terms before starting the autonomous bot */
  botTermsAccepted?: boolean;
  botTermsAcceptedAt?: string;
  /** Explicitly chosen active trading engines that the autonomous bot runs with */
  activeTradingEngines?: {
    copyTrade: boolean;
    dexRadar: boolean;
    compound: boolean;
  };
}

export type AiCompoundRiskProfile = 'conservative' | 'balanced' | 'aggressive';

/**
 * Per-engine Compound parameters (Copy-Trade and DEX Radar each have independent configs
 * calibrated for extreme meme-coin volatility).
 */
export interface CompoundEngineConfig {
  allocatedCapitalUsd: number;
  activeTradeStakeUsd: number;
  reserveBackingUsd: number;
  profitLockTriggerPct: number;
  trailingRetracePct: number;
  reinvestToTradePct: number;
  reserveSharePct: number;
}

/**
 * Inline Compound Strategy attached directly to Copy-Trade & DEX Radar (NOT a standalone page/card!)
 */
export interface CompoundStrategyState {
  enabledOnCopyTrade: boolean;
  enabledOnDexRadar: boolean;
  /** Independent configuration for Copy-Trade engine (meme-coin smart money swings) */
  copyTradeConfig?: CompoundEngineConfig;
  /** Independent configuration for DEX Radar engine (high-volatility meme-coin scalps) */
  dexRadarConfig?: CompoundEngineConfig;
  allocatedCapitalUsd: number;
  activeTradeStakeUsd: number;
  reserveBackingUsd: number;
  profitLockTriggerPct: number;
  trailingRetracePct: number;
  reinvestToTradePct: number;
  reserveSharePct: number;
  /** AI Compound Optimizer settings */
  aiEnabled: boolean;
  aiRiskProfile: AiCompoundRiskProfile;
  aiDynamicProfitLock: boolean;
  aiDynamicSplit: boolean;
  aiReserveShieldEnabled: boolean;
  /** Enable balance-aware capital sizing recommendations driven by real AI */
  aiBalanceAwareSizing?: boolean;
  /** Live accounting metrics */
  totalCompoundedProfitUsd: number;
  totalAddedToTradeStakeUsd: number;
  totalAddedToReserveUsd: number;
  profitLockHitsCount: number;
  lastAiOptimizationAt?: string;
  lastAiRecommendationFa?: string;
  lastAiRecommendationEn?: string;
  lastAiExecutionSource?: AiExecutionSource;
  lastAiCouncilDecision?: AiCouncilDecision;
  updatedAt: string;
}

export interface RadarBotSettings {
  enabled: boolean;
  chains: ChainId[];
  minLiquidityUsd: number;
  minSafetyScore: number;
  autoRefreshEnabled: boolean;
  quickScalpDefaultUsd: number;
  hideHighRisk: boolean;
}

export interface AutoTradePermission {
  authorized: boolean;
  authorizedAt?: string;
  maxPerTradeUsd: number;
  dailyLimitUsd: number;
  signaturePreview?: string;
  walletProvider?: string;
  chains: CoreWalletChainId[];
}

export type WalletOwnershipStatus = 'demo' | 'watch_only' | 'verified_owner';

export interface OnChainTxPayload {
  to: string;
  data: string;
  value: string; // hex wei e.g. '0x0'
  gas?: string; // hex gas limit
  chainIdHex: string;
}

export interface LiveOnChainSwapBuild {
  ok: boolean;
  chain: ChainId;
  chainIdHex?: string;
  walletAddress: string;
  routerName: string;
  routerAddress?: string;
  tokenIn: { address: string; symbol: string; decimals: number; amountRaw: string; amountFormatted: number };
  tokenOut: { address: string; symbol: string; amountRaw: string; amountUsd: number };
  amountInUsd: number;
  priceImpactPct: number;
  estimatedGasUsd: number;
  slippageBps: number;
  needsApproval: boolean;
  currentAllowanceRaw?: string;
  approveTx?: OnChainTxPayload;
  swapTx?: OnChainTxPayload;
  solanaSwapTransactionBase64?: string;
  walletBalanceCheck: {
    nativeSymbol: string;
    nativeBalance: number;
    hasEnoughGas: boolean;
    tokenInBalance: number;
    hasEnoughTokenIn: boolean;
  };
  explorerBaseUrl: string;
  warningFa?: string;
  warningEn?: string;
  builtAt: string;
}

export interface WalletSessionState {
  walletAddress: string;
  chainType: string;
  provider: 'trust_wallet' | 'evm_injected' | 'solana_injected' | 'tron_injected' | 'watch_demo';
  /** Cryptographic wallet ownership verification level */
  ownershipStatus?: WalletOwnershipStatus;
  verifiedAt?: string;
  verifiedChainId?: string;
  liveOnChainUsd?: number;
  liveOnChainScannedAt?: string;
  /** Multi-chain linked addresses (Solana, Ethereum, Tron, BNB Smart Chain) */
  linkedChains?: Partial<Record<CoreWalletChainId, string>>;
  /** Cryptographic Auto-Trade Permission record */
  autoTradePermission?: AutoTradePermission;
  /** Inline Compound Strategy attached to Copy-Trade & DEX Radar */
  compoundStrategy?: CompoundStrategyState;
  /** Telegram-Settings controlled DEX Radar preferences */
  radarSettings?: RadarBotSettings;
  mainWalletBalanceUsd: number;
  /** Aggregate free balance across all 3 isolated sub-vaults (copy + radar + compound) */
  vaultBalanceUsd: number;
  /** Isolated free balance exclusively for Copy-Trading bots */
  copyVaultBalanceUsd: number;
  /** Isolated free balance exclusively for Live DexScreener Radar & Chart Scalps */
  radarVaultBalanceUsd: number;
  /** Isolated free balance exclusively for Compound Plan Vault */
  compoundVaultBalanceUsd: number;
  /** Full isolated accounting summary for each of the 3 vaults */
  vaults: {
    copy: SubVaultSummary;
    radar: SubVaultSummary;
    compound: SubVaultSummary;
  };
  vaultContractAddress: string;
  sessionKeyId: string;
  sessionKeyActive: boolean;
  executionMode: ExecutionMode;
  killSwitchEngaged: boolean;
  autoLoopEnabled: boolean;
  lastHeartbeatAt: string;
  allocatedTotalUsd: number;
  inPositionsUsd: number;
  todayPnlUsd: number;
  totalRealizedPnlUsd: number;
  activeBotsCount: number;
  openPositionsCount: number;
  dailyLossLimitUsd: number;
  antiMevProtection: boolean;
  defaultSlippagePct: number;
  duplicateTokenPolicy: DuplicateTokenPolicy;
  maxPerTokenExposurePct: number;
  maxPerTokenExposureUsd: number;
  maxTotalOpenPositions: number;
  minFreeVaultReservePct: number;
  postSlCooldownMinutes: number;
  maxEntryChasePct1h: number;
  autoJournalOnClose: boolean;
  sleepSafeMode?: boolean;
  profitSkimPct?: number;
  aiAutoGuardianEnabled?: boolean;
  defaultExitMode?: ExitMode;
  aiConsensusScaleInEnabled?: boolean;
  maxConsensusMultiplier?: number;
  useExclusiveExternalAi?: boolean;
  exclusiveExternalAiModelId?: string;
  botTermsAccepted?: boolean;
  botTermsAcceptedAt?: string;
  activeTradingEngines?: {
    copyTrade: boolean;
    dexRadar: boolean;
    compound: boolean;
  };
}

export interface BotEvent {
  id: string;
  walletAddress: string;
  level: 'info' | 'success' | 'warn' | 'danger';
  category: 'engine' | 'buy' | 'tp' | 'sl' | 'shield' | 'vault' | 'kill_switch' | 'ai' | 'journal';
  title: string;
  detail: string;
  chain?: ChainId;
  tokenSymbol?: string;
  pnlUsd?: number;
  latencyMs?: number;
  createdAt: string;
}

export interface SecurityListItem {
  tokenAddress: string;
  chain: ChainId;
  symbol?: string;
  listType: 'whitelist' | 'blacklist';
  note?: string;
  addedAt: string;
}

export interface BlockedThreatLog {
  id: string;
  walletAddress: string;
  chain: ChainId;
  tokenAddress: string;
  tokenSymbol: string;
  safetyScore: number;
  verdict: 'danger' | 'caution';
  reasons: string[];
  source: 'bot_auto' | 'manual_scan' | 'blacklist';
  blockedAt: string;
}

export type JournalMood = 'calm' | 'focused' | 'confident' | 'fomo' | 'greedy' | 'fearful' | 'revenge';

export interface TradingJournalEntry {
  id: string;
  walletAddress: string;
  createdAt: string;
  updatedAt: string;
  type: 'auto_trade' | 'daily_review' | 'manual_note' | 'ai_coaching';
  title: string;
  summary: string;
  mood: JournalMood;
  disciplineScore: number;
  positionId?: string;
  tokenSymbol?: string;
  chain?: ChainId;
  traderName?: string;
  pnlUsd?: number;
  roiPct?: number;
  mistakes: string[];
  strengths: string[];
  actionPlan: string[];
  tags: string[];
  userNote?: string;
  aiGenerated: boolean;
}

export type AiProviderId =
  | 'builtin'
  | 'arena_ai'
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'deepseek'
  | 'openrouter'
  | 'groq'
  | 'xai'
  | 'openai_compatible';

export type AiExecutionSource = 'real_multi_ai' | 'real_single_ai' | 'algorithmic_fallback';

export type AiAgentRole =
  | 'technical_analyst'
  | 'scam_detective'
  | 'risk_manager'
  | 'copy_strategist'
  | 'compound_architect'
  | 'whale_tracker'
  | 'custom';

export type AiAgentScope = 'copy_trade' | 'dex_radar' | 'compound' | 'anti_scam' | 'portfolio' | 'chat';

export interface AiAgentConfig {
  id: string;
  name: string;
  provider: Exclude<AiProviderId, 'builtin'>;
  model: string;
  baseUrl?: string;
  apiKey?: string;
  apiKeyMasked?: string;
  hasApiKey?: boolean;
  role: AiAgentRole;
  roleTitleFa: string;
  roleTitleEn: string;
  /** Custom role & strategy prompt written by the user */
  strategyPrompt: string;
  scopes: AiAgentScope[];
  /** Voting weight in parallel council consensus (1..100) */
  weight: number;
  temperature?: number;
  enabled: boolean;
  lastTestOk?: boolean;
  lastLatencyMs?: number;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AiCouncilAgentVote {
  agentId: string;
  agentName: string;
  role: AiAgentRole;
  roleTitleFa: string;
  provider: string;
  model: string;
  weight: number;
  stance: 'strong_buy' | 'buy' | 'hold' | 'caution' | 'avoid' | 'approve' | 'reject';
  confidencePct: number;
  summaryFa: string;
  summaryEn: string;
  keyPoints: string[];
  proposedParams?: Record<string, unknown>;
  latencyMs: number;
  ok: boolean;
  error?: string;
}

export interface AiCouncilDecision {
  executionSource: AiExecutionSource;
  scope: AiAgentScope;
  agentsConsulted: number;
  agentsSucceeded: number;
  consensusStance: 'strong_buy' | 'buy' | 'hold' | 'caution' | 'avoid' | 'approve' | 'reject';
  consensusConfidencePct: number;
  agreementLevel: 'unanimous' | 'majority' | 'split' | 'single' | 'fallback';
  finalSummaryFa: string;
  finalSummaryEn: string;
  fallbackNoticeFa?: string;
  fallbackNoticeEn?: string;
  agentVotes: AiCouncilAgentVote[];
  recommendedParams?: Record<string, unknown>;
  latencyMs: number;
  decidedAt: string;
}

export interface AntiScamAutoRules {
  autoBlockHoneypot: boolean;
  maxBuyTaxPct: number;
  maxSellTaxPct: number;
  minLpLockedPct: number;
  maxTop10HolderPct: number;
  autoQuarantineSuspiciousTraders: boolean;
  autoHideSpamDust: boolean;
  minSafeTokenScore: number;
}

export type ProfitCardCategory =
  | 'account'
  | 'single_trade'
  | 'copy_trade'
  | 'specific_trader'
  | 'meme_coin'
  | 'radar_bot';

export type ProfitCardTimeframe =
  | '24h'
  | '7d'
  | '30d'
  | '90d'
  | '180d'
  | '365d'
  | 'custom';

export interface ProfitCardCertificate {
  code: string;
  walletAddress: string;
  walletShort: string;
  executionMode: ExecutionMode;
  scope: 'ALL' | '7D' | 'TRADE';
  category?: ProfitCardCategory;
  timeframe?: ProfitCardTimeframe;
  customFrom?: string;
  customTo?: string;
  cardLang?: 'fa' | 'en';
  hideAmounts?: boolean;
  titleFa?: string;
  titleEn?: string;
  subtitleFa?: string;
  subtitleEn?: string;
  traderId?: string;
  traderName?: string;
  tokenSymbol?: string;
  chain?: ChainId;
  entryPriceUsd?: number;
  exitPriceUsd?: number;
  pnlUsd: number;
  roiPct: number;
  winRatePct: number;
  profitFactor?: number;
  bestSymbol?: string;
  totalTrades: number;
  vaultEquityUsd: number;
  issuedAt: string;
  signatureHash: string;
}

export interface WalletMultiChainAsset {
  id: string;
  chain: ChainId;
  symbol: string;
  name: string;
  tokenAddress: string;
  isNative: boolean;
  decimals: number;
  balance: number;
  priceUsd: number;
  valueUsd: number;
  approvedForTrading: boolean;
  allowanceScope: 'unlimited_swap_only' | 'pending';
  approvedAt?: string;
  approvalSignature?: string;
  source: 'onchain_rpc' | 'vault_mirror';
}

export interface UserAiModelConfig {
  id: string;
  provider: AiProviderId;
  label: string;
  model: string;
  baseUrl?: string;
  apiKey?: string;
  apiKeyMasked?: string;
  enabled: boolean;
  temperature?: number;
  supportsVision: boolean;
  isBuiltin?: boolean;
  createdAt: string;
}

export interface AiExecutableAction {
  id: string;
  kind:
    | 'quick_scalp'
    | 'close_position'
    | 'close_risky_positions'
    | 'tighten_sl_breakeven'
    | 'update_guardrails'
    | 'scan_token'
    | 'blacklist_token'
    | 'create_journal_entry'
    | 'deploy_top_traders_bundle'
    | 'create_copy_rule'
    | 'update_position_tpsl'
    | 'quarantine_trader'
    | 'enable_sleep_safe';
  titleFa: string;
  titleEn: string;
  descriptionFa: string;
  descriptionEn: string;
  riskLevel: 'low' | 'medium' | 'high';
  payload: Record<string, unknown>;
}

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  modelLabel?: string;
  hasImage?: boolean;
  previewImageUrl?: string;
  actions?: AiExecutableAction[];
  journalCreatedId?: string;
}

export interface AiChatSession {
  id: string;
  walletAddress: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: AiChatMessage[];
}

export interface AiPortfolioBriefing {
  healthScore: number;
  riskGrade: 'low' | 'moderate' | 'elevated' | 'critical';
  headlineFa: string;
  headlineEn: string;
  alerts: Array<{
    level: 'info' | 'warn' | 'danger';
    titleFa: string;
    titleEn: string;
    detailFa: string;
    detailEn: string;
  }>;
  checklistFa: string[];
  checklistEn: string[];
  topConcentratedToken?: { symbol: string; exposurePct: number; exposureUsd: number };
  disciplineScoreAvg: number;
  generatedAt: string;
}

export interface TokenSecurityReport {
  chain: ChainId;
  tokenAddress: string;
  source: 'goplus' | 'rugcheck' | 'heuristic';
  safetyScore: number; // 0..100
  verdict: 'safe' | 'caution' | 'danger';
  isHoneypot: boolean;
  buyTaxPct: number;
  sellTaxPct: number;
  mintable: boolean;
  freezeAuthority: boolean;
  lpLockedPct: number;
  top10HolderPct: number;
  warnings: string[];
  checkedAt: string;
}

export interface DexMemeToken {
  chain: ChainId;
  dexId: string;
  pairAddress: string;
  tokenAddress: string;
  symbol: string;
  name: string;
  imageUrl?: string;
  url: string;
  priceUsd: number;
  priceChange5m: number;
  priceChange1h: number;
  priceChange6h: number;
  priceChange24h: number;
  volume24hUsd: number;
  volume1hUsd: number;
  liquidityUsd: number;
  fdvUsd: number;
  marketCapUsd: number;
  buys24h: number;
  sells24h: number;
  buys1h: number;
  sells1h: number;
  pairCreatedAt: number;
  ageMinutes: number;
  boostsActive: number;
  safetyScore: number;
  riskFlags: string[];
  smartMoneyBuyers: Array<{ traderId: string; traderName: string; chain: ChainId }>;
  alphaScore: number;
  isNewListing: boolean;
}

export interface SuspiciousTraderRecord {
  id: string;
  walletAddress: string;
  traderId: string;
  traderName: string;
  traderAddress: string;
  chain: ChainId;
  severity: 'medium' | 'high' | 'critical';
  riskScore: number; // 0..100 (higher = more dangerous)
  status: 'quarantined' | 'permanently_blocked' | 'restored';
  reasonsFa: string[];
  reasonsEn: string[];
  actionTakenFa: string;
  actionTakenEn: string;
  metricsSnapshot: {
    lossStreak?: number;
    rulePnlUsd?: number;
    copyabilityScore?: number;
    avgHoldMinutes?: number;
    lowSafetyTokenCount?: number;
    drawdownPct?: number;
  };
  flaggedAt: string;
  updatedAt: string;
}

export interface AiGuardianReport {
  id: string;
  walletAddress: string;
  kind: 'shift_summary' | 'scam_quarantine' | 'profit_lock' | 'risk_guard';
  level: 'info' | 'success' | 'warn' | 'danger';
  titleFa: string;
  titleEn: string;
  summaryFa: string;
  summaryEn: string;
  actionsTakenFa: string[];
  actionsTakenEn: string[];
  metrics: {
    vaultEquityUsd: number;
    openPositions: number;
    activeBots: number;
    quarantinedCount: number;
    profitSkimmedUsd?: number;
    breakevenProtectedCount?: number;
  };
  createdAt: string;
}

export interface AiRecommendedStrategy {
  allocatedBudgetUsd: number;
  perTradeMode: PerTradeMode;
  perTradeValue: number;
  maxOpenPositions: number;
  tpslUnit: TpSlUnit;
  slValue: number;
  trailingSlEnabled: boolean;
  autoBreakevenAfterTp1: boolean;
  tp1Target: number;
  tp1SellPct: number;
  tp2Target: number;
  tp2SellPct: number;
  tp3Target: number;
  tp3SellPct: number;
  exitMode: ExitMode;
  maxSlippagePct: number;
  maxEntryDeviationPct: number;
  antiRugMinScore: number;
  minLiquidityUsd: number;
  rationaleFa: string;
  rationaleEn: string;
  expectedMonthlyRoiPct?: number;
  expectedWinRatePct?: number;
  executionSource?: AiExecutionSource;
  councilDecision?: AiCouncilDecision;
}

export interface AiEntityAnalysis {
  entityType: 'trader' | 'token' | 'position';
  entityId: string;
  title: string;
  verdict: 'strong_buy' | 'buy' | 'caution' | 'avoid' | 'hold' | 'take_profit' | 'tighten_risk';
  score: number; // 0..100
  headlineFa: string;
  headlineEn: string;
  summaryFa: string;
  summaryEn: string;
  prosFa: string[];
  prosEn: string[];
  warningsFa: string[];
  warningsEn: string[];
  executionSource?: AiExecutionSource;
  councilDecision?: AiCouncilDecision;
  recommendedStrategy?: AiRecommendedStrategy;
  recommendedScalp?: {
    amountUsd: number;
    slPct: number;
    tp1Pct: number;
    tp2Pct: number;
    tp3Pct: number;
    trailingSlEnabled: boolean;
    autoBreakevenAfterTp1: boolean;
  };
  recommendedPositionPatch?: {
    slValue: number;
    tp1Target: number;
    tp2Target: number;
    tp3Target: number;
    trailingSlEnabled: boolean;
    autoBreakevenAfterTp1: boolean;
  };
  actions: AiExecutableAction[];
  analyzedAt: string;
}

// ==================== DOLLARINO COMPOUND PROFIT ENGINE (MEME HUNTER) ====================

export type MarketRegime =
  | 'bullish'
  | 'sideways'
  | 'bearish'
  | 'high_volatility'
  | 'liquidity_crisis';

export type CompoundPlanStatus =
  | 'off'
  | 'scanning'
  | 'target_hit_locked'
  | 'daily_loss_locked'
  | 'weekly_dd_locked'
  | 'recovery_cooldown';

export interface CompoundPlanConfig {
  enabled: boolean;
  /** User must explicitly turn ON to allow AI to auto-adapt strategy parameters */
  aiAutopilotAllowed: boolean;
  chain: ChainId | 'all';
  executionMode: ExecutionMode;
  strategyStyle: 'hybrid' | 'early_momentum' | 'breakout';

  /** Capital & 3-Layer Institutional Compound 70% Reserve / 20% Core / 10% Alpha */
  allocatedCapitalUsd: number;
  activeCapitalRatioPct: number; // default 30 (Core 20 + Alpha 10)
  coreCapitalRatioPct: number; // default 20 (liquid established momentum pairs)
  alphaCapitalRatioPct: number; // default 10 (asymmetric 3-engine confirmed alpha)
  reserveRatioPct: number; // default 70 (locked safety & recovery buffer)
  profitDistributionMode: 'debt_first';
  /** Auto-skim % of new-HWM realized profits safely out of Compound Vault into isolated Main Wallet */
  weeklyProfitSkimPct: number; // default 15% (0..35%)

  /** Daily Compound Target + Profit-Lock Ratchet (Goal, NEVER forced quota!) */
  dailyTargetPct: number; // default 2.5%
  stopAfterDailyTarget: boolean; // auto-shutoff once target hit
  profitRatchetEnabled: boolean; // lock +0.5% floor once today reaches +1.5% so green day never flips red

  /** Institutional Risk Limits (Zero Leverage, Anti-Martingale) */
  riskPerTradePct: number; // default 1.0% of Equity
  maxRiskPerTradePct: number; // default 1.5% of Equity
  dailyLossLimitPct: number; // default 3.0% of Equity
  weeklyDrawdownLimitPct: number; // default 7.5% of Equity
  maxOpenPositions: number; // default 2
  maxTradesPerDay: number; // default 4

  /** Token Discovery Pre-Filters */
  minPairAgeMinutes: number; // default 45
  minLiquidityUsd: number; // default 40000
  minVolume1hUsd: number; // default 15000
  minBuySellRatio: number; // default 1.3
  minTrades1h: number; // default 35
  maxSlippagePct: number; // default 1.5

  /** 3-Engine Strict Consensus + Security Veto + Fee-Adjusted EV Gate */
  minConsensusScore: number; // default 82 (0..100)
  minSecurityScore: number; // default 16 (0..20)
  minRiskReward: number; // default 2.0
  minNetExpectancyPct: number; // default 1.2% net EV after DEX fees & slippage
  regimeFilterEnabled: boolean; // auto-shield in Bearish/Crash regimes (pause Alpha, halve Core)

  /** Staged Exit Ladder (TP1 / TP2 / TP3 / SL) */
  slPct: number; // default 9
  tp1Pct: number; // default 14
  tp1SellPct: number; // default 45
  tp2Pct: number; // default 28
  tp2SellPct: number; // default 35
  tp3Pct: number; // default 55
  tp3SellPct: number; // default 20
  moveSlAfterTp1: boolean;
  moveSlAfterTp2: boolean;

  /** Anti-Tilt & Controlled Recovery Engine (NEVER Martingale!) */
  recoveryEnabled: boolean;
  recoveryMaxReleasePerStageUsd: number; // default 4
  recoveryMaxStages: number; // default 3
  consecutiveLossesCooldown: number; // default 2
  cooldownMinutesAfterLossStreak: number; // default 120 min
  lossStreakSizingCutPct: number; // default 50% size cut until next win

  /** Pro Enhancements */
  adaptiveVolatilityTpSl: boolean; // auto-scale SL/TP to pair volatility while keeping exact risk$
  netFeeProfitGateEnabled: boolean; // reject if fees+slippage eat > 35% of TP1 reward
}

export interface CompoundEngineScore {
  tokenAddress: string;
  pairAddress: string;
  chain: ChainId;
  symbol: string;
  name: string;
  imageUrl?: string;
  priceUsd: number;
  liquidityUsd: number;
  volume1hUsd: number;
  volume24hUsd: number;
  ageMinutes: number;
  buys1h: number;
  sells1h: number;
  buySellRatio: number;
  priceChange5m: number;
  priceChange1h: number;
  strategyMatched: 'early_momentum' | 'breakout' | 'none';
  strategyTier: 'core_compound' | 'alpha_sniper';

  /** 5 Weighted Scoring Components (Total 100) */
  momentumScore: number; // /25
  volumeFlowScore: number; // /20
  smartMoneyScore: number; // /20
  liquidityScore: number; // /15
  securityScore20: number; // /20 (Hard Veto if < minSecurityScore or critical flag)
  totalScore: number; // /100

  /** 3 Independent AI Engine Votes */
  technicalVote: { direction: 'buy' | 'hold' | 'avoid'; confidence: number; reasonFa: string; reasonEn: string };
  onchainVote: { direction: 'buy' | 'hold' | 'avoid'; confidence: number; smartWallets: number; reasonFa: string; reasonEn: string };
  securityVote: { status: 'pass' | 'veto'; confidence: number; criticalFlags: string[]; reasonFa: string; reasonEn: string };

  verdict: 'approved' | 'watchlist' | 'rejected';
  vetoReasonFa?: string;
  vetoReasonEn?: string;
  estimatedRoundTripCostPct: number;
  riskRewardRatio: number;
  netExpectancyPct: number;
  recommendedPositionUsd: number;
  recommendedSlPct: number;
  recommendedTp1Pct: number;
  recommendedTp2Pct: number;
  recommendedTp3Pct: number;
  scannedAt: string;
}

export interface CompoundLedgerEntry {
  id: string;
  kind:
    | 'trade_entry'
    | 'trade_settlement'
    | 'target_lock'
    | 'circuit_breaker'
    | 'reserve_release'
    | 'ai_adjustment'
    | 'day_reset';
  symbol?: string;
  chain?: ChainId;
  amountUsd?: number;
  netPnlUsd?: number;
  feesUsd?: number;
  equityAfterUsd: number;
  hwmAfterUsd: number;
  recoveryDebtAfterUsd: number;
  titleFa: string;
  titleEn: string;
  detailFa: string;
  detailEn: string;
  createdAt: string;
}

export interface CompoundAiIntervention {
  id: string;
  applied: boolean;
  triggeredBy: 'auto_pilot' | 'user_approved';
  regime: MarketRegime;
  headlineFa: string;
  headlineEn: string;
  rationaleFa: string;
  rationaleEn: string;
  changes: Array<{ field: string; from: number | string | boolean; to: number | string | boolean }>;
  createdAt: string;
}

export interface CompoundDailyRecord {
  dateKey: string;
  startEquityUsd: number;
  endEquityUsd: number;
  netPnlUsd: number;
  netPnlPct: number;
  tradesCount: number;
  targetHit: boolean;
  lossLimitHit: boolean;
}

export interface CompoundProjectionRow {
  days: number;
  labelFa: string;
  labelEn: string;
  projectedEquityUsd: number;
  totalProfitUsd: number;
  growthPct: number;
}

export interface CompoundPlanState {
  walletAddress: string;
  config: CompoundPlanConfig;
  status: CompoundPlanStatus;
  statusReasonFa: string;
  statusReasonEn: string;

  /** Accounting & 70/20/10 Debt-First Equity (Synced 1:1 with Isolated Compound Vault) */
  initialEquityUsd: number;
  currentEquityUsd: number;
  highWaterMarkUsd: number;
  recoveryDebtUsd: number;
  activeCapitalUsd: number;
  coreCapitalUsd: number;
  alphaCapitalUsd: number;
  reserveCapitalUsd: number;
  totalProfitSkimmedToMainUsd: number;

  /** Profit Ratchet & Anti-Tilt Recovery Tracking */
  dailyProfitFloorPct: number | null; // locks +0.5% floor once today reaches +1.5%
  todayPeakPnlPct: number;
  cooldownUntil: string | null;
  recoveryMode: boolean;
  reserveReleasedUsd: number;
  recoveryStagesUsed: number;
  recoveryOpportunitiesEvaluated: number;
  consecutiveLosses: number;

  /** Daily & Weekly Circuit Breakers */
  todayDateKey: string;
  todayStartEquityUsd: number;
  todayNetPnlUsd: number;
  todayNetPnlPct: number;
  todayTradesCount: number;
  weekStartEquityUsd: number;
  weekNetPnlUsd: number;

  /** Live Market Telemetry */
  marketRegime: MarketRegime;
  tokensDiscoveredTotal: number;
  passedSecurityTotal: number;
  qualifiedSignalsTotal: number;
  executedTradesTotal: number;
  lastScanAt: string | null;
  lastSignals: CompoundEngineScore[];
  ledger: CompoundLedgerEntry[];
  aiInterventions: CompoundAiIntervention[];
  dailyHistory: CompoundDailyRecord[];
  updatedAt: string;
}

export interface CompoundBacktestResult {
  days: 30 | 90;
  initialEquityUsd: number;
  finalEquityUsd: number;
  netPnlUsd: number;
  roiPct: number;
  winRatePct: number;
  profitFactor: number;
  maxDrawdownPct: number;
  expectancyUsd: number;
  avgHoldMinutes: number;
  totalTrades: number;
  zeroTradeDays: number;
  targetHitDays: number;
  lossLimitDays: number;
  estimatedTotalFeesUsd: number;
  gates: {
    profitFactorOk: boolean; // > 1.3
    maxDrawdownOk: boolean; // < 10%
    expectancyPositive: boolean; // > 0
    enoughSampleTrades: boolean; // >= 30 (for 30D) or >= 80 (for 90D)
    overallPassed: boolean;
  };
  regimeBreakdown: Array<{
    regime: MarketRegime;
    days: number;
    trades: number;
    netPnlUsd: number;
    winRatePct: number;
  }>;
  equityCurve: number[];
}

// ==================== AI LIVE TECHNICAL CHART ANALYSIS & DRAWING ====================

export type ChartTimeframe = '5m' | '15m' | '1h' | '4h';

export interface OhlcvCandle {
  timestamp: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface ChartTrendline {
  id: string;
  kind: 'support_trendline' | 'resistance_trendline';
  startIdx: number;
  startPrice: number;
  endIdx: number;
  endPrice: number;
  labelFa: string;
  labelEn: string;
}

export interface ChartPriceZone {
  id: string;
  kind: 'support' | 'resistance';
  priceLow: number;
  priceHigh: number;
  midPrice: number;
  touches: number;
  strength: 'strong' | 'moderate';
  labelFa: string;
  labelEn: string;
}

export interface ChartFibLevel {
  ratio: number; // 0.236 | 0.382 | 0.5 | 0.618 | 0.786
  label: string;
  price: number;
}

export interface ChartPivotPoint {
  index: number;
  price: number;
  kind: 'high' | 'low';
}

export interface AiChartAnalysis {
  symbol: string;
  name?: string;
  chain: ChainId;
  pairAddress?: string;
  tokenAddress: string;
  timeframe: ChartTimeframe;
  dataSource: 'geckoterminal_live' | 'dexscreener_anchored';
  currentPrice: number;
  candles: OhlcvCandle[];
  ema9: Array<number | null>;
  ema21: Array<number | null>;
  rsi14: number;
  atrPct: number;
  volumeSpikeRatio: number;

  bias: 'bullish' | 'bearish' | 'neutral';
  confidence: number; // 0..98
  marketStructureFa: string;
  marketStructureEn: string;
  patternsFa: string[];
  patternsEn: string[];
  summaryFa: string;
  summaryEn: string;
  keyObservationsFa: string[];
  keyObservationsEn: string[];

  trendlines: ChartTrendline[];
  zones: ChartPriceZone[];
  fibLevels: ChartFibLevel[];
  pivots: ChartPivotPoint[];

  tradePlan: {
    action: 'long_breakout' | 'buy_dip' | 'wait_confirmation' | 'avoid_downtrend';
    entryLow: number;
    entryHigh: number;
    stopLoss: number;
    tp1: number;
    tp2: number;
    tp3: number;
    slPct: number;
    tp1Pct: number;
    tp2Pct: number;
    tp3Pct: number;
    riskRewardRatio: number;
  };
  analyzedAt: string;
}

// ==================== UNIFIED TERMINAL, PINE v6 IDE, WEBHOOKS & CEX/PERP TYPES ====================

export type Direction = 'LONG' | 'SHORT';
export type MarketType = 'SPOT' | 'FUTURES';
export type DirectionMode = 'BOTH' | 'LONG_ONLY' | 'SHORT_ONLY';
export type OrderSide = 'BUY' | 'SELL';
export type ExchangeProviderId = 'paper' | 'toobit' | 'bitunix' | 'kcex' | 'hyperliquid';
export type Timeframe = '1m' | '3m' | '5m' | '15m' | '30m' | '1h' | '2h' | '4h' | '1d' | '1w';

export interface Candle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface DollarinoSignal {
  symbol: string;
  direction: Direction;
  timeframe: string;
  price: string;
  stopLoss: string;
  leverage: number;
  tp1: string;
  tp2?: string;
  tp3?: string;
  slPct?: string;
  tp1Pct?: string;
  tp2Pct?: string;
  tp3Pct?: string;
  riskMode?: 'PERCENT' | 'ATR';
  tpClosePcts?: [number, number, number];
  channelHandle?: string;
  engineKey?: string;
  engineLabel?: string;
  reason?: string;
}

export interface StrategySignalOutput {
  timestamp: number;
  closeTime: number;
  trend: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  signal: 'LONG' | 'SHORT' | 'NONE';
  reason: string;
  price: number;
  atr: number;
  rsi: number;
  stopLoss?: number;
  tp1?: number;
  tp2?: number;
  tp3?: number;
  riskMode?: 'PERCENT' | 'ATR';
  stopLossPct?: number;
  tp1Pct?: number;
  tp2Pct?: number;
  tp3Pct?: number;
  tpClosePcts?: [number, number, number];
  entryLegs?: Array<{ label: string; price: number; weight: number }>;
}

export interface CustomIndicatorDefinition {
  id: string;
  name: string;
  description: string;
  defaultTimeframe: Timeframe;
  compute: (candles: Candle[], params?: Record<string, number>) => StrategySignalOutput[];
}




