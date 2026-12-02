import type {
  AiAgentConfig,
  AiAgentRole,
  AiAgentScope,
  AiChartAnalysis,
  AiChatMessage,
  AiChatSession,
  AiCompoundRiskProfile,
  AiCouncilDecision,
  AiEntityAnalysis,
  AiExecutableAction,
  AiExecutionSource,
  AiGuardianReport,
  AiPortfolioBriefing,
  AiProviderId,
  AiRecommendedStrategy,
  AntiScamAutoRules,
  AutoTradePermission,
  BlockedThreatLog,
  BotEvent,
  ChainId,
  ChartTimeframe,
  CompoundAiIntervention,
  CompoundBacktestResult,
  CompoundEngineScore,
  CompoundPlanConfig,
  CompoundPlanState,
  CompoundProjectionRow,
  CompoundStrategyState,
  CopyPosition,
  CopyRule,
  CoreWalletChainId,
  DexMemeToken,
  WalletExecutionMode,
  JournalMood,
  LiveOnChainSwapBuild,
  ProfitCardCategory,
  ProfitCardCertificate,
  ProfitCardTimeframe,
  RadarBotSettings,
  SecurityListItem,
  SimulationComparisonResult,
  SimulationConfig,
  SmartTrader,
  SuspiciousTraderRecord,
  TokenSecurityReport,
  TradingJournalEntry,
  UserAiModelConfig,
  VaultId,
  WalletGuardrails,
  WalletMultiChainAsset,
  WalletSessionState,
  ExecutableQuantSignal,
  QuantBacktestResult,
  QuantCandle,
  QuantDirection,
  QuantStrategyKey,
  QuantStrategyMeta,
  QuantStrategyParams,
  QuantTimeframe,
} from '@dollarino/core';

export interface QuantMarketTicker {
  symbol: string;
  base: string;
  quote: string;
  nameEn: string;
  nameFa: string;
  category: 'MAJOR' | 'L1' | 'SOL_ECO' | 'AI' | 'DEFI' | 'MEME';
  lastPrice: number;
  changePct24h: number;
  high24h: number;
  low24h: number;
  volume24hUsd: number;
  fundingRatePct: number;
  openInterestUsd: number;
  maxLeverage: number;
  source: 'live_feed' | 'deterministic_anchor';
}

export interface QuantPerpPosition {
  id: string;
  walletAddress: string;
  symbol: string;
  provider: 'HYPERLIQUID' | 'BITUNIX' | 'PAPER_QUANT';
  direction: QuantDirection;
  strategyKey: string;
  strategyLabel: string;
  marginUsd: number;
  leverage: number;
  notionalUsd: number;
  entryPrice: number;
  markPrice: number;
  liquidationPrice: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  tp1Hit: boolean;
  tp2Hit: boolean;
  tp3Hit: boolean;
  remainingPct: number;
  realizedPnlUsd: number;
  unrealizedPnlUsd: number;
  feesPaidUsd: number;
  roePct: number;
  status: 'OPEN' | 'CLOSED';
  closeReason?: string | null;
  openedAt: string;
  closedAt?: string | null;
}

export interface QuantDeskOverviewPayload {
  ticker: QuantMarketTicker;
  source: string;
  strategy: QuantStrategyMeta;
  candles: QuantCandle[];
  orderBook: {
    bids: Array<{ price: string; size: string; totalUsd: number }>;
    asks: Array<{ price: string; size: string; totalUsd: number }>;
    spreadPct: string;
    imbalancePct: number;
  };
  overlays: {
    alma21: Array<number | null>;
    hma34: Array<number | null>;
    vwap: Array<number | null>;
    supertrend: Array<number | null>;
    supertrendDir: Array<1 | -1>;
    bbUpper: Array<number | null>;
    bbLower: Array<number | null>;
  };
  telemetry: {
    regime: 'BULL_TREND' | 'BEAR_TREND' | 'SQUEEZE' | 'MEAN_REVERT';
    rsi14: number;
    adx14: number;
    atr: number;
  };
  signalsOnChart: Array<{
    index: number;
    timestamp: number;
    direction: QuantDirection;
    price: number;
    priceFormatted: string;
    confidence: number;
    stopLoss?: number;
    tp1?: number;
    tp2?: number;
    tp3?: number;
    reasonEn: string;
    reasonFa: string;
  }>;
  activeSignal: ExecutableQuantSignal | null;
}

export type StatsResetScope =
  | 'all'
  | 'positions'
  | 'events'
  | 'compound'
  | 'journal'
  | 'profit_cards'
  | 'security_logs';

export function createFreshDemoWalletAddress(): string {
  const bytes = new Uint8Array(18);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `0xDE00${hex}`;
}

export function isDemoWalletAddress(addr: string | undefined | null): boolean {
  const clean = (addr || '').trim().toLowerCase();
  return (
    clean === '0x71c7656ec7ab88b098defb751b7401b5f6d8976f' ||
    clean.startsWith('0xde00') ||
    clean.startsWith('demo_')
  );
}

function loadOrCreateInitialWalletAddress(): string {
  if (typeof window === 'undefined') {
    return '0xDE00000000000000000000000000000000000001';
  }
  try {
    const saved = localStorage.getItem('dollarino_wallet_addr');
    if (saved && saved.trim()) return saved.trim();
    const fresh = createFreshDemoWalletAddress();
    localStorage.setItem('dollarino_wallet_addr', fresh);
    return fresh;
  } catch {
    return createFreshDemoWalletAddress();
  }
}

let activeWalletAddress = loadOrCreateInitialWalletAddress();

export function getStoredWalletAddress(): string {
  return activeWalletAddress;
}

export function setStoredWalletAddress(addr: string): void {
  activeWalletAddress = addr;
  try {
    localStorage.setItem('dollarino_wallet_addr', addr);
  } catch {
    // ignore
  }
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

const AUTH_TOKEN_KEY = 'dollarino_auth_token_v1';
let memoryAuthToken: string | null = null;

export function getAuthToken(): string | null {
  if (memoryAuthToken) return memoryAuthToken;
  if (typeof window === 'undefined') return null;
  try {
    const fromLs = localStorage.getItem(AUTH_TOKEN_KEY);
    if (fromLs) {
      memoryAuthToken = fromLs;
      return fromLs;
    }
  } catch {
    // ignore storage restriction
  }
  try {
    const fromSs = sessionStorage.getItem(AUTH_TOKEN_KEY);
    if (fromSs) {
      memoryAuthToken = fromSs;
      return fromSs;
    }
  } catch {
    // ignore storage restriction
  }
  return memoryAuthToken;
}

export function setAuthToken(token: string | null): void {
  const clean = token?.trim() || null;
  memoryAuthToken = clean;
  if (typeof window === 'undefined') return;
  try {
    if (clean) localStorage.setItem(AUTH_TOKEN_KEY, clean);
    else localStorage.removeItem(AUTH_TOKEN_KEY);
  } catch {
    // ignore storage restriction
  }
  try {
    if (clean) sessionStorage.setItem(AUTH_TOKEN_KEY, clean);
    else sessionStorage.removeItem(AUTH_TOKEN_KEY);
  } catch {
    // ignore storage restriction
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set('X-Wallet-Address', activeWalletAddress);
  const authTok = getAuthToken();
  if (authTok && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${authTok}`);
  }
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(path, { ...init, headers, credentials: 'include' });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; code?: string } & T;
  if (!res.ok || json.ok === false) {
    throw new ApiError(json.error || `Request failed (${res.status})`, res.status, json.code);
  }
  return json;
}

export interface WalletDashboardPayload {
  session: WalletSessionState;
  rules: CopyRule[];
  positions: CopyPosition[];
  events: BotEvent[];
}

export const api = {
  requestWalletAuthNonce(
    walletAddress: string,
    chain?: ChainId,
    opts?: { purpose?: 'ownership' | 'auto_trade'; maxPerTradeUsd?: number; dailyLimitUsd?: number }
  ) {
    return request<{
      challenge: {
        nonce: string;
        walletAddress: string;
        walletKind: 'evm' | 'solana' | 'tron';
        chain: ChainId;
        purpose: 'ownership' | 'auto_trade';
        message: string;
        issuedAt: string;
        expiresAt: string;
      };
    }>('/api/wallet/auth/nonce', {
      method: 'POST',
      body: JSON.stringify({
        walletAddress,
        chain,
        purpose: opts?.purpose || 'ownership',
        maxPerTradeUsd: opts?.maxPerTradeUsd,
        dailyLimitUsd: opts?.dailyLimitUsd,
        domain: typeof window !== 'undefined' ? window.location.host : 'dollarino.app',
      }),
    });
  },

  verifyWalletAuthSignature(payload: {
    walletAddress: string;
    nonce: string;
    signature: string;
    message?: string;
    chainIdHex?: string;
    provider?: WalletSessionState['provider'];
    chainType?: string;
    syncOnChainBalance?: boolean;
    grantAutoTrade?: boolean;
    maxPerTradeUsd?: number;
    dailyLimitUsd?: number;
    linkedChains?: Partial<Record<CoreWalletChainId, string>>;
  }) {
    setStoredWalletAddress(payload.walletAddress);
    return request<{
      verified: boolean;
      ownership: {
        walletAddress: string;
        walletKind: 'evm' | 'solana' | 'tron';
        ownershipStatus: 'verified_owner';
        verifiedAt: string;
        verifiedChainId?: string;
        signaturePreview: string;
      };
      liveOnChainUsd: number;
      session: WalletSessionState;
    }>('/api/wallet/auth/verify', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  setDemoBalance(payload: {
    mainWalletBalanceUsd?: number;
    copyVaultBalanceUsd?: number;
    radarVaultBalanceUsd?: number;
  }) {
    return request<{ session: WalletSessionState }>('/api/wallet/demo-balance', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  resetDemoWallet(initialMainUsd = 1000) {
    return request<{
      session: WalletSessionState;
      rules: CopyRule[];
      positions: CopyPosition[];
      events: BotEvent[];
      compoundPlan: CompoundPlanState;
      compoundStrategy: CompoundStrategyState;
    }>('/api/wallet/reset-demo', {
      method: 'POST',
      body: JSON.stringify({ initialMainUsd }),
    });
  },

  resetWalletStats(scope: StatsResetScope = 'all') {
    return request<{
      scope: StatsResetScope;
      clearedPositions: number;
      clearedEvents: number;
      clearedJournal: number;
      clearedProfitCards: number;
      clearedSecurityLogs: number;
      session: WalletSessionState;
      rules: CopyRule[];
      positions: CopyPosition[];
      events: BotEvent[];
      compoundPlan: CompoundPlanState;
      compoundStrategy: CompoundStrategyState;
    }>('/api/wallet/reset-stats', {
      method: 'POST',
      body: JSON.stringify({ scope }),
    });
  },

  authorizeAutoTrade(payload: {
    authorized?: boolean;
    maxPerTradeUsd?: number;
    dailyLimitUsd?: number;
    signaturePreview?: string;
    walletProvider?: string;
    chains?: CoreWalletChainId[];
  }) {
    return request<{ permission: AutoTradePermission; session: WalletSessionState }>(
      '/api/wallet/auto-trade/authorize',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  revokeAutoTrade() {
    return request<{ permission: AutoTradePermission; session: WalletSessionState }>(
      '/api/wallet/auto-trade/authorize',
      { method: 'DELETE' }
    );
  },

  updateLinkedChains(chains: Partial<Record<CoreWalletChainId, string>>) {
    return request<{
      linkedChains: Partial<Record<CoreWalletChainId, string>>;
      session: WalletSessionState;
    }>('/api/wallet/linked-chains', {
      method: 'PATCH',
      body: JSON.stringify(chains),
    });
  },

  getCompoundStrategy() {
    return request<{ strategy: CompoundStrategyState }>('/api/compound-strategy');
  },

  updateCompoundStrategy(patch: Partial<CompoundStrategyState>) {
    return request<{ strategy: CompoundStrategyState; session: WalletSessionState }>(
      '/api/compound-strategy',
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    );
  },

  aiOptimizeCompoundStrategy(payload?: {
    riskProfile?: AiCompoundRiskProfile;
    useBalanceManagement?: boolean;
    apply?: boolean;
    target?: 'copy' | 'radar' | 'both';
  }) {
    return request<{
      applied: boolean;
      executionSource: AiExecutionSource;
      councilDecision: AiCouncilDecision;
      strategy: CompoundStrategyState;
      recommendation: {
        recommended: Partial<CompoundStrategyState>;
        metrics: {
          sampleTrades: number;
          winRatePct: number;
          avgWinPct: number;
          avgLossPct: number;
          estimatedMonthlyGrowthPct: number;
          basisBalanceUsd?: number;
        };
        rationaleFa: string;
        rationaleEn: string;
      };
      session: WalletSessionState;
    }>('/api/compound-strategy/ai-optimize', {
      method: 'POST',
      body: JSON.stringify(payload || { apply: true }),
    });
  },

  updateRadarSettings(patch: Partial<RadarBotSettings>) {
    return request<{ radarSettings: RadarBotSettings; session: WalletSessionState }>(
      '/api/radar/settings',
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    );
  },

  connectWallet(payload: {
    walletAddress: string;
    provider: WalletSessionState['provider'];
    chainType?: string;
    mainWalletBalanceUsd?: number;
    forceUpdateBalance?: boolean;
    syncOnChainBalance?: boolean;
  }) {
    setStoredWalletAddress(payload.walletAddress);
    return request<{ session: WalletSessionState }>('/api/wallet/connect', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getWalletState() {
    return request<WalletDashboardPayload>('/api/wallet/state');
  },

  depositVault(amountUsd: number, vault: VaultId = 'copy') {
    return request<{ session: WalletSessionState; vault: VaultId; compoundPlan?: CompoundPlanState }>(
      '/api/wallet/vault/deposit',
      {
        method: 'POST',
        body: JSON.stringify({ amountUsd, vault }),
      }
    );
  },

  withdrawVault(amountUsd: number, vault: VaultId = 'copy') {
    return request<{ session: WalletSessionState; vault: VaultId; compoundPlan?: CompoundPlanState }>(
      '/api/wallet/vault/withdraw',
      {
        method: 'POST',
        body: JSON.stringify({ amountUsd, vault }),
      }
    );
  },

  transferVault(fromVault: VaultId, toVault: VaultId, amountUsd: number) {
    return request<{
      session: WalletSessionState;
      fromVault: VaultId;
      toVault: VaultId;
      amountUsd: number;
      compoundPlan?: CompoundPlanState;
    }>('/api/wallet/vault/transfer', {
      method: 'POST',
      body: JSON.stringify({ fromVault, toVault, amountUsd }),
    });
  },

  updateWalletMode(
    patch: {
      executionMode?: WalletExecutionMode;
      autoLoopEnabled?: boolean;
      sessionKeyActive?: boolean;
    } & Partial<WalletGuardrails>
  ) {
    return request<{ session: WalletSessionState }>('/api/wallet/mode', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  exportWalletBackup() {
    return request<{ backup: Record<string, unknown> }>('/api/wallet/backup');
  },

  restoreWalletBackup(backup: Record<string, unknown>) {
    return request<{
      summary: { restoredRules: number; restoredPositions: number; restoredJournal: number; restoredSecurityItems: number };
      session: WalletSessionState;
    }>('/api/wallet/restore', {
      method: 'POST',
      body: JSON.stringify({ backup }),
    });
  },

  inspectWalletBalance(address: string, chain?: ChainId) {
    const qs = new URLSearchParams({ address });
    if (chain) qs.set('chain', chain);
    return request<{
      address: string;
      chain: ChainId;
      nativeSymbol: string;
      nativeBalance: number;
      nativeUsd: number;
      tokensUsd: number;
      estimatedUsd: number;
      liveFetched: boolean;
      priceSource?: string;
      rpcUsed?: string | null;
      tokenBreakdown?: Array<{ symbol: string; balance: number; valueUsd: number }>;
    }>(`/api/wallet/inspect-balance?${qs.toString()}`);
  },

  updatePositionTpSl(
    positionId: string,
    patch: {
      slValue?: number;
      tp1Target?: number;
      tp2Target?: number;
      tp3Target?: number;
      trailingSlEnabled?: boolean;
      autoBreakevenAfterTp1?: boolean;
      moveSlToBreakevenNow?: boolean;
    }
  ) {
    return request<{ position: CopyPosition; session: WalletSessionState }>(`/api/positions/${positionId}/tpsl`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  closeAllPositions(filter: 'all' | 'profitable' | 'losing' = 'all', vault?: VaultId) {
    return request<{
      filter: 'all' | 'profitable' | 'losing';
      vault?: VaultId;
      closedCount: number;
      skippedCount: number;
      returnedUsd: number;
      netPnlUsd: number;
      session: WalletSessionState;
    }>('/api/positions/close-all', {
      method: 'POST',
      body: JSON.stringify({ filter, vault }),
    });
  },

  getWalletAssets(address?: string, sync = false) {
    const qs = new URLSearchParams();
    if (address) qs.set('address', address);
    if (sync) qs.set('sync', 'true');
    const q = qs.toString();
    return request<{
      walletAddress: string;
      walletKind: 'evm' | 'solana' | 'tron';
      assets: WalletMultiChainAsset[];
      onChainTotalUsd: number;
      totalUsd: number;
      filteredDustCount?: number;
      minAssetUsd?: number;
      approvedCount: number;
      chainsScanned: ChainId[];
      priceSource?: string;
      scannedAt: string;
    }>(`/api/wallet/assets${q ? `?${q}` : ''}`);
  },

  buildLiveSwapTx(payload: {
    walletAddress?: string;
    chain: ChainId;
    tokenOutAddress: string;
    tokenOutSymbol?: string;
    amountUsd: number;
    payWith?: 'stable' | 'usdt' | 'usdc' | 'native' | 'custom';
    inputTokenAddress?: string;
    inputTokenSymbol?: string;
    inputTokenDecimals?: number;
    slippageBps?: number;
  }) {
    return request<{ tx: LiveOnChainSwapBuild }>('/api/wallet/live-tx/build', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  verifyLiveTxReceipt(payload: {
    chain: ChainId;
    txHash: string;
    tokenSymbol?: string;
    amountUsd?: number;
  }) {
    return request<{
      receipt: {
        chain: ChainId;
        txHash: string;
        status: 'confirmed' | 'reverted' | 'pending';
        blockNumber?: number;
        explorerUrl: string;
      };
    }>('/api/wallet/live-tx/verify', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  approveWalletAssets(payload?: { assetIds?: string[]; approved?: boolean; signature?: string }) {
    return request<{
      approvedIds: string[];
      approvedCount: number;
      totalAssets: number;
      assets: WalletMultiChainAsset[];
    }>('/api/wallet/assets/approve', {
      method: 'POST',
      body: JSON.stringify(payload || { approved: true }),
    });
  },

  listProfitCards() {
    return request<{ certificates: ProfitCardCertificate[] }>('/api/profit-cards');
  },

  issueProfitCard(payload: {
    scope?: 'ALL' | '7D' | 'TRADE';
    vault?: 'all' | VaultId;
    category?: ProfitCardCategory;
    timeframe?: ProfitCardTimeframe;
    customFrom?: string;
    customTo?: string;
    positionId?: string;
    traderId?: string;
    traderName?: string;
    tokenSymbol?: string;
    cardLang?: 'fa' | 'en';
    hideAmounts?: boolean;
  }) {
    return request<{ certificate: ProfitCardCertificate; verifyPath: string }>('/api/profit-cards/issue', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getLiveReadiness() {
    return request<{
      readiness: {
        walletAddress: string;
        isRealWallet: boolean;
        walletFamily: 'evm' | 'solana' | 'unknown';
        executionMode: 'paper' | 'live_vault';
        autoLoopEnabled: boolean;
        sessionKeyActive: boolean;
        killSwitchEngaged: boolean;
        approvedAssetsCount: number;
        totalLiveVaultFreeUsd: number;
        vaultFree: { copy: number; radar: number; compound: number };
        routers: {
          solanaJupiter: { ok: boolean; latencyMs: number; label: string };
          evmAggregator: { ok: boolean; latencyMs: number; label: string };
        };
        autoTradeReady: boolean;
        blockersFa: string[];
        blockersEn: string[];
        checkedAt: string;
      };
    }>('/api/wallet/live-readiness');
  },

  getSystemDiagnostics() {
    return request<{
      checkedAt: string;
      diagnosticLatencyMs: number;
      overallStatus: 'healthy' | 'warning' | 'degraded';
      server: {
        status: 'online';
        runtime: string;
        uptimeSec: number;
        memoryRssMb: number;
        memoryHeapMb: number;
        autoLoopEnabled: boolean;
        executionMode: WalletExecutionMode;
        lastTickAt: string;
        edgeAutonomous247: boolean;
      };
      database: {
        engine: string;
        status: 'healthy';
        openPositionsCount: number;
        closedPositionsCount: number;
        totalPositionsCount: number;
        activeRulesCount: number;
        totalRulesCount: number;
        eventsStoredCount: number;
        threatsStoredCount: number;
        estimatedPayloadKb: number;
      };
      routers: Array<{
        id: string;
        name: string;
        chainScope: string;
        status: 'online' | 'degraded' | 'offline';
        latencyMs: number;
        httpStatus: number;
        detail: string;
      }>;
      ai: {
        status: 'online';
        exclusiveMode: boolean;
        activeModelLabel: string;
        configuredModelsCount: number;
        dualConfluenceChartEngine: boolean;
      };
      incidents: {
        totalLogs: number;
        errorCount: number;
        warnCount: number;
        successCount: number;
        lastErrorTitle: string | null;
        lastErrorDetail: string | null;
        lastErrorAt: string | null;
      };
    }>('/api/system/diagnostics');
  },

  getUsdtTomanRate(refresh = false) {
    return request<{
      rate: {
        usdtToman: number;
        high24hToman: number;
        low24hToman: number;
        change24hPct: number;
        dollarToman?: number;
        source: string;
        sourceNameFa: string;
        sourceNameEn: string;
        sourceUrl: string;
        arzdigitalUrl: string;
        live: boolean;
        updatedAt: string;
        cryptoUsdPrices: Record<string, number>;
      };
    }>(`/api/market/usdt-toman${refresh ? '?refresh=1' : ''}`);
  },

  verifyProfitCard(code: string) {
    return request<{ valid: boolean; certificate?: ProfitCardCertificate; error?: string }>(
      `/api/profit-cards/verify/${encodeURIComponent(code.trim())}`
    );
  },

  consolidatePositions() {
    return request<{
      mergedGroups: number;
      absorbedPositions: number;
      remainingOpenPositions: number;
      session: WalletSessionState;
      positions: CopyPosition[];
    }>('/api/positions/consolidate', { method: 'POST' });
  },

  engageKillSwitch(closeAllOpen = false) {
    return request<{ pausedRules: number; closedPositions: number; session: WalletSessionState }>(
      '/api/wallet/kill-switch',
      {
        method: 'POST',
        body: JSON.stringify({ closeAllOpen }),
      }
    );
  },

  getTraders(params: {
    sort?: string;
    sortDir?: 'desc' | 'asc';
    chain?: string;
    copyableOnly?: boolean;
    minWinRate?: number;
    maxHoldMinutes?: number;
    maxDrawdown?: number;
    minProfitFactor?: number;
    style?: string;
    search?: string;
    refresh?: boolean;
  }) {
    const qs = new URLSearchParams();
    if (params.sort) qs.set('sort', params.sort);
    if (params.sortDir) qs.set('sortDir', params.sortDir);
    if (params.chain) qs.set('chain', params.chain);
    if (params.copyableOnly) qs.set('copyableOnly', 'true');
    if (params.minWinRate) qs.set('minWinRate', String(params.minWinRate));
    if (params.maxHoldMinutes) qs.set('maxHoldMinutes', String(params.maxHoldMinutes));
    if (params.maxDrawdown) qs.set('maxDrawdown', String(params.maxDrawdown));
    if (params.minProfitFactor) qs.set('minProfitFactor', String(params.minProfitFactor));
    if (params.style && params.style !== 'all') qs.set('style', params.style);
    if (params.search) qs.set('search', params.search);
    if (params.refresh) qs.set('refresh', '1');
    return request<{
      count: number;
      traders: SmartTrader[];
      meta?: {
        total: number;
        onlineDiscovered: number;
        livePoolsSynced?: number;
        lastRefreshedAt: string | null;
        sources: string[];
        chainCounts?: Record<string, number>;
      };
    }>(`/api/traders?${qs.toString()}`);
  },

  refreshTradersOnline() {
    return request<{
      count: number;
      discoveredCount: number;
      sources: string[];
      refreshedAt: string;
      traders: SmartTrader[];
      meta?: {
        total: number;
        onlineDiscovered: number;
        livePoolsSynced?: number;
        lastRefreshedAt: string | null;
        sources: string[];
        chainCounts?: Record<string, number>;
      };
    }>('/api/traders/refresh', { method: 'POST' });
  },

  getSuspiciousTraders() {
    return request<{ items: SuspiciousTraderRecord[] }>('/api/traders/suspicious');
  },

  flagSuspiciousTrader(payload: { traderId: string; reasonFa?: string; reasonEn?: string }) {
    return request<{ item: SuspiciousTraderRecord; items: SuspiciousTraderRecord[] }>(
      '/api/traders/suspicious/flag',
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },

  updateSuspiciousTraderStatus(traderId: string, status: 'quarantined' | 'permanently_blocked' | 'restored') {
    return request<{ item: SuspiciousTraderRecord; items: SuspiciousTraderRecord[] }>(
      `/api/traders/suspicious/${encodeURIComponent(traderId)}/status`,
      { method: 'POST', body: JSON.stringify({ status }) }
    );
  },

  aiOptimizeTrader(idOrAddress: string, timeframeDays: 1 | 7 | 30 = 30) {
    return request<{
      trader: SmartTrader;
      strategy: AiRecommendedStrategy;
      executionSource?: AiExecutionSource;
      councilDecision?: AiCouncilDecision;
      bestConfig: SimulationConfig;
      simulation: SimulationComparisonResult;
      vaultEquityUsd: number;
    }>(`/api/traders/${encodeURIComponent(idOrAddress)}/ai-optimize`, {
      method: 'POST',
      body: JSON.stringify({ timeframeDays }),
    });
  },

  getTraderDetail(idOrAddress: string, chain?: ChainId) {
    const qs = chain ? `?chain=${chain}` : '';
    return request<{ trader: SmartTrader }>(`/api/traders/${encodeURIComponent(idOrAddress)}${qs}`);
  },

  simulateTrader(idOrAddress: string, config: SimulationConfig) {
    return request<{ result: SimulationComparisonResult }>(
      `/api/traders/${encodeURIComponent(idOrAddress)}/simulate`,
      {
        method: 'POST',
        body: JSON.stringify(config),
      }
    );
  },

  saveCopyRule(payload: Record<string, unknown>) {
    return request<{ rule: CopyRule; session: WalletSessionState }>('/api/copy/rules', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  toggleCopyRuleStatus(ruleId: string, status: 'active' | 'paused') {
    return request<{ rule: CopyRule }>(`/api/copy/rules/${encodeURIComponent(ruleId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  },

  deleteCopyRule(ruleId: string) {
    return request<{ ok: boolean }>(`/api/copy/rules/${encodeURIComponent(ruleId)}`, {
      method: 'DELETE',
    });
  },

  quickScalp(payload: Record<string, unknown>) {
    return request<{ position: CopyPosition; securityScore: number; latencyMs: number; session: WalletSessionState }>(
      '/api/positions/quick-scalp',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  closePosition(positionId: string, closePct = 100) {
    return request<{ position: CopyPosition; session: WalletSessionState }>(
      `/api/positions/${encodeURIComponent(positionId)}/close`,
      {
        method: 'POST',
        body: JSON.stringify({ closePct }),
      }
    );
  },

  triggerBotTick(forceSignalScan = true) {
    return request<
      WalletDashboardPayload & {
        tick: { checkedPositions: number; newEntries: number; triggeredEvents: number; latencyMs: number };
      }
    >('/api/bot/tick', {
      method: 'POST',
      body: JSON.stringify({ forceSignalScan }),
    });
  },

  getRadarTokens(params: { chain?: string; tab?: string; q?: string }) {
    const qs = new URLSearchParams();
    if (params.chain) qs.set('chain', params.chain);
    if (params.tab) qs.set('tab', params.tab);
    if (params.q) qs.set('q', params.q);
    return request<{ tokens: DexMemeToken[]; source: string; latencyMs: number }>(`/api/radar/tokens?${qs.toString()}`);
  },

  scanSecurity(chain: ChainId, address: string) {
    return request<{ report: TokenSecurityReport }>(
      `/api/security/scan?chain=${encodeURIComponent(chain)}&address=${encodeURIComponent(address)}`
    );
  },

  batchScanSecurity(items: Array<{ chain?: ChainId; address: string; symbol?: string }>) {
    return request<{ results: Array<{ symbol: string; report: TokenSecurityReport }> }>('/api/security/batch-scan', {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
  },

  getSecurityLists() {
    return request<{ items: SecurityListItem[]; threats: BlockedThreatLog[] }>('/api/security/lists');
  },

  upsertSecurityListItem(payload: {
    tokenAddress: string;
    chain?: ChainId;
    symbol?: string;
    listType: 'whitelist' | 'blacklist';
    note?: string;
  }) {
    return request<{ items: SecurityListItem[] }>('/api/security/lists', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  removeSecurityListItem(address: string, chain?: ChainId) {
    const qs = new URLSearchParams({ address });
    if (chain) qs.set('chain', chain);
    return request<{ items: SecurityListItem[] }>(`/api/security/lists?${qs.toString()}`, {
      method: 'DELETE',
    });
  },

  // Smart Trading Journal
  listJournal() {
    return request<{ entries: TradingJournalEntry[] }>('/api/journal');
  },

  createJournalEntry(payload: {
    title: string;
    summary?: string;
    mood?: JournalMood;
    disciplineScore?: number;
    tokenSymbol?: string;
    userNote?: string;
    tags?: string[];
  }) {
    return request<{ entry: TradingJournalEntry }>('/api/journal', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  generateAiJournalReview(payload?: { lang?: 'fa' | 'en'; customNote?: string }) {
    return request<{ entry: TradingJournalEntry }>('/api/journal/ai-review', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    });
  },

  updateJournalEntry(
    id: string,
    patch: { title?: string; summary?: string; mood?: JournalMood; userNote?: string; tags?: string[]; disciplineScore?: number }
  ) {
    return request<{ entry: TradingJournalEntry }>(`/api/journal/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  deleteJournalEntry(id: string) {
    return request<{ ok: boolean }>(`/api/journal/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  // AI Coworker & BYOAI Models
  getAiModels() {
    return request<{
      models: UserAiModelConfig[];
      exclusiveExternalAi?: boolean;
      exclusiveModelId?: string | null;
      canManageAi?: boolean;
      learningTelemetry?: {
        global: {
          intelligenceScore: number;
          evolutionCycles: number;
          totalActiveBotHours: number;
          totalMarketScans: number;
          totalTradesLearned: number;
          globalWinRatePct: number;
          recentLessons: Array<{ id: string; timestamp: string; category: string; lessonFa: string; lessonEn: string }>;
        };
        userMemory: {
          userKey: string;
          interactionCount: number;
          factsFa: string[];
          factsEn: string[];
          preferredChains: string[];
          observedMistakesFa: string[];
          strengthsFa: string[];
          tradesAnalyzed: number;
          personalWinRatePct: number;
          rollingSummaryFa: string;
        };
      };
      creator: { nameFa: string; nameEn: string; telegram: string; instagram: string; twitter: string };
    }>('/api/ai/models');
  },

  getAiLearningTelemetry() {
    return request<{
      telemetry: {
        global: {
          intelligenceScore: number;
          evolutionCycles: number;
          totalActiveBotHours: number;
          totalMarketScans: number;
          totalTradesLearned: number;
          globalWinRatePct: number;
          recentLessons: Array<{ id: string; timestamp: string; category: string; lessonFa: string; lessonEn: string }>;
        };
        userMemory: {
          userKey: string;
          interactionCount: number;
          factsFa: string[];
          factsEn: string[];
          preferredChains: string[];
          observedMistakesFa: string[];
          strengthsFa: string[];
          tradesAnalyzed: number;
          personalWinRatePct: number;
          rollingSummaryFa: string;
        };
      };
    }>('/api/ai/learning-telemetry');
  },

  clearUserAiMemory() {
    return request<{ ok: boolean }>('/api/ai/memory/clear', { method: 'POST' });
  },

  discoverAiModels(payload: { provider?: string; baseUrl?: string; apiKey: string }) {
    return request<{ models: Array<{ id: string; ownedBy?: string }> }>('/api/ai/models/discover', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  saveAiModel(payload: {
    id?: string;
    provider: AiProviderId;
    label?: string;
    model: string;
    baseUrl?: string;
    apiKey: string;
    supportsVision?: boolean;
    setAsExclusive?: boolean;
  }) {
    return request<{
      model: UserAiModelConfig;
      models: UserAiModelConfig[];
      exclusiveExternalAi?: boolean;
      exclusiveModelId?: string | null;
    }>('/api/ai/models', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteAiModel(id: string) {
    return request<{ ok: boolean; models: UserAiModelConfig[] }>(`/api/ai/models/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  getAiBriefing() {
    return request<{ briefing: AiPortfolioBriefing }>('/api/ai/briefing');
  },

  listAiSessions() {
    return request<{
      sessions: Array<{ id: string; title: string; createdAt: string; updatedAt: string; messageCount: number }>;
    }>('/api/ai/sessions');
  },

  getAiSession(id: string) {
    return request<{ session: AiChatSession }>(`/api/ai/sessions/${encodeURIComponent(id)}`);
  },

  deleteAiSession(id: string) {
    return request<{ ok: boolean }>(`/api/ai/sessions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  aiChat(payload: {
    sessionId?: string;
    modelId?: string;
    message: string;
    imageDataUrl?: string | null;
    activeTab?: string;
    lang?: 'fa' | 'en';
  }) {
    return request<{
      sessionId: string;
      userMessage: AiChatMessage;
      assistantMessage: AiChatMessage;
      usedModelLabel: string;
      usedExternalLlm: boolean;
    }>('/api/ai/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  executeAiAction(payload: { kind: AiExecutableAction['kind']; payload: Record<string, unknown> }) {
    return request<{
      ok: boolean;
      messageFa: string;
      messageEn: string;
      data?: Record<string, unknown>;
      session: WalletSessionState;
    }>('/api/ai/execute-action', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  analyzeWithAi(payload: {
    entityType: 'trader' | 'token' | 'position';
    traderId?: string;
    positionId?: string;
    token?: Partial<DexMemeToken>;
  }) {
    return request<{ analysis: AiEntityAnalysis }>('/api/ai/analyze', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  analyzeChartWithAi(payload: {
    chain: ChainId;
    tokenAddress: string;
    pairAddress?: string;
    symbol: string;
    name?: string;
    priceUsd?: number;
    change5mPct?: number;
    change1hPct?: number;
    change24hPct?: number;
    volume24hUsd?: number;
    timeframe?: ChartTimeframe;
  }) {
    return request<{ analysis: AiChartAnalysis }>('/api/ai/chart-analyze', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  confirmChartTradeWithAi(payload: {
    symbol: string;
    chain: ChainId;
    currentPrice: number;
    amountUsd: number;
    slPct: number;
    tp1Pct: number;
    tp2Pct: number;
    tp3Pct: number;
    rsi14?: number;
    atrPct?: number;
    emaFastAboveSlow?: boolean;
    trendSlopePct?: number;
    bias?: string;
    confidence?: number;
    marketStructure?: string;
    supportPrice?: number;
    resistancePrice?: number;
    lang?: 'fa' | 'en';
  }) {
    return request<{
      confirmation: {
        verdict: 'approve' | 'caution' | 'reject';
        score: number;
        technicalScore?: number;
        aiScore?: number;
        confluenceScore?: number;
        technicalBias?: 'bullish' | 'bearish' | 'neutral';
        aiBias?: 'bullish' | 'bearish' | 'neutral';
        confluenceAgreement?: 'full_confirm' | 'partial_confirm' | 'conflict' | 'full_reject';
        jointVerdictTitleFa?: string;
        jointVerdictTitleEn?: string;
        technicalSignalsFa?: string[];
        technicalSignalsEn?: string[];
        aiReasoningFa?: string;
        aiReasoningEn?: string;
        actionPlanFa?: string;
        actionPlanEn?: string;
        summaryFa: string;
        summaryEn: string;
        riskRewardRatio: number;
        modelLabel: string;
        error?: string;
      };
    }>('/api/ai/chart-confirm', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  recommendBestTrader() {
    return request<{
      bestTrader: SmartTrader;
      analysis: AiEntityAnalysis;
      alternatives: Array<{ trader: SmartTrader; score: number; expectedMonthlyRoiPct: number }>;
    }>('/api/ai/recommend-trader', { method: 'POST' });
  },

  getAiGuardianReports() {
    return request<{ reports: AiGuardianReport[]; suspicious: SuspiciousTraderRecord[] }>(
      '/api/ai/guardian/reports'
    );
  },

  runAiGuardianNow() {
    return request<{
      quarantinedNow: SuspiciousTraderRecord[];
      breakevenProtectedCount: number;
      report: AiGuardianReport | null;
      reports: AiGuardianReport[];
      suspicious: SuspiciousTraderRecord[];
      session: WalletSessionState;
    }>('/api/ai/guardian/run', { method: 'POST' });
  },

  setSleepSafeMode(enabled: boolean) {
    return request<{
      session: WalletSessionState;
      report: AiGuardianReport;
      reports: AiGuardianReport[];
    }>('/api/ai/sleep-safe', {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    });
  },

  configureFullAccountWithAi(riskProfile: AiCompoundRiskProfile = 'balanced') {
    return request<{
      riskProfile: AiCompoundRiskProfile;
      executionSource: AiExecutionSource;
      councilDecision: AiCouncilDecision;
      summaryFa: string;
      summaryEn: string;
      applied: {
        guardrails: WalletGuardrails;
        compoundStrategy: CompoundStrategyState;
        radarSettings: RadarBotSettings;
        antiScamRules: AntiScamAutoRules;
      };
      session: WalletSessionState;
    }>('/api/ai/account-configure', {
      method: 'POST',
      body: JSON.stringify({ riskProfile }),
    });
  },

  // Compound Profit Engine (Dollarino Meme Hunter)
  getCompoundPlan() {
    return request<{
      plan: CompoundPlanState;
      projections: CompoundProjectionRow[];
      pendingAiProposal: Omit<CompoundAiIntervention, 'id' | 'applied' | 'triggeredBy' | 'createdAt'> | null;
    }>('/api/compound-plan');
  },

  updateCompoundPlan(patch: Partial<CompoundPlanConfig> & { resetLocks?: boolean }) {
    return request<{
      plan: CompoundPlanState;
      projections: CompoundProjectionRow[];
      pendingAiProposal: Omit<CompoundAiIntervention, 'id' | 'applied' | 'triggeredBy' | 'createdAt'> | null;
      session?: WalletSessionState;
    }>('/api/compound-plan', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  scanCompoundPlan(opts?: { executeIfQualified?: boolean; runAiCheck?: boolean }) {
    return request<{
      plan: CompoundPlanState;
      signals: CompoundEngineScore[];
      executedPosition: CopyPosition | null;
      aiProposal: CompoundAiIntervention | null;
      projections: CompoundProjectionRow[];
      pendingAiProposal: Omit<CompoundAiIntervention, 'id' | 'applied' | 'triggeredBy' | 'createdAt'> | null;
      session?: WalletSessionState;
    }>('/api/compound-plan/scan', {
      method: 'POST',
      body: JSON.stringify(opts || {}),
    });
  },

  executeCompoundSignal(payload: { chain: ChainId; tokenAddress: string; amountUsd?: number }) {
    return request<{
      plan: CompoundPlanState;
      position: CopyPosition;
      projections: CompoundProjectionRow[];
      pendingAiProposal: Omit<CompoundAiIntervention, 'id' | 'applied' | 'triggeredBy' | 'createdAt'> | null;
      session?: WalletSessionState;
    }>('/api/compound-plan/execute-signal', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  runCompoundBacktest(days: 30 | 90 = 90, configOverride?: Partial<CompoundPlanConfig>) {
    return request<{ backtest: CompoundBacktestResult }>('/api/compound-plan/backtest', {
      method: 'POST',
      body: JSON.stringify({ days, configOverride }),
    });
  },

  applyCompoundAiProposal(mode: 'preview' | 'apply' = 'apply') {
    return request<{
      plan: CompoundPlanState;
      intervention?: CompoundAiIntervention | null;
      projections?: CompoundProjectionRow[];
      pendingAiProposal: Omit<CompoundAiIntervention, 'id' | 'applied' | 'triggeredBy' | 'createdAt'> | null;
    }>('/api/compound-plan/ai-apply', {
      method: 'POST',
      body: JSON.stringify({ mode }),
    });
  },

  resetCompoundPlan(capitalUsd?: number) {
    return request<{
      plan: CompoundPlanState;
      projections: CompoundProjectionRow[];
    }>('/api/compound-plan/reset', {
      method: 'POST',
      body: JSON.stringify({ capitalUsd }),
    });
  },

  compoundAiAdvisor(payload: { message?: string; lang?: 'fa' | 'en'; autoApplyRecommended?: boolean }) {
    return request<{
      advisor: {
        reply: string;
        healthScore: number;
        diagnostics: Array<{
          severity: 'good' | 'warn' | 'critical';
          titleFa: string;
          titleEn: string;
          detailFa: string;
          detailEn: string;
        }>;
        recommendedPatch?: Partial<CompoundPlanConfig> & { resetLocks?: boolean };
        recommendedLabelFa?: string;
        recommendedLabelEn?: string;
        topSignal?: CompoundEngineScore | null;
        applied?: boolean;
      };
      plan: CompoundPlanState;
      projections: CompoundProjectionRow[];
      pendingAiProposal: Omit<CompoundAiIntervention, 'id' | 'applied' | 'triggeredBy' | 'createdAt'> | null;
    }>('/api/compound-plan/ai-advisor', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  bulkSetCopyRulesStatus(status: 'active' | 'paused', ruleIds?: string[]) {
    return request<{
      updatedCount: number;
      rules: CopyRule[];
      session: WalletSessionState;
    }>('/api/copy/rules/bulk-status', {
      method: 'POST',
      body: JSON.stringify({ status, ruleIds }),
    });
  },

  // ==================== MULTI-AI PARALLEL COUNCIL (v3.0.0) ====================
  getAiAgents() {
    return request<{
      agents: AiAgentConfig[];
      realAiReady: boolean;
      activeRealAgentsCount: number;
      canManageAi?: boolean;
      rolePresets: Array<{
        role: AiAgentRole;
        nameFa: string;
        nameEn: string;
        roleTitleFa: string;
        roleTitleEn: string;
        defaultScopes: AiAgentScope[];
        defaultWeight: number;
        defaultPromptFa: string;
        defaultPromptEn: string;
      }>;
      providers: Record<
        string,
        { label: string; defaultBaseUrl: string; defaultModel: string; models: string[] }
      >;
    }>('/api/ai/agents');
  },

  saveAiAgent(payload: Partial<AiAgentConfig>) {
    return request<{
      agent: AiAgentConfig;
      agents: AiAgentConfig[];
      realAiReady: boolean;
      activeRealAgentsCount: number;
    }>('/api/ai/agents', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  patchAiAgent(agentId: string, patch: Partial<AiAgentConfig>) {
    return request<{
      agent: AiAgentConfig;
      agents: AiAgentConfig[];
      realAiReady: boolean;
      activeRealAgentsCount: number;
    }>(`/api/ai/agents/${encodeURIComponent(agentId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  deleteAiAgent(agentId: string) {
    return request<{
      ok: boolean;
      agents: AiAgentConfig[];
      realAiReady: boolean;
      activeRealAgentsCount: number;
    }>(`/api/ai/agents/${encodeURIComponent(agentId)}`, {
      method: 'DELETE',
    });
  },

  testAiAgent(agentId: string) {
    return request<{
      ok: boolean;
      latencyMs: number;
      replyPreview?: string;
      error?: string;
      agent?: AiAgentConfig;
      agents: AiAgentConfig[];
    }>(`/api/ai/agents/${encodeURIComponent(agentId)}/test`, {
      method: 'POST',
    });
  },

  runAiCouncil(payload: {
    scope?: AiAgentScope;
    question?: string;
    agentIds?: string[];
    context?: Record<string, unknown>;
  }) {
    return request<{ decision: AiCouncilDecision }>('/api/ai/council/run', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // ==================== UNIFIED ANTI-SCAM SHIELD (v3.0.0) ====================
  getAntiScamRules() {
    return request<{ rules: AntiScamAutoRules }>('/api/security/rules');
  },

  updateAntiScamRules(patch: Partial<AntiScamAutoRules>) {
    return request<{ rules: AntiScamAutoRules }>('/api/security/rules', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  runAntiScamCouncilAudit(payload: {
    targetType?: 'auto' | 'token' | 'trader';
    chain?: ChainId;
    query: string;
    symbol?: string;
  }) {
    return request<{
      targetType: 'token' | 'trader';
      chain: ChainId;
      safetyScore: number;
      verdict: 'safe' | 'caution' | 'danger';
      riskSignals: string[];
      report?: TokenSecurityReport;
      trader?: SmartTrader;
      executionSource: AiExecutionSource;
      councilDecision: AiCouncilDecision;
    }>('/api/security/council-audit', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // ==================== PRO QUANT DESK, NEW STRATEGIES & PERP DEX (v4.0.0) ====================
  getQuantStrategies() {
    return request<{ strategies: QuantStrategyMeta[] }>('/api/quant/strategies');
  },

  getQuantMarkets(refresh = false) {
    return request<{
      count: number;
      markets: QuantMarketTicker[];
      perpProviders: Array<{ id: string; name: string; feeBps: number; nonCustodial: boolean }>;
    }>(`/api/quant/markets${refresh ? '?refresh=1' : ''}`);
  },

  getQuantOverview(params: {
    symbol: string;
    timeframe: QuantTimeframe;
    strategy: QuantStrategyKey;
    leverage?: number;
  }) {
    const q = new URLSearchParams({
      symbol: params.symbol,
      timeframe: params.timeframe,
      strategy: params.strategy,
      leverage: String(params.leverage ?? 5),
    });
    return request<QuantDeskOverviewPayload>(`/api/quant/overview?${q.toString()}`);
  },

  getLiveQuantSignals(params?: { timeframe?: QuantTimeframe; strategy?: QuantStrategyKey | 'ALL' }) {
    const q = new URLSearchParams();
    if (params?.timeframe) q.set('timeframe', params.timeframe);
    if (params?.strategy) q.set('strategy', params.strategy);
    return request<{ count: number; signals: ExecutableQuantSignal[] }>(`/api/quant/signals/live?${q.toString()}`);
  },

  runQuantBacktest(payload: {
    strategyKey?: QuantStrategyKey;
    compareAll?: boolean;
    symbol: string;
    timeframe: QuantTimeframe;
    bars?: number;
    initialCapitalUsd?: number;
    riskPerTradePct?: number;
    leverage?: number;
    directionMode?: 'BOTH' | 'LONG_ONLY' | 'SHORT_ONLY';
    strategyParams?: QuantStrategyParams;
  }) {
    return request<{
      source: string;
      result?: QuantBacktestResult;
      leaderboard?: Array<{
        strategyKey: QuantStrategyKey;
        code: string;
        nameEn: string;
        nameFa: string;
        accentHex: string;
        netPnlUsd: number;
        totalReturnPct: number;
        winRatePct: number;
        profitFactor: number;
        sharpeRatio: number;
        maxDrawdownPct: number;
        totalTrades: number;
        tp1HitRatePct: number;
      }>;
    }>('/api/quant/backtest', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getQuantPerpPositions() {
    return request<{
      vaultFreeUsd: number;
      openCount: number;
      openPositions: QuantPerpPosition[];
      closedPositions: QuantPerpPosition[];
    }>('/api/quant/positions');
  },

  placeQuantPerpOrder(payload: {
    symbol: string;
    direction: QuantDirection;
    provider?: 'HYPERLIQUID' | 'BITUNIX' | 'PAPER_QUANT';
    strategyKey?: QuantStrategyKey | 'manual_desk';
    marginUsd: number;
    leverage: number;
    stopLoss?: number;
    tp1?: number;
    tp2?: number;
    tp3?: number;
    slPct?: number;
    tp1Pct?: number;
  }) {
    return request<{
      position: QuantPerpPosition;
      vaultFreeUsd: number;
    }>('/api/quant/order', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  closeQuantPerpPosition(positionId: string) {
    return request<{
      settledPnlUsd: number;
      returnedToVaultUsd: number;
      vaultFreeUsd: number;
    }>(`/api/quant/positions/${encodeURIComponent(positionId)}/close`, {
      method: 'POST',
    });
  },

  // --- Unified Pro Suite (Pine v6 IDE, TradingView Webhooks/Alerts, CEX/Perp Connectors, Sniper, MyAI, Treasury) ---
  getProIdeSamples() {
    return request<{
      ok: boolean;
      samples: Array<{
        id: string;
        nameFa: string;
        nameEn: string;
        descriptionFa: string;
        descriptionEn: string;
        language: 'pine' | 'python' | 'visual';
        category: string;
        code: string;
      }>;
      indicatorsCatalog: Array<{
        id: string;
        name: string;
        nameFa: string;
        category: string;
        overlay: boolean;
      }>;
      saved: Array<{
        id: string;
        name: string;
        description: string;
        language: 'pine' | 'python' | 'visual';
        code: string;
        timeframe: string;
        symbol: string;
        is_active_bot: number;
        updated_at: string;
      }>;
    }>('/api/pro/ide/samples');
  },

  evaluateProScript(payload: {
    language: 'pine' | 'python' | 'visual';
    code: string;
    symbol: string;
    timeframe: QuantTimeframe;
    initialCapitalUsd?: number;
    leverage?: number;
  }) {
    return request<{
      ok: boolean;
      symbol: string;
      timeframe: QuantTimeframe;
      candles: QuantCandle[];
      eval: {
        valid: boolean;
        errors: string[];
        title: string;
        overlay: boolean;
        plots: Array<{
          id: string;
          title: string;
          color: string;
          lineWidth: number;
          style?: string;
          pane?: 'main' | 'sub';
          values: Array<{ time: number; value: number }>;
        }>;
        hlines: Array<{ price: number; title: string; color: string; pane?: 'main' | 'sub' }>;
        markers: Array<{
          time: number;
          position: 'aboveBar' | 'belowBar';
          color: string;
          shape: 'arrowUp' | 'arrowDown' | 'circle';
          text: string;
        }>;
        boxes?: Array<{
          id: string;
          leftTime: number;
          rightTime: number;
          top: number;
          bottom: number;
          bgColor: string;
          borderColor: string;
          text?: string;
        }>;
        tables?: Array<{
          id: string;
          position: string;
          rows: number;
          columns: number;
          cells: Array<{ row: number; col: number; text: string; textColor?: string; bgColor?: string }>;
        }>;
        logs?: Array<{ time: number; level: 'info' | 'warn' | 'error'; message: string }>;
        inputs?: Array<{ name: string; title: string; type: string; defval: string | number | boolean }>;
      };
      backtest: {
        initialCapitalUsd: number;
        finalEquityUsd: number;
        netPnlUsd: number;
        netReturnPct: number;
        totalTrades: number;
        winRatePct: number;
        profitFactor: number;
        maxDrawdownPct: number;
        equityCurve: Array<{ timestamp: number; equityUsd: number }>;
        trades: Array<{
          id: number;
          direction: 'LONG' | 'SHORT';
          entryPrice: number;
          exitPrice: number;
          netPnlUsd: number;
          pnlPct: number;
          reason: string;
        }>;
      } | null;
    }>('/api/pro/ide/evaluate', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  saveProScript(payload: {
    id?: string;
    name: string;
    description?: string;
    language: 'pine' | 'python' | 'visual';
    code: string;
    timeframe: string;
    symbol: string;
    activateOnBot?: boolean;
  }) {
    return request<{ ok: boolean; strategy: Record<string, unknown> }>('/api/pro/ide/save', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteProScript(id: string) {
    return request<{ ok: boolean }>(`/api/pro/ide/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  getProWebhooksOverview() {
    return request<{
      ok: boolean;
      webhookPath: string;
      secret: string;
      executionMode: string;
      defaultMarginUsd: number;
      defaultLeverage: number;
      templates: Array<{
        id: string;
        nameFa: string;
        nameEn: string;
        category: string;
        defaultDirection: string;
        descriptionFa: string;
      }>;
      alerts: Array<{
        id: string;
        name: string;
        symbol: string;
        timeframe: string;
        indicator_id: string;
        auto_trade: number;
        margin_usd: number;
        leverage: number;
        trigger_count: number;
        last_reason: string;
        created_at: string;
      }>;
      recentSignals: Array<{
        id: string;
        symbol: string;
        direction: string;
        timeframe: string;
        entry_price: string;
        stop_loss: string;
        tp1: string;
        executed_position_id: string | null;
        created_at: string;
      }>;
    }>('/api/pro/webhooks/overview');
  },

  createProTvAlert(payload: {
    symbol: string;
    timeframe: QuantTimeframe;
    indicatorId: string;
    autoTrade: boolean;
    marginUsd: number;
    leverage: number;
  }) {
    return request<{
      ok: boolean;
      alert: Record<string, unknown>;
      immediateEvaluation: { triggered: boolean; direction: string; reasonFa: string; indicatorValue: string };
    }>('/api/pro/webhooks/alerts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteProTvAlert(id: string) {
    return request<{ ok: boolean }>(`/api/pro/webhooks/alerts/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  parseAndTestWebhookSignal(payload: { rawSignal: string; executeNow?: boolean; marginUsd?: number }) {
    return request<{
      ok: boolean;
      signal: Record<string, unknown>;
      formatted: string;
      executedPositionId: string | null;
    }>('/api/pro/webhooks/parse-and-test', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getProExchanges() {
    return request<{
      ok: boolean;
      supportedProviders: Array<{
        id: string;
        name: string;
        modeFa: string;
        modeEn: string;
        requiresSecret: boolean;
      }>;
      connections: Array<{
        id: string;
        provider: string;
        label: string;
        api_key_masked: string;
        proxy_url: string | null;
        is_active: number;
        last_status: string;
        tested_at: string;
      }>;
    }>('/api/pro/exchanges');
  },

  connectProExchange(payload: {
    provider: string;
    label: string;
    apiKey?: string;
    apiSecret?: string;
    proxyUrl?: string;
  }) {
    return request<{ ok: boolean; connection: Record<string, unknown> }>('/api/pro/exchanges', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteProExchange(id: string) {
    return request<{ ok: boolean }>(`/api/pro/exchanges/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  getProSniper() {
    return request<{
      ok: boolean;
      config: {
        enabled: boolean;
        mode: string;
        networks: string[];
        maxPairAgeMinutes: number;
        minLiquidityUsd: number;
        minSafetyScore: number;
        buyAmountUsd: number;
        slippagePct: number;
        tp1Pct: number;
        tp2Pct: number;
        slPct: number;
        trailingStop: boolean;
        requireSocials: boolean;
        snipesExecuted: number;
      };
      candidates: Array<{
        id: string;
        chain: ChainId;
        symbol: string;
        name: string;
        tokenAddress: string;
        ageMinutes: number;
        priceUsd: number;
        liquidityUsd: number;
        volume5mUsd: number;
        buySellRatio: number;
        change5mPct: number;
        safetyScore: number;
        honeypot: boolean;
        mintRenounced: boolean;
        lpBurnedPct: number;
      }>;
    }>('/api/pro/sniper');
  },

  saveProSniperConfig(payload: Record<string, unknown>) {
    return request<{ ok: boolean; config: Record<string, unknown> }>('/api/pro/sniper/config', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getPersonalMyAi() {
    return request<{
      ok: boolean;
      agentName: string;
      isActive: boolean;
      rules: {
        style: string;
        timeframe: string;
        directionMode: string;
        riskMode: string;
        slAtrMult: number;
        stopLossPct: number;
        takeProfitPct: number;
        tpClosePcts: number[];
        symbols: string[];
        quantEngine: string;
        maxLeverage: number;
      };
      history: Array<{ role: 'user' | 'assistant'; content: string; ts: string }>;
    }>('/api/pro/my-ai');
  },

  trainPersonalMyAi(payload: {
    instruction?: string;
    agentName?: string;
    isActive?: boolean;
    patchRules?: Record<string, unknown>;
  }) {
    return request<{
      ok: boolean;
      reply: string;
      agentName: string;
      isActive: boolean;
      rules: {
        style: string;
        timeframe: string;
        directionMode: string;
        riskMode: string;
        slAtrMult: number;
        stopLossPct: number;
        takeProfitPct: number;
        tpClosePcts: number[];
        symbols: string[];
        quantEngine: string;
        maxLeverage: number;
      };
      history: Array<{ role: 'user' | 'assistant'; content: string; ts: string }>;
    }>('/api/pro/my-ai/train', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};
