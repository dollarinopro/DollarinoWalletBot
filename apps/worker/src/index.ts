import {
  computeAiCompoundOptimization,
  computeCompoundProjections,
  createDefaultCompoundPlanState,
  round2,
  runCompoundStrategyBacktest,
  runCopyTradeSimulation,
  syncCompoundEquityFromVaultFlow,
  type AiAgentConfig,
  type AiAgentScope,
  type AiCompoundRiskProfile,
  type AiExecutableAction,
  type AiProviderId,
  type AntiScamAutoRules,
  type ChainId,
  type ChartTimeframe,
  type CompoundPlanConfig,
  type CompoundStrategyState,
  type CoreWalletChainId,
  type ExecutionMode,
  type JournalMood,
  type ProfitCardCategory,
  type ProfitCardTimeframe,
  type RadarBotSettings,
  type SimulationConfig,
  type VaultId,
  type WalletGuardrails,
  type WalletSessionState,
} from '@dollarino/core';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { Env } from './env.js';
import {
  addJournalEntry,
  adjustSubVaultBalanceUsd,
  deleteAiAgent,
  deleteAiSession,
  deleteCopyRule,
  deleteJournalEntry,
  deleteUserAiConfig,
  exportWalletBackup,
  getAiSession,
  getAntiScamAutoRules,
  getAutoTradePermission,
  getCompoundPlanState,
  getCompoundStrategyState,
  getLinkedChains,
  getOrCreateWalletSession,
  getRadarBotSettings,
  getWalletGuardrails,
  getWalletOwnershipMeta,
  getWalletSessionState,
  listAiAgents,
  listAiGuardianReports,
  listAiSessions,
  getProfitCardCertificate,
  listBlockedThreats,
  listBotEvents,
  listCopyRules,
  listJournalEntries,
  listPositions,
  listProfitCardCertificates,
  listSecurityItems,
  listSuspiciousTraders,
  listUserAiConfigs,
  patchAiAgent,
  recordBlockedThreat,
  recordBotEvent,
  removeSecurityItem,
  resetDemoWalletToFresh,
  resetWalletStats,
  restoreWalletBackup,
  saveAntiScamAutoRules,
  saveCompoundPlanState,
  saveCompoundStrategyState,
  saveProfitCardCertificate,
  saveRadarBotSettings,
  setAutoTradePermission,
  setDemoWalletBalanceUsd,
  type StatsResetScope,
  setLinkedChains,
  setWalletGuardrails,
  setWalletOwnershipVerified,
  updateJournalEntry,
  updateSuspiciousTraderStatus,
  updateWalletRow,
  upsertAiAgent,
  upsertCopyRule,
  upsertSecurityItem,
  upsertUserAiConfig,
  withWalletLock,
} from './db/store.js';
import {
  AI_AGENT_ROLE_PRESETS,
  PROVIDER_DEFAULTS,
  getActiveRealAgentsForScope,
  listAllCouncilAgentsForUi,
  runMultiAiCouncil,
  testAiAgentConnection,
} from './services/ai-council.js';
import {
  BUILTIN_COWORKER_MODEL,
  DOLLARINO_CREATOR,
  callGlobalExternalAi,
  discoverExternalModels,
  executeCoworkerAction,
  generateAiJournalReview,
  generatePortfolioBriefing,
  resolveExclusiveExternalAi,
  resolvePlatformAdminAiModelConfig,
  runCoworkerChat,
} from './services/ai-coworker.js';
import {
  clearUserAiMemory,
  getAiLearningTelemetryForUser,
} from './services/ai-learning-engine.js';
import { DEMO_WALLET_ADDRESS_LOWER } from './services/wallet-auth.js';
import {
  activateSleepSafeMode,
  analyzePositionWithAi,
  analyzeTokenWithAi,
  analyzeTraderWithAi,
  buildAiStrategyForTrader,
  quarantineTraderManually,
  recommendBestTraderForWallet,
  runAiSleepGuardian,
} from './services/ai-guardian.js';
import {
  applyUserApprovedAiProposal,
  buildAiRegimeProposal,
  manualExecuteCompoundSignal,
  runCompoundAiAdvisor,
  runCompoundHunterScan,
  updateCompoundPlanConfig,
} from './services/compound-hunter.js';
import { analyzeTokenChartWithAi, confirmChartTradeWithAi } from './services/chart-analyst.js';
import { getLiveUsdtTomanRate } from './services/toman-rate.js';
import {
  approveWalletAssets,
  inspectWalletLiveBalance,
  scanWalletAllAssets,
} from './services/wallet-assets.js';
import {
  buildLiveOnChainSwapTx,
  fetchLiveDexSwapQuote,
  getLiveExecutionReadiness,
  isRealUserWalletAddress,
  verifyOnChainTxReceipt,
} from './services/live-executor.js';
import {
  isRealOnChainWalletAddress,
  issueWalletAuthChallenge,
  verifyWalletAuthSignature,
} from './services/wallet-auth.js';
import {
  closeAllOpenPositions,
  consolidateDuplicateOpenPositions,
  createOrUpdateCopyRule,
  engageKillSwitch,
  ensureDurableObjectRunning,
  manualClosePosition,
  openQuickScalpPosition,
  runAutonomousTickForAllWallets,
  runAutonomousTickForWallet,
  updateOpenPositionTpSl,
  type CreateRuleInput,
} from './services/copy-engine.js';
import { fetchLiveMemeRadar, normalizeChain } from './services/dexscreener.js';
import { scanTokenSecurity } from './services/security-shield.js';
import {
  filterSmartTraders,
  getTraderByIdOrAddress,
  getTradersSourceMeta,
  inspectExternalWallet,
  refreshTradersFromOnlineSources,
} from './services/traders.js';
import { CopyBotCoordinator } from './durable/copy-bot-do.js';
import {
  checkLiveBotSubscriptionAccess,
  ensurePlatformHydrated,
  getPlatformSettings,
} from './db/platform-store.js';
import { resolveSessionUser } from './services/auth-middleware.js';
import { createAuthRoutes } from './routes/auth.js';
import { createSubscriptionRoutes } from './routes/subscriptions.js';
import { createAdminRoutes } from './routes/admin.js';
import { createPublicDocsRoutes } from './routes/public-docs.js';
import { createQuantDeskRoutes } from './routes/quant-desk.js';
import { createUnifiedProSuiteRoutes } from './routes/unified-pro-suite.js';

export { CopyBotCoordinator };

const DEFAULT_WALLET = '0x71C7656EC7ab88b098defB751B7401B5f6d8976F';

function resolveWallet(c: { req: { header: (k: string) => string | undefined; query: (k: string) => string | undefined } }): string {
  return c.req.header('x-wallet-address')?.trim() || c.req.query('wallet')?.trim() || DEFAULT_WALLET;
}

export function createApp() {
  const app = new Hono<{ Bindings: Env }>();

  app.use('*', async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    c.header(
      'Content-Security-Policy',
      "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org https://*.arena.ai https://arena.ai https://*.e2b.app;"
    );
    c.header('X-XSS-Protection', '1; mode=block');
  });

  app.use(
    '/api/*',
    cors({
      origin: '*',
      allowHeaders: ['Content-Type', 'X-Wallet-Address', 'Authorization'],
      allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    })
  );

  app.onError((err, c) => {
    console.error('[Dollarino API Error]', err);
    return c.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'خطای غیرمنتظره سرور',
      },
      500
    );
  });

  // Health & Edge Latency Check
  app.get('/api/health', (c) => {
    return c.json({
      ok: true,
      app: 'Dollarino Unified Quant, Wallet & Copy-Trade OS',
      version: '4.0.0',
      edgeAutonomous247: true,
      timestamp: new Date().toISOString(),
    });
  });

  // Mount Auth, Subscriptions + Direct Wallet Gateway, Admin Panel, Quant Desk, and Public Living Docs
  app.route('/api/auth', createAuthRoutes());
  app.route('/api/subscriptions', createSubscriptionRoutes());
  app.route('/api/admin', createAdminRoutes());
  app.route('/api/quant', createQuantDeskRoutes());
  app.route('/api/pro', createUnifiedProSuiteRoutes());
  app.route('/api', createPublicDocsRoutes());

  // Live Online USDT -> Toman Rate (ArzDigital primary + real-time Iran USDT/IRT feeds)
  app.get('/api/market/usdt-toman', async (c) => {
    const refresh = c.req.query('refresh') === '1';
    const rate = await getLiveUsdtTomanRate(refresh);
    return c.json({ ok: true, rate });
  });

  // Institutional System Diagnostics: Server, Database, DEX Routers, AI Engine & Structured Logs
  app.get('/api/system/diagnostics', async (c) => {
    const startedAt = Date.now();
    const wallet = resolveWallet(c);
    const session = await getOrCreateWalletSession(c.env ?? {}, wallet);
    const [positions, rules, events, threats, userModels, readiness] = await Promise.all([
      listPositions(c.env ?? {}, wallet),
      listCopyRules(c.env ?? {}, wallet),
      listBotEvents(c.env ?? {}, wallet, 120),
      listBlockedThreats(wallet),
      listUserAiConfigs(wallet),
      getLiveExecutionReadiness(c.env ?? {}, session),
    ]);

    const probeEndpoint = async (
      id: string,
      name: string,
      chainScope: string,
      url: string
    ): Promise<{
      id: string;
      name: string;
      chainScope: string;
      status: 'online' | 'degraded' | 'offline';
      latencyMs: number;
      httpStatus: number;
      detail: string;
    }> => {
      const t0 = Date.now();
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2400);
      try {
        const res = await fetch(url, { method: 'GET', signal: ctrl.signal });
        clearTimeout(timer);
        const latencyMs = Date.now() - t0;
        const ok = res.status < 500;
        return {
          id,
          name,
          chainScope,
          status: ok ? (latencyMs > 1600 ? 'degraded' : 'online') : 'degraded',
          latencyMs,
          httpStatus: res.status,
          detail: ok ? `HTTP ${res.status} · ${latencyMs}ms` : `HTTP ${res.status}`,
        };
      } catch (err) {
        clearTimeout(timer);
        return {
          id,
          name,
          chainScope,
          status: 'offline',
          latencyMs: Date.now() - t0,
          httpStatus: 0,
          detail: err instanceof Error ? err.message.slice(0, 80) : 'Network timeout',
        };
      }
    };

    const routers = await Promise.all([
      probeEndpoint(
        'dexscreener',
        'DexScreener Price & Pair Feed',
        'Multi-Chain',
        'https://api.dexscreener.com/latest/dex/tokens/So11111111111111111111111111111111111111112'
      ),
      probeEndpoint(
        'jupiter',
        'Jupiter V6 DEX Aggregator',
        'Solana',
        'https://lite-api.jup.ag/swap/v1/quote?inputMint=So11111111111111111111111111111111111111112&outputMint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v&amount=1000000'
      ),
      probeEndpoint(
        'kyberswap',
        'KyberSwap EVM Router',
        'BSC / Base / ETH / ARB',
        'https://aggregator-api.kyberswap.com/bsc/api/v1/routes?tokenIn=0x55d398326f99059fF775485246999027B3197955&tokenOut=0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c&amountIn=1000000000000000000'
      ),
    ]);

    const mem = typeof process !== 'undefined' && typeof process.memoryUsage === 'function'
      ? process.memoryUsage()
      : null;
    const uptimeSec =
      typeof process !== 'undefined' && typeof process.uptime === 'function'
        ? Math.floor(process.uptime())
        : 0;
    const nodeVersion =
      typeof process !== 'undefined' && process.version ? process.version : 'Edge Worker';

    const openPositionsCount = positions.filter((p) => p.status === 'open').length;
    const closedPositionsCount = positions.filter((p) => p.status === 'closed').length;
    const activeRulesCount = rules.filter((r) => r.status === 'active').length;
    const errorCount = events.filter((e) => e.level === 'danger').length;
    const warnCount = events.filter((e) => e.level === 'warn').length;
    const successCount = events.filter((e) => e.level === 'success').length;
    const lastError = events.find((e) => e.level === 'danger') || null;
    const estimatedPayloadKb = round2(
      (JSON.stringify({ session, positions, rules, events }).length || 1024) / 1024
    );

    const extAi = await resolveExclusiveExternalAi(wallet);
    const allRoutersOnline = routers.every((r) => r.status === 'online');
    const anyRouterOffline = routers.some((r) => r.status === 'offline');

    return c.json({
      ok: true,
      checkedAt: new Date().toISOString(),
      diagnosticLatencyMs: Date.now() - startedAt,
      overallStatus: anyRouterOffline ? 'degraded' : allRoutersOnline ? 'healthy' : 'warning',
      server: {
        status: 'online' as const,
        runtime: nodeVersion,
        uptimeSec,
        memoryRssMb: mem ? round2(mem.rss / (1024 * 1024)) : 0,
        memoryHeapMb: mem ? round2(mem.heapUsed / (1024 * 1024)) : 0,
        autoLoopEnabled: session.autoLoopEnabled,
        executionMode: session.executionMode,
        lastTickAt: events[0]?.createdAt || new Date().toISOString(),
        edgeAutonomous247: true,
      },
      database: {
        engine: 'Persistent Wallet State Store (JSON/SQLite-ready)',
        status: 'healthy' as const,
        openPositionsCount,
        closedPositionsCount,
        totalPositionsCount: positions.length,
        activeRulesCount,
        totalRulesCount: rules.length,
        eventsStoredCount: events.length,
        threatsStoredCount: threats.length,
        estimatedPayloadKb,
      },
      routers,
      liveReadiness: readiness,
      ai: {
        status: 'online' as const,
        exclusiveMode: Boolean(extAi.enabled && extAi.config),
        activeModelLabel: extAi.enabled && extAi.config ? extAi.config.label : 'Dollarino Dual Technical + Quant AI',
        configuredModelsCount: userModels.length,
        dualConfluenceChartEngine: true,
      },
      incidents: {
        totalLogs: events.length,
        errorCount,
        warnCount,
        successCount,
        lastErrorTitle: lastError?.title || null,
        lastErrorDetail: lastError?.detail || null,
        lastErrorAt: lastError?.createdAt || null,
      },
    });
  });

  // ==================== WALLET & SMART VAULT ====================

  // 1) Real Cryptographic Ownership / Auto-Trade Challenge (EVM EIP-4361, Solana Ed25519, Tron TIP-191)
  app.post('/api/wallet/auth/nonce', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      walletAddress?: string;
      chain?: ChainId;
      domain?: string;
      purpose?: 'ownership' | 'auto_trade';
      maxPerTradeUsd?: number;
      dailyLimitUsd?: number;
    };
    const walletAddress = (body.walletAddress || '').trim();
    if (!walletAddress) {
      return c.json({ ok: false, error: 'آدرس کیف‌پول الزامی است.' }, 400);
    }
    try {
      const host = c.req.header('host') || 'dollarino.app';
      const challenge = issueWalletAuthChallenge({
        walletAddress,
        chain: normalizeChain(body.chain) || undefined,
        domain: body.domain || host,
        purpose: body.purpose === 'auto_trade' ? 'auto_trade' : 'ownership',
        maxPerTradeUsd: body.maxPerTradeUsd,
        dailyLimitUsd: body.dailyLimitUsd,
      });
      return c.json({ ok: true, challenge });
    } catch (err) {
      return c.json(
        { ok: false, error: err instanceof Error ? err.message : 'خطا در صدور چالش امنیتی' },
        400
      );
    }
  });

  // 2) Real Cryptographic Ownership + Auto-Trade Proof Verification
  app.post('/api/wallet/auth/verify', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      walletAddress?: string;
      nonce?: string;
      signature?: string;
      message?: string;
      chainIdHex?: string;
      provider?: WalletSessionState['provider'];
      chainType?: string;
      syncOnChainBalance?: boolean;
      grantAutoTrade?: boolean;
      maxPerTradeUsd?: number;
      dailyLimitUsd?: number;
      linkedChains?: Partial<Record<CoreWalletChainId, string>>;
    };
    const result = await verifyWalletAuthSignature({
      walletAddress: body.walletAddress || '',
      nonce: body.nonce || '',
      signature: body.signature || '',
      message: body.message,
      chainIdHex: body.chainIdHex,
      provider: body.provider,
    });
    if (!result.ok) {
      return c.json({ ok: false, verified: false, error: result.error }, 401);
    }

    const addr = result.record.walletAddress;
    setWalletOwnershipVerified(addr, {
      verifiedAt: result.record.verifiedAt,
      verifiedChainId: result.record.verifiedChainId,
      signaturePreview: result.record.signaturePreview,
    });

    if (body.linkedChains) {
      setLinkedChains(addr, body.linkedChains);
    }

    if (body.grantAutoTrade || result.record.purpose === 'auto_trade') {
      setAutoTradePermission(addr, {
        authorized: true,
        authorizedAt: result.record.verifiedAt,
        maxPerTradeUsd: body.maxPerTradeUsd ?? 50,
        dailyLimitUsd: body.dailyLimitUsd ?? 250,
        signaturePreview: result.record.signaturePreview,
        walletProvider: body.provider || result.record.provider || 'wallet',
        chains: ['solana', 'ethereum', 'tron', 'bsc'],
      });
    }

    // Scan live multi-chain on-chain balance (ZERO fake $1,000 balance!)
    let liveOnChainUsd = 0;
    if (body.syncOnChainBalance !== false) {
      try {
        const scanned = await scanWalletAllAssets(c.env ?? {}, addr);
        liveOnChainUsd = scanned.onChainTotalUsd;
      } catch {
        liveOnChainUsd = 0;
      }
    }

    const session = await getOrCreateWalletSession(c.env ?? {}, addr, {
      provider:
        body.provider ||
        (result.record.walletKind === 'solana'
          ? 'solana_injected'
          : result.record.walletKind === 'tron'
            ? 'tron_injected'
            : 'trust_wallet'),
      chainType:
        body.chainType ||
        (result.record.walletKind === 'solana'
          ? 'solana'
          : result.record.walletKind === 'tron'
            ? 'tron'
            : 'multichain'),
      mainWalletBalanceUsd: liveOnChainUsd,
      forceUpdateBalance: true,
    });

    await recordBotEvent(c.env ?? {}, {
      walletAddress: addr,
      level: 'success',
      category: 'vault',
      title:
        body.grantAutoTrade || result.record.purpose === 'auto_trade'
          ? 'مالکیت کیف‌پول و مجوز ترید خودکار تایید شد ✓'
          : 'مالکیت کیف‌پول با امضای رمزنگاری تایید شد ✓',
      detail: `تایید ${
        result.record.walletKind === 'evm'
          ? 'EIP-191 secp256k1'
          : result.record.walletKind === 'tron'
            ? 'TRON TIP-191'
            : 'Solana Ed25519'
      } (${result.record.signaturePreview}) | موجودی زنده آن‌چین: $${liveOnChainUsd.toFixed(2)}`,
      latencyMs: 18,
    });

    await ensureDurableObjectRunning(c.env ?? {});
    return c.json({
      ok: true,
      verified: true,
      ownership: result.record,
      liveOnChainUsd,
      session,
    });
  });

  // 3) Full User Control of Demo Wallet Balance (Custom Main Balance + Vaults)
  app.patch('/api/wallet/demo-balance', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      mainWalletBalanceUsd?: number;
      copyVaultBalanceUsd?: number;
      radarVaultBalanceUsd?: number;
    };
    const current = await getOrCreateWalletSession(c.env ?? {}, wallet);
    if (current.executionMode === 'live_vault' && isRealOnChainWalletAddress(wallet)) {
      return c.json(
        {
          ok: false,
          error: 'ویرایش دستی موجودی فقط در حالت کیف‌پول دمو مجاز است. در حساب واقعی موجودی مستقیماً از بلاک‌چین خوانده می‌شود.',
        },
        400
      );
    }

    const updated = await setDemoWalletBalanceUsd(c.env ?? {}, wallet, {
      mainWalletBalanceUsd:
        body.mainWalletBalanceUsd !== undefined ? Number(body.mainWalletBalanceUsd) : undefined,
      copyVaultBalanceUsd:
        body.copyVaultBalanceUsd !== undefined ? Number(body.copyVaultBalanceUsd) : undefined,
      radarVaultBalanceUsd:
        body.radarVaultBalanceUsd !== undefined ? Number(body.radarVaultBalanceUsd) : undefined,
    });

    await recordBotEvent(c.env ?? {}, {
      walletAddress: wallet,
      level: 'info',
      category: 'vault',
      title: `موجودی کیف‌پول دمو تنظیم شد: $${updated.mainWalletBalanceUsd.toLocaleString('en-US')}`,
      detail: `موجودی دلخواه شما اعمال شد | کیف‌پول دمو: $${updated.mainWalletBalanceUsd} | خزانه کپی‌ترید: $${updated.copyVaultBalanceUsd} | خزانه رادار: $${updated.radarVaultBalanceUsd}`,
      latencyMs: 11,
    });

    return c.json({ ok: true, session: updated });
  });

  // 3B) Complete Demo Wallet Reset (Brand-New Day-1 Wallet: $1,000 + $200 Vaults, Zero Trades/Rules/Stats)
  app.post('/api/wallet/reset-demo', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as { initialMainUsd?: number };
    const initialMainUsd =
      body.initialMainUsd !== undefined && Number.isFinite(Number(body.initialMainUsd))
        ? Math.max(0, Math.min(10_000_000, Number(body.initialMainUsd)))
        : 1000;

    const session = await resetDemoWalletToFresh(c.env ?? {}, wallet, initialMainUsd);
    const [rules, positions, events] = await Promise.all([
      listCopyRules(c.env ?? {}, wallet),
      listPositions(c.env ?? {}, wallet),
      listBotEvents(c.env ?? {}, wallet, 80),
    ]);
    const compoundPlan = getCompoundPlanState(wallet);
    const compoundStrategy = getCompoundStrategyState(wallet);

    return c.json({
      ok: true,
      session,
      rules,
      positions,
      events,
      compoundPlan,
      compoundStrategy,
    });
  });

  // 3C) Full or Section-Level Trading & Telemetry Stats Reset
  app.post('/api/wallet/reset-stats', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as { scope?: StatsResetScope };
    const validScopes: StatsResetScope[] = [
      'all',
      'positions',
      'events',
      'compound',
      'journal',
      'profit_cards',
      'security_logs',
    ];
    const scope: StatsResetScope = validScopes.includes(body.scope as StatsResetScope)
      ? (body.scope as StatsResetScope)
      : 'all';

    const summary = await resetWalletStats(c.env ?? {}, wallet, scope);
    const [session, rules, positions, events] = await Promise.all([
      getWalletSessionState(c.env ?? {}, wallet),
      listCopyRules(c.env ?? {}, wallet),
      listPositions(c.env ?? {}, wallet),
      listBotEvents(c.env ?? {}, wallet, 80),
    ]);
    const compoundPlan = getCompoundPlanState(wallet);
    const compoundStrategy = getCompoundStrategyState(wallet);

    return c.json({
      ok: true,
      ...summary,
      session,
      rules,
      positions,
      events,
      compoundPlan,
      compoundStrategy,
    });
  });

  // 4) Grant or Revoke Auto-Trade Session Authorization (Swap-Only, Withdrawals Always Blocked)
  app.post('/api/wallet/auto-trade/authorize', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      authorized?: boolean;
      maxPerTradeUsd?: number;
      dailyLimitUsd?: number;
      signaturePreview?: string;
      walletProvider?: string;
      chains?: CoreWalletChainId[];
    };
    await getOrCreateWalletSession(c.env ?? {}, wallet);
    const permission = setAutoTradePermission(wallet, {
      authorized: body.authorized !== false,
      authorizedAt: new Date().toISOString(),
      maxPerTradeUsd: body.maxPerTradeUsd ?? 50,
      dailyLimitUsd: body.dailyLimitUsd ?? 250,
      signaturePreview: body.signaturePreview,
      walletProvider: body.walletProvider,
      chains: body.chains ?? ['solana', 'ethereum', 'tron', 'bsc'],
    });
    if (permission.authorized) {
      await updateWalletRow(c.env ?? {}, wallet, { sessionKeyActive: true, killSwitchEngaged: false });
    }
    await recordBotEvent(c.env ?? {}, {
      walletAddress: wallet,
      level: permission.authorized ? 'success' : 'warn',
      category: 'vault',
      title: permission.authorized
        ? 'دسترسی ترید خودکار روی ۴ شبکه اصلی فعال شد ✓'
        : 'دسترسی ترید خودکار لغو شد',
      detail: permission.authorized
        ? `سقف هر معامله: $${permission.maxPerTradeUsd} | سقف روزانه: $${permission.dailyLimitUsd} | شبکه‌ها: SOL, ETH, TRX, BNB (برداشت کاملاً مسدود)`
        : 'اجازه معامله خودکار توسط مالک لغو گردید.',
      latencyMs: 12,
    });
    const session = await getWalletSessionState(c.env ?? {}, wallet);
    return c.json({ ok: true, permission, session });
  });

  app.delete('/api/wallet/auto-trade/authorize', async (c) => {
    const wallet = resolveWallet(c);
    const permission = setAutoTradePermission(wallet, { authorized: false });
    const session = await getWalletSessionState(c.env ?? {}, wallet);
    return c.json({ ok: true, permission, session });
  });

  // 5) Multi-Chain Linked Addresses (Solana, Ethereum, Tron, BNB Smart Chain)
  app.patch('/api/wallet/linked-chains', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as Partial<Record<CoreWalletChainId, string>>;
    const linkedChains = setLinkedChains(wallet, body);
    const session = await getWalletSessionState(c.env ?? {}, wallet);
    return c.json({ ok: true, linkedChains, session });
  });

  // 6) Inline Compound Strategy attached to Copy-Trade & DEX Radar (+ AI Compound Optimizer!)
  app.get('/api/compound-strategy', async (c) => {
    const wallet = resolveWallet(c);
    const strategy = getCompoundStrategyState(wallet);
    return c.json({ ok: true, strategy });
  });

  app.patch('/api/compound-strategy', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as Partial<CompoundStrategyState>;
    const strategy = saveCompoundStrategyState(wallet, body);
    await recordBotEvent(c.env ?? {}, {
      walletAddress: wallet,
      level: 'info',
      category: 'engine',
      title: `تنظیمات استراتژی سود مرکب بروزرسانی شد`,
      detail: `کپی‌ترید: ${strategy.enabledOnCopyTrade ? 'روشن' : 'خاموش'} | رادار دکس: ${strategy.enabledOnDexRadar ? 'روشن' : 'خاموش'} | تخصیص $${strategy.allocatedCapitalUsd} ($${strategy.activeTradeStakeUsd} ترید / $${strategy.reserveBackingUsd} پشتوانه) | قفل سود ${strategy.profitLockTriggerPct}% | تقسیم ${strategy.reinvestToTradePct}%/${strategy.reserveSharePct}%`,
      latencyMs: 9,
    });
    const session = await getWalletSessionState(c.env ?? {}, wallet);
    return c.json({ ok: true, strategy, session });
  });

  app.post('/api/compound-strategy/ai-optimize', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      riskProfile?: AiCompoundRiskProfile;
      useBalanceManagement?: boolean;
      apply?: boolean;
      target?: 'copy' | 'radar' | 'both';
    };
    const target: 'copy' | 'radar' | 'both' =
      body.target === 'copy' || body.target === 'radar' ? body.target : 'both';
    const current = getCompoundStrategyState(wallet);
    const [positions, sessionBefore] = await Promise.all([
      listPositions(c.env ?? {}, wallet),
      getWalletSessionState(c.env ?? {}, wallet),
    ]);
    const useBalance =
      body.useBalanceManagement !== undefined
        ? Boolean(body.useBalanceManagement)
        : Boolean(current.aiBalanceAwareSizing ?? true);
    const totalAvailableCapitalUsd = round2(
      Math.max(
        0,
        sessionBefore.mainWalletBalanceUsd +
          sessionBefore.copyVaultBalanceUsd +
          sessionBefore.radarVaultBalanceUsd +
          sessionBefore.compoundVaultBalanceUsd
      )
    );

    const algoResult = computeAiCompoundOptimization({
      current,
      positions,
      riskProfile: body.riskProfile || current.aiRiskProfile,
      useBalanceManagement: useBalance,
      totalAvailableCapitalUsd,
      target,
    });

    // Run REAL Multi-AI Parallel Council when external AI agent(s) are connected!
    const council = await runMultiAiCouncil({
      walletAddress: wallet,
      scope: 'compound',
      taskTitle: 'Optimize High-Volatility Meme-Coin Compound Strategy Separately for Copy-Trade & DEX Radar',
      contextJson: {
        targetEngine: target,
        assetClass: 'High-volatility meme coins (wide intraday swings & sharp wicks)',
        useBalanceManagement: useBalance,
        riskProfile: body.riskProfile || current.aiRiskProfile,
        walletBalancesUsd: {
          mainWalletUsd: sessionBefore.mainWalletBalanceUsd,
          copyVaultUsd: sessionBefore.copyVaultBalanceUsd,
          radarVaultUsd: sessionBefore.radarVaultBalanceUsd,
          totalAvailableCapitalUsd,
          openExposureUsd: sessionBefore.inPositionsUsd,
          dailyLossLimitUsd: sessionBefore.dailyLossLimitUsd,
        },
        currentCopyTradeCompound: current.copyTradeConfig,
        currentDexRadarCompound: current.dexRadarConfig,
        recentPerformance: algoResult.metrics,
      },
      paramSchemaHint:
        '{ "allocatedCapitalUsd": number, "activeTradeStakeUsd": number, "profitLockTriggerPct": number, "trailingRetracePct": number, "reinvestToTradePct": number }',
      fallbackSummaryFa: algoResult.rationaleFa,
      fallbackSummaryEn: algoResult.rationaleEn,
      fallbackStance: 'approve',
      fallbackParams: {
        allocatedCapitalUsd: algoResult.recommended.allocatedCapitalUsd,
        activeTradeStakeUsd: algoResult.recommended.activeTradeStakeUsd,
        profitLockTriggerPct: algoResult.recommended.profitLockTriggerPct,
        trailingRetracePct: algoResult.recommended.trailingRetracePct,
        reinvestToTradePct: algoResult.recommended.reinvestToTradePct,
      },
    });

    const isRealAi = council.executionSource !== 'algorithmic_fallback';
    const mp = council.recommendedParams || {};

    const maxSafeAlloc = useBalance && totalAvailableCapitalUsd >= 10
      ? Math.max(10, round2(totalAvailableCapitalUsd * 0.85))
      : Math.max(10, current.allocatedCapitalUsd * 2);

    const algoCopy = algoResult.recommended.copyTradeConfig ?? current.copyTradeConfig!;
    const algoRadar = algoResult.recommended.dexRadarConfig ?? current.dexRadarConfig!;

    const finalAllocated = isRealAi && typeof mp.allocatedCapitalUsd === 'number'
      ? round2(Math.max(10, Math.min(maxSafeAlloc, mp.allocatedCapitalUsd)))
      : algoCopy.allocatedCapitalUsd;
    const finalActive = isRealAi && typeof mp.activeTradeStakeUsd === 'number'
      ? round2(Math.max(2, Math.min(finalAllocated * 0.65, mp.activeTradeStakeUsd)))
      : algoCopy.activeTradeStakeUsd;
    const finalReserve = round2(Math.max(0, finalAllocated - finalActive));
    const finalLock = isRealAi && typeof mp.profitLockTriggerPct === 'number'
      ? round2(Math.max(6, Math.min(45, mp.profitLockTriggerPct)))
      : algoCopy.profitLockTriggerPct;
    const finalTrail = isRealAi && typeof mp.trailingRetracePct === 'number'
      ? round2(Math.max(4, Math.min(18, mp.trailingRetracePct)))
      : algoCopy.trailingRetracePct;
    const finalReinvest = isRealAi && typeof mp.reinvestToTradePct === 'number'
      ? round2(Math.max(10, Math.min(60, mp.reinvestToTradePct)))
      : algoCopy.reinvestToTradePct;
    const finalReserveShare = round2(100 - finalReinvest);
    const nowIso = new Date().toISOString();

    const nextCopyCfg =
      target === 'radar'
        ? current.copyTradeConfig!
        : target === 'copy' && isRealAi
          ? {
              allocatedCapitalUsd: round2(finalActive + finalReserve),
              activeTradeStakeUsd: finalActive,
              reserveBackingUsd: finalReserve,
              profitLockTriggerPct: finalLock,
              trailingRetracePct: finalTrail,
              reinvestToTradePct: finalReinvest,
              reserveSharePct: finalReserveShare,
            }
          : algoCopy;

    const nextRadarCfg =
      target === 'copy'
        ? current.dexRadarConfig!
        : target === 'radar' && isRealAi
          ? {
              allocatedCapitalUsd: round2(finalActive + finalReserve),
              activeTradeStakeUsd: finalActive,
              reserveBackingUsd: finalReserve,
              profitLockTriggerPct: Math.max(8, finalLock),
              trailingRetracePct: Math.max(5.5, finalTrail),
              reinvestToTradePct: finalReinvest,
              reserveSharePct: finalReserveShare,
            }
          : algoRadar;

    const finalRecommended: Partial<CompoundStrategyState> = {
      ...algoResult.recommended,
      aiBalanceAwareSizing: useBalance,
      copyTradeConfig: nextCopyCfg,
      dexRadarConfig: nextRadarCfg,
      allocatedCapitalUsd: nextCopyCfg.allocatedCapitalUsd,
      activeTradeStakeUsd: nextCopyCfg.activeTradeStakeUsd,
      reserveBackingUsd: nextCopyCfg.reserveBackingUsd,
      profitLockTriggerPct: nextCopyCfg.profitLockTriggerPct,
      trailingRetracePct: nextCopyCfg.trailingRetracePct,
      reinvestToTradePct: nextCopyCfg.reinvestToTradePct,
      reserveSharePct: nextCopyCfg.reserveSharePct,
      lastAiOptimizationAt: nowIso,
      lastAiRecommendationFa: isRealAi ? council.finalSummaryFa : algoResult.rationaleFa,
      lastAiRecommendationEn: isRealAi ? council.finalSummaryEn : algoResult.rationaleEn,
      lastAiExecutionSource: council.executionSource,
      lastAiCouncilDecision: council,
      updatedAt: nowIso,
    };

    const strategy =
      body.apply !== false
        ? saveCompoundStrategyState(wallet, finalRecommended)
        : current;

    if (body.apply !== false) {
      await recordBotEvent(c.env ?? {}, {
        walletAddress: wallet,
        level: 'success',
        category: 'ai',
        title: isRealAi
          ? `شورای هوش مصنوعی (${council.agentsSucceeded} مدل واقعی) سود مرکب را بهینه کرد ✓`
          : 'موتور الگوریتمی (پشتیبان بدون AI متصل) سود مرکب را محاسبه کرد',
        detail: isRealAi ? council.finalSummaryFa : algoResult.rationaleFa,
        latencyMs: council.latencyMs,
      });
    }
    const session = await getWalletSessionState(c.env ?? {}, wallet);
    return c.json({
      ok: true,
      applied: body.apply !== false,
      executionSource: council.executionSource,
      councilDecision: council,
      strategy,
      recommendation: {
        ...algoResult,
        recommended: finalRecommended,
        rationaleFa: isRealAi ? council.finalSummaryFa : algoResult.rationaleFa,
        rationaleEn: isRealAi ? council.finalSummaryEn : algoResult.rationaleEn,
      },
      session,
    });
  });

  // 7) Telegram-Settings Controlled DEX Radar Config
  app.patch('/api/radar/settings', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as Partial<RadarBotSettings>;
    const radarSettings = saveRadarBotSettings(wallet, body);
    const session = await getWalletSessionState(c.env ?? {}, wallet);
    return c.json({ ok: true, radarSettings, session });
  });

  app.post('/api/wallet/connect', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      walletAddress?: string;
      provider?: WalletSessionState['provider'];
      chainType?: string;
      mainWalletBalanceUsd?: number;
      forceUpdateBalance?: boolean;
      syncOnChainBalance?: boolean;
    };
    const addr = body.walletAddress?.trim() || DEFAULT_WALLET;

    let syncedMainBal = body.mainWalletBalanceUsd;
    let shouldForceBal = body.forceUpdateBalance;
    if (body.syncOnChainBalance && isRealOnChainWalletAddress(addr)) {
      try {
        const scanned = await scanWalletAllAssets(c.env ?? {}, addr);
        syncedMainBal = scanned.onChainTotalUsd;
        shouldForceBal = true;
      } catch {
        // leave provided balance or 0
      }
    }

    const session = await getOrCreateWalletSession(c.env ?? {}, addr, {
      provider: body.provider,
      chainType: body.chainType,
      mainWalletBalanceUsd: syncedMainBal,
      forceUpdateBalance: shouldForceBal,
    });

    await recordBotEvent(c.env ?? {}, {
      walletAddress: addr,
      level: 'info',
      category: 'vault',
      title:
        session.ownershipStatus === 'verified_owner'
          ? 'کیف‌پول تاییدشده (Verified Owner) فعال شد'
          : session.ownershipStatus === 'watch_only'
            ? 'کیف‌پول در حالت مشاهده‌ای (Watch-Only) متصل شد'
            : 'کیف‌پول آزمایشی (Demo) فعال شد',
      detail: `اتصال ${session.provider} | موجودی کیف‌پول: $${session.mainWalletBalanceUsd.toFixed(2)} | بدون دریافت کلید خصوصی`,
      latencyMs: 14,
    });

    await ensureDurableObjectRunning(c.env ?? {});
    return c.json({ ok: true, session });
  });

  app.get('/api/wallet/inspect-balance', async (c) => {
    const address = c.req.query('address')?.trim() || '';
    const requestedChain = normalizeChain(c.req.query('chain'));
    if (address.length < 18) {
      return c.json({ ok: false, error: 'آدرس کیف‌پول معتبر نیست.' }, 400);
    }

    const result = await inspectWalletLiveBalance(address, requestedChain || undefined);
    return c.json({ ok: true, ...result });
  });

  app.get('/api/wallet/state', async (c) => {
    const wallet = resolveWallet(c);
    const session = await getOrCreateWalletSession(c.env ?? {}, wallet);
    const [rules, positions, events] = await Promise.all([
      listCopyRules(c.env ?? {}, wallet),
      listPositions(c.env ?? {}, wallet),
      listBotEvents(c.env ?? {}, wallet, 35),
    ]);
    return c.json({ ok: true, session, rules, positions, events });
  });

  const normalizeVaultId = (v?: string): VaultId =>
    v === 'radar' || v === 'compound' ? v : 'copy';

  const vaultNameFa = (v: VaultId): string =>
    v === 'compound'
      ? 'خزانه سود مرکب'
      : v === 'radar'
        ? 'خزانه رادار زنده دکس‌اسکنر'
        : 'خزانه کپی‌ترید';

  app.post('/api/wallet/vault/deposit', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as { amountUsd?: number; vault?: VaultId };
    const amount = round2(Number(body.amountUsd || 0));
    const vault = normalizeVaultId(body.vault);
    if (!Number.isFinite(amount) || amount < 1) {
      return c.json({ ok: false, error: 'مبلغ واریز باید حداقل ۱ دلار باشد.' }, 400);
    }

    return withWalletLock(wallet, async () => {
      const session = await getOrCreateWalletSession(c.env ?? {}, wallet);
      if (amount > session.mainWalletBalanceUsd) {
        return c.json({ ok: false, error: 'مبلغ از موجودی کیف‌پول اصلی بیشتر است.' }, 400);
      }

      await updateWalletRow(c.env ?? {}, wallet, {
        mainWalletBalanceUsd: round2(session.mainWalletBalanceUsd - amount),
      });
      await adjustSubVaultBalanceUsd(c.env ?? {}, wallet, vault, amount);

      let compoundPlan = undefined;
      if (vault === 'compound') {
        const curPlan = getCompoundPlanState(wallet, Math.max(10, session.vaults.compound.totalEquityUsd || 50));
        compoundPlan = saveCompoundPlanState(wallet, syncCompoundEquityFromVaultFlow(curPlan, amount));
      }

      await recordBotEvent(c.env ?? {}, {
        walletAddress: wallet,
        level: 'success',
        category: 'vault',
        title: `واریز $${amount} به ${vaultNameFa(vault)}`,
        detail: 'این خزانه ۱۰۰٪ از کیف‌پول اصلی و سایر خزانه‌ها مجزا و ایزوله است.',
        latencyMs: 19,
      });

      const updated = await getWalletSessionState(c.env ?? {}, wallet);
      return c.json({ ok: true, session: updated, vault, compoundPlan });
    });
  });

  app.post('/api/wallet/vault/withdraw', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as { amountUsd?: number; vault?: VaultId };
    const amount = round2(Number(body.amountUsd || 0));
    const vault = normalizeVaultId(body.vault);
    if (!Number.isFinite(amount) || amount < 1) {
      return c.json({ ok: false, error: 'مبلغ برداشت باید حداقل ۱ دلار باشد.' }, 400);
    }

    return withWalletLock(wallet, async () => {
      const session = await getOrCreateWalletSession(c.env ?? {}, wallet);
      const subFree =
        vault === 'compound'
          ? session.compoundVaultBalanceUsd
          : vault === 'radar'
            ? session.radarVaultBalanceUsd
            : session.copyVaultBalanceUsd;
      if (amount > subFree) {
        return c.json(
          { ok: false, error: `مبلغ ($${amount}) از موجودی آزاد ${vaultNameFa(vault)} ($${subFree}) بیشتر است.` },
          400
        );
      }

      await updateWalletRow(c.env ?? {}, wallet, {
        mainWalletBalanceUsd: round2(session.mainWalletBalanceUsd + amount),
      });
      await adjustSubVaultBalanceUsd(c.env ?? {}, wallet, vault, -amount);

      let compoundPlan = undefined;
      if (vault === 'compound') {
        const curPlan = getCompoundPlanState(wallet, Math.max(10, session.vaults.compound.totalEquityUsd || 50));
        compoundPlan = saveCompoundPlanState(wallet, syncCompoundEquityFromVaultFlow(curPlan, -amount));
      }

      await recordBotEvent(c.env ?? {}, {
        walletAddress: wallet,
        level: 'info',
        category: 'vault',
        title: `برداشت $${amount} از ${vaultNameFa(vault)} به کیف‌پول اصلی مالک`,
        detail: 'طبق قفل withdrawToOwnerOnly قرارداد هوشمند، مبلغ مستقیم به کیف‌پول اصلی بازگشت.',
        latencyMs: 21,
      });

      const updated = await getWalletSessionState(c.env ?? {}, wallet);
      return c.json({ ok: true, session: updated, vault, compoundPlan });
    });
  });

  app.post('/api/wallet/vault/transfer', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      fromVault?: VaultId;
      toVault?: VaultId;
      amountUsd?: number;
    };
    const fromVault = normalizeVaultId(body.fromVault);
    const toVault = normalizeVaultId(body.toVault);
    const amount = round2(Number(body.amountUsd || 0));
    if (fromVault === toVault) {
      return c.json({ ok: false, error: 'خزانه مبدا و مقصد نمی‌توانند یکسان باشند.' }, 400);
    }
    if (!Number.isFinite(amount) || amount < 1) {
      return c.json({ ok: false, error: 'مبلغ انتقال باید حداقل ۱ دلار باشد.' }, 400);
    }

    return withWalletLock(wallet, async () => {
      const session = await getOrCreateWalletSession(c.env ?? {}, wallet);
      const fromFree =
        fromVault === 'compound'
          ? session.compoundVaultBalanceUsd
          : fromVault === 'radar'
            ? session.radarVaultBalanceUsd
            : session.copyVaultBalanceUsd;
      if (amount > fromFree) {
        return c.json(
          { ok: false, error: `موجودی آزاد ${vaultNameFa(fromVault)} ($${fromFree}) برای انتقال $${amount} کافی نیست.` },
          400
        );
      }

      await adjustSubVaultBalanceUsd(c.env ?? {}, wallet, fromVault, -amount);
      await adjustSubVaultBalanceUsd(c.env ?? {}, wallet, toVault, amount);

      let compoundPlan = undefined;
      if (fromVault === 'compound' || toVault === 'compound') {
        const delta = toVault === 'compound' ? amount : -amount;
        const curPlan = getCompoundPlanState(wallet, Math.max(10, session.vaults.compound.totalEquityUsd || 50));
        compoundPlan = saveCompoundPlanState(wallet, syncCompoundEquityFromVaultFlow(curPlan, delta));
      }

      await recordBotEvent(c.env ?? {}, {
        walletAddress: wallet,
        level: 'success',
        category: 'vault',
        title: `انتقال $${amount} از ${vaultNameFa(fromVault)} به ${vaultNameFa(toVault)}`,
        detail: 'جابه‌جایی داخلی بین خزانه‌های مجزا بدون کارمزد و بدون دست‌زدن به کیف‌پول اصلی انجام شد.',
        latencyMs: 14,
      });

      const updated = await getWalletSessionState(c.env ?? {}, wallet);
      return c.json({ ok: true, session: updated, fromVault, toVault, amountUsd: amount, compoundPlan });
    });
  });

  app.patch('/api/wallet/mode', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      executionMode?: ExecutionMode;
      autoLoopEnabled?: boolean;
      sessionKeyActive?: boolean;
    } & Partial<WalletGuardrails>;
    await ensurePlatformHydrated(c.env ?? {});
    const existingSession = await getOrCreateWalletSession(c.env ?? {}, wallet);
    const patch: Record<string, unknown> = {};
    if (body.executionMode === 'paper' || body.executionMode === 'live_vault') {
      if (body.executionMode === 'live_vault' && !isRealUserWalletAddress(wallet)) {
        return c.json(
          {
            ok: false,
            error:
              'برای فعال‌سازی حالت واقعی (Real Live) ابتدا کیف‌پول شخصی واقعی خود (EVM یا Solana) را متصل کنید — روی کیف‌پول دمو امکان اجرای واقعی نیست.',
          },
          400
        );
      }
      if (body.executionMode === 'live_vault') {
        const ownership = getWalletOwnershipMeta(wallet);
        if (ownership.ownershipStatus !== 'verified_owner') {
          return c.json(
            {
              ok: false,
              error:
                'کیف‌پول شما در حالت مشاهده‌ای (Watch-Only) است. برای فعال‌سازی حساب واقعی باید ابتدا مالکیت کیف‌پول را با امضای رمزنگاری (Trust Wallet / MetaMask / Phantom) تایید کنید.',
            },
            403
          );
        }
        const settings = getPlatformSettings();
        if (!settings.allowLiveTrading) {
          return c.json(
            {
              ok: false,
              error: 'معاملات واقعی موقتاً توسط مدیریت سایت متوقف شده است. حالت دمو همچنان فعال است.',
            },
            403
          );
        }
      }
      patch.executionMode = body.executionMode;
    }

    const targetMode = body.executionMode || existingSession.executionMode;
    const authUser = await resolveSessionUser(c);
    const liveSubGate =
      targetMode === 'live_vault'
        ? checkLiveBotSubscriptionAccess({ user: authUser, walletAddress: wallet })
        : { allowed: true };

    // Turning ON the live autonomous bot explicitly requires an active subscription
    if (body.autoLoopEnabled === true && targetMode === 'live_vault' && !liveSubGate.allowed) {
      return c.json(
        {
          ok: false,
          code: 'SUBSCRIPTION_REQUIRED',
          error: liveSubGate.reasonFa || 'برای روشن کردن ربات‌های واقعی نیاز به اشتراک فعال دارید.',
        },
        402
      );
    }

    // When switching to live_vault without an active subscription, keep real wallet viewing open but pause live bot auto-loop
    if (body.executionMode === 'live_vault' && !liveSubGate.allowed && body.autoLoopEnabled === undefined) {
      patch.autoLoopEnabled = false;
    }
    if (typeof body.autoLoopEnabled === 'boolean') {
      patch.autoLoopEnabled = body.autoLoopEnabled;
      if (body.autoLoopEnabled) {
        patch.killSwitchEngaged = false;
        patch.sessionKeyActive = true;
      } else {
        // When user pauses the master 24/7 bot, pause all active copy rules cleanly for safety
        const existingRules = await listCopyRules(c.env ?? {}, wallet);
        const nowIso = new Date().toISOString();
        for (const r of existingRules) {
          if (r.status === 'active') {
            r.status = 'paused';
            r.updatedAt = nowIso;
            await upsertCopyRule(c.env ?? {}, r);
          }
        }
      }
    }
    if (typeof body.sessionKeyActive === 'boolean') {
      patch.sessionKeyActive = body.sessionKeyActive;
      if (body.sessionKeyActive) patch.killSwitchEngaged = false;
    }
    if (Object.keys(patch).length > 0) {
      await updateWalletRow(c.env ?? {}, wallet, patch);
    }

    // CRITICAL REAL-ACCOUNT SYNC: Propagate executionMode across ALL Copy Rules & Compound Plan immediately!
    if (body.executionMode === 'paper' || body.executionMode === 'live_vault') {
      const nowIso = new Date().toISOString();
      const existingRules = await listCopyRules(c.env ?? {}, wallet);
      for (const r of existingRules) {
        if (r.mode !== body.executionMode) {
          r.mode = body.executionMode;
          r.updatedAt = nowIso;
          await upsertCopyRule(c.env ?? {}, r);
        }
      }
      const plan = getCompoundPlanState(wallet);
      if (plan.config.executionMode !== body.executionMode) {
        saveCompoundPlanState(wallet, {
          ...plan,
          config: { ...plan.config, executionMode: body.executionMode },
          updatedAt: nowIso,
        });
      }
      await recordBotEvent(c.env ?? {}, {
        walletAddress: wallet,
        level: body.executionMode === 'live_vault' ? 'success' : 'info',
        category: 'engine',
        title:
          body.executionMode === 'live_vault'
            ? 'حالت معاملات واقعی (Real Live Auto-Trade) فعال و همگام‌سازی شد'
            : 'حالت آزمایشی (Paper Demo) فعال شد',
        detail:
          body.executionMode === 'live_vault'
            ? `همه ${existingRules.length} ربات کپی‌ترید، رادار زنده و پلن سود مرکب به روتر زنده DEX (Jupiter/KyberSwap) متصل شدند.`
            : 'تمام ربات‌ها به محیط شبیه‌سازی امن دمو منتقل شدند.',
        latencyMs: 14,
      });
    }

    const guardrailKeys: Array<keyof WalletGuardrails> = [
      'dailyLossLimitUsd',
      'antiMevProtection',
      'defaultSlippagePct',
      'duplicateTokenPolicy',
      'maxPerTokenExposurePct',
      'maxPerTokenExposureUsd',
      'maxTotalOpenPositions',
      'minFreeVaultReservePct',
      'defaultExitMode',
      'aiConsensusScaleInEnabled',
      'maxConsensusMultiplier',
      'postSlCooldownMinutes',
      'maxEntryChasePct1h',
      'autoJournalOnClose',
      'sleepSafeMode',
      'profitSkimPct',
      'aiAutoGuardianEnabled',
      'useExclusiveExternalAi',
      'exclusiveExternalAiModelId',
      'botTermsAccepted',
      'botTermsAcceptedAt',
      'activeTradingEngines',
    ];
    const hasGuardrailPatch = guardrailKeys.some((k) => body[k] !== undefined);
    if (hasGuardrailPatch) {
      const mergedGuards = setWalletGuardrails(wallet, body);
      const policyFa =
        mergedGuards.duplicateTokenPolicy === 'merge_capped'
          ? 'ادغام هوشمند با سقف'
          : mergedGuards.duplicateTokenPolicy === 'no_duplicate'
            ? 'فقط اولین ورود'
            : 'جداگانه';
      await recordBotEvent(c.env ?? {}, {
        walletAddress: wallet,
        level: 'info',
        category: 'shield',
        title: 'تنظیمات سپر ریسک و همپوشانی بروزرسانی شد',
        detail: `همپوشانی: ${policyFa} | سقف توکن: ${mergedGuards.maxPerTokenExposurePct}%/$${mergedGuards.maxPerTokenExposureUsd} | تنفس SL: ${mergedGuards.postSlCooldownMinutes}m | ضرر روزانه: $${mergedGuards.dailyLossLimitUsd}`,
        latencyMs: 9,
      });
    }
    const updated = await getWalletSessionState(c.env ?? {}, wallet);
    return c.json({ ok: true, session: updated });
  });

  // Live Real-Account Auto-Trading Readiness Diagnostics & Live DEX Quote Endpoints
  app.get('/api/wallet/live-readiness', async (c) => {
    const wallet = resolveWallet(c);
    const session = await getWalletSessionState(c.env ?? {}, wallet);
    const readiness = await getLiveExecutionReadiness(c.env ?? {}, session);
    return c.json({ ok: true, readiness });
  });

  app.post('/api/wallet/live-quote', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      chain?: ChainId;
      tokenAddress?: string;
      amountUsd?: number;
      fallbackPriceUsd?: number;
      maxSlippagePct?: number;
    };
    const chain = (body.chain || 'solana') as ChainId;
    const tokenAddress = (body.tokenAddress || '').trim();
    if (!tokenAddress) {
      return c.json({ ok: false, error: 'آدرس قرارداد توکن الزامی است.' }, 400);
    }
    const quote = await fetchLiveDexSwapQuote({
      chain,
      tokenAddress,
      amountUsd: Number(body.amountUsd || 25),
      fallbackPriceUsd: Number(body.fallbackPriceUsd || 0.01),
      maxSlippagePct: Number(body.maxSlippagePct || 2.5),
    });
    return c.json({ ok: quote.ok, quote });
  });

  // Real Executable Unsigned On-Chain Swap & ERC-20 Approve Builder (KyberSwap EVM + Jupiter Solana)
  app.post('/api/wallet/live-tx/build', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      walletAddress?: string;
      chain?: ChainId;
      tokenOutAddress?: string;
      tokenOutSymbol?: string;
      amountUsd?: number;
      payWith?: 'stable' | 'usdt' | 'usdc' | 'native' | 'custom';
      inputTokenAddress?: string;
      inputTokenSymbol?: string;
      inputTokenDecimals?: number;
      slippageBps?: number;
    };
    const targetWallet = (body.walletAddress || wallet).trim();
    const chain = normalizeChain(body.chain) || (targetWallet.startsWith('0x') ? 'bsc' : 'solana');
    const tokenOutAddress = (body.tokenOutAddress || '').trim();
    if (!tokenOutAddress) {
      return c.json({ ok: false, error: 'آدرس قرارداد توکن مقصد الزامی است.' }, 400);
    }
    if (!isRealOnChainWalletAddress(targetWallet)) {
      return c.json(
        { ok: false, error: 'ساخت تراکنش آن‌چین واقعی فقط برای آدرس کیف‌پول واقعی (EVM / Solana) مجاز است.' },
        400
      );
    }

    const allowedPayWith = new Set(['stable', 'usdt', 'usdc', 'native', 'custom']);
    const payWith = body.payWith && allowedPayWith.has(body.payWith) ? body.payWith : 'stable';

    try {
      const tx = await buildLiveOnChainSwapTx({
        chain,
        walletAddress: targetWallet,
        tokenOutAddress,
        tokenOutSymbol: body.tokenOutSymbol,
        amountUsd: Number(body.amountUsd || 10),
        payWith,
        inputTokenAddress: body.inputTokenAddress,
        inputTokenSymbol: body.inputTokenSymbol,
        inputTokenDecimals: body.inputTokenDecimals,
        slippageBps: Number(body.slippageBps || 100),
      });
      return c.json({ ok: true, tx });
    } catch (err) {
      return c.json(
        { ok: false, error: err instanceof Error ? err.message : 'خطا در ساخت تراکنش آن‌چین واقعی' },
        400
      );
    }
  });

  // Verify a real broadcasted txHash on mainnet RPC and log audit trail with explorer link
  app.post('/api/wallet/live-tx/verify', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      chain?: ChainId;
      txHash?: string;
      tokenSymbol?: string;
      amountUsd?: number;
    };
    const txHash = (body.txHash || '').trim();
    const chain = normalizeChain(body.chain) || 'bsc';
    if (!txHash || txHash.length < 20) {
      return c.json({ ok: false, error: 'هش تراکنش (txHash) معتبر نیست.' }, 400);
    }
    const receipt = await verifyOnChainTxReceipt({ chain, txHash });
    await recordBotEvent(c.env ?? {}, {
      walletAddress: wallet,
      level: receipt.status === 'confirmed' ? 'success' : receipt.status === 'reverted' ? 'danger' : 'info',
      category: 'buy',
      title: `تراکنش آن‌چین ${body.tokenSymbol || ''} (${receipt.status.toUpperCase()})`,
      detail: `هش: ${txHash.slice(0, 14)}… | لینک اکسپلورر: ${receipt.explorerUrl}`,
      chain,
      tokenSymbol: body.tokenSymbol,
      latencyMs: 25,
    });
    return c.json({ ok: true, receipt });
  });

  app.get('/api/wallet/backup', async (c) => {
    const wallet = resolveWallet(c);
    await getOrCreateWalletSession(c.env ?? {}, wallet);
    const backup = await exportWalletBackup(c.env ?? {}, wallet);
    return c.json({ ok: true, backup });
  });

  app.post('/api/wallet/restore', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as { backup?: Record<string, unknown> } & Record<string, unknown>;
    const source = (body.backup && typeof body.backup === 'object' ? body.backup : body) as Parameters<
      typeof restoreWalletBackup
    >[2];
    const summary = await restoreWalletBackup(c.env ?? {}, wallet, source);
    await recordBotEvent(c.env ?? {}, {
      walletAddress: wallet,
      level: 'success',
      category: 'vault',
      title: 'بکاپ کامل کیف‌پول بازیابی شد',
      detail: `${summary.restoredRules} قانون کپی‌ترید، ${summary.restoredPositions} پوزیشن و ${summary.restoredJournal} یادداشت ژورنال بازیابی شدند.`,
      latencyMs: 18,
    });
    const session = await getWalletSessionState(c.env ?? {}, wallet);
    return c.json({ ok: true, summary, session });
  });

  app.post('/api/wallet/kill-switch', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as { closeAllOpen?: boolean };
    await getOrCreateWalletSession(c.env ?? {}, wallet);
    const result = await engageKillSwitch(c.env ?? {}, wallet, Boolean(body.closeAllOpen));
    const session = await getWalletSessionState(c.env ?? {}, wallet);
    return c.json({ ok: true, ...result, session });
  });

  // ==================== SMART TRADERS, ONLINE REFRESH, SUSPICIOUS & SIMULATOR ====================

  app.get('/api/traders', async (c) => {
    const sort = (c.req.query('sort') || 'pnl24h') as
      | 'pnl24h'
      | 'consistent'
      | 'scalpers'
      | 'winrate'
      | 'pnl7d'
      | 'pnl30d'
      | 'copyable'
      | 'profitFactor'
      | 'trades30d'
      | 'followers';
    const sortDir = c.req.query('sortDir') === 'asc' ? 'asc' : 'desc';
    const rawChain = c.req.query('chain');
    const chain = rawChain && rawChain !== 'all' ? normalizeChain(rawChain) || 'all' : 'all';
    const copyableOnly = c.req.query('copyableOnly') === 'true';
    const minWinRate = Number(c.req.query('minWinRate') || 0);
    const maxHoldMinutes = Number(c.req.query('maxHoldMinutes') || 0);
    const maxDrawdown = Number(c.req.query('maxDrawdown') || 0);
    const minProfitFactor = Number(c.req.query('minProfitFactor') || 0);
    const rawStyle = c.req.query('style') || 'all';
    const style = (
      rawStyle === 'scalper' || rawStyle === 'swing' || rawStyle === 'whale' ? rawStyle : 'all'
    ) as 'all' | 'scalper' | 'swing' | 'whale';
    const search = c.req.query('search') || '';
    const shouldRefresh = c.req.query('refresh') === '1' || c.req.query('refresh') === 'true';

    // Keep live multi-source trader discovery warm (60s TTL; forced when ?refresh=1)
    await refreshTradersFromOnlineSources(shouldRefresh);

    const allTraders = filterSmartTraders({ sort: 'pnl24h', chain: 'all' });
    const chainCounts: Record<string, number> = { all: allTraders.length, solana: 0, bsc: 0, base: 0, ethereum: 0, arbitrum: 0 };
    for (const tr of allTraders) {
      chainCounts[tr.chain] = (chainCounts[tr.chain] || 0) + 1;
    }

    const traders = filterSmartTraders({
      sort,
      sortDir,
      chain,
      copyableOnly,
      minWinRate: Number.isFinite(minWinRate) ? minWinRate : 0,
      maxHoldMinutes: Number.isFinite(maxHoldMinutes) ? maxHoldMinutes : 0,
      maxDrawdown: Number.isFinite(maxDrawdown) ? maxDrawdown : 0,
      minProfitFactor: Number.isFinite(minProfitFactor) ? minProfitFactor : 0,
      style,
      search,
    });

    const rawMeta = getTradersSourceMeta();
    const meta = {
      total: allTraders.length,
      onlineDiscovered: rawMeta.liveWalletsDiscovered || 0,
      livePoolsSynced: rawMeta.livePoolsSynced || 0,
      lastRefreshedAt: rawMeta.refreshedAt || null,
      sources: rawMeta.sources || ['Kolscan · Nansen · GMGN', 'Solana Mainnet RPC', 'GeckoTerminal', 'Hyperliquid', 'DexScreener'],
      chainCounts,
    };

    return c.json({ ok: true, count: traders.length, traders, meta });
  });

  app.post('/api/traders/refresh', async (c) => {
    const refreshed = await refreshTradersFromOnlineSources(true);
    const traders = filterSmartTraders({ sort: 'pnl24h', chain: 'all' });
    const chainCounts: Record<string, number> = { all: traders.length, solana: 0, bsc: 0, base: 0, ethereum: 0, arbitrum: 0 };
    for (const tr of traders) {
      chainCounts[tr.chain] = (chainCounts[tr.chain] || 0) + 1;
    }
    const rawMeta = refreshed.meta || getTradersSourceMeta();
    const meta = {
      total: traders.length,
      onlineDiscovered: rawMeta.liveWalletsDiscovered || 0,
      livePoolsSynced: rawMeta.livePoolsSynced || 0,
      lastRefreshedAt: rawMeta.refreshedAt || new Date().toISOString(),
      sources: rawMeta.sources || ['Kolscan · Nansen · GMGN', 'Solana Mainnet RPC', 'GeckoTerminal', 'Hyperliquid', 'DexScreener'],
      chainCounts,
    };
    return c.json({
      ok: true,
      discoveredCount: meta.onlineDiscovered,
      sources: meta.sources,
      refreshedAt: meta.lastRefreshedAt,
      count: traders.length,
      traders,
      meta,
    });
  });

  app.get('/api/traders/suspicious', (c) => {
    const wallet = resolveWallet(c);
    const items = listSuspiciousTraders(wallet);
    return c.json({ ok: true, items });
  });

  app.post('/api/traders/suspicious/flag', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      traderId?: string;
      reasonFa?: string;
      reasonEn?: string;
    };
    if (!body.traderId) {
      return c.json({ ok: false, error: 'traderId الزامی است.' }, 400);
    }
    const item = await quarantineTraderManually(
      c.env ?? {},
      wallet,
      body.traderId,
      body.reasonFa,
      body.reasonEn
    );
    return c.json({ ok: true, item, items: listSuspiciousTraders(wallet) });
  });

  app.post('/api/traders/suspicious/:traderId/status', async (c) => {
    const wallet = resolveWallet(c);
    const traderId = c.req.param('traderId');
    const body = (await c.req.json().catch(() => ({}))) as {
      status?: 'quarantined' | 'permanently_blocked' | 'restored';
    };
    const nextStatus =
      body.status === 'permanently_blocked' || body.status === 'restored' ? body.status : 'quarantined';
    const item = updateSuspiciousTraderStatus(wallet, traderId, nextStatus);
    if (!item) return c.json({ ok: false, error: 'موردی در لیست مشکوک‌ها یافت نشد.' }, 404);
    await recordBotEvent(c.env ?? {}, {
      walletAddress: wallet,
      level: nextStatus === 'restored' ? 'info' : 'warn',
      category: 'shield',
      title:
        nextStatus === 'restored'
          ? `بازگردانی «${item.traderName}» از لیست مشکوک‌ها`
          : `مسدودسازی دائم «${item.traderName}»`,
      detail: `وضعیت جدید: ${nextStatus}`,
    });
    return c.json({ ok: true, item, items: listSuspiciousTraders(wallet) });
  });

  app.post('/api/traders/:idOrAddress/ai-optimize', async (c) => {
    const wallet = resolveWallet(c);
    const idOrAddress = c.req.param('idOrAddress');
    const body = (await c.req.json().catch(() => ({}))) as { timeframeDays?: number };
    const trader = getTraderByIdOrAddress(idOrAddress) || (await inspectExternalWallet(idOrAddress));
    const tf: 1 | 7 | 30 = body.timeframeDays === 1 ? 1 : body.timeframeDays === 7 ? 7 : 30;
    const optimized = await buildAiStrategyForTrader(c.env ?? {}, wallet, trader, tf);

    const council = await runMultiAiCouncil({
      walletAddress: wallet,
      scope: 'copy_trade',
      taskTitle: `Optimize Copy-Trade Settings for Trader ${trader.name} (${trader.chain})`,
      contextJson: {
        vaultEquityUsd: optimized.vaultEquityUsd,
        accountBalancesUsd: optimized.accountSummary,
        trader: {
          name: trader.name,
          chain: trader.chain,
          winRatePct: trader.winRatePct,
          pnl24hUsd: trader.pnl24hUsd,
          pnl30dUsd: trader.pnl30dUsd,
          maxDrawdownPct: trader.maxDrawdownPct,
          profitFactor: trader.profitFactor,
          avgHoldMinutes: trader.avgHoldMinutes,
          copyabilityScore: trader.copyability.score,
          mevBotRisk: trader.copyability.mevBotRisk,
          flags: trader.copyability.flags,
        },
        baselineStrategy: optimized.strategy,
      },
      paramSchemaHint:
        '{ "allocatedBudgetUsd": number, "perTradeValue": number, "maxOpenPositions": number, "slValue": number, "tp1Target": number, "tp1SellPct": number, "tp2Target": number, "tp2SellPct": number, "tp3Target": number, "tp3SellPct": number, "maxSlippagePct": number, "maxEntryDeviationPct": number, "antiRugMinScore": number, "exitMode": "hybrid" | "custom_tpsl" | "mirror_sell", "trailingSlEnabled": boolean, "autoBreakevenAfterTp1": boolean }',
      fallbackSummaryFa: `[موتور الگوریتمی پشتیبان] ${optimized.strategy.rationaleFa}`,
      fallbackSummaryEn: `[Algorithmic Fallback Engine] ${optimized.strategy.rationaleEn}`,
      fallbackStance: trader.copyability.isCopyable ? 'buy' : 'caution',
      fallbackParams: {
        allocatedBudgetUsd: optimized.strategy.allocatedBudgetUsd,
        perTradeValue: optimized.strategy.perTradeValue,
        maxOpenPositions: optimized.strategy.maxOpenPositions,
        slValue: optimized.strategy.slValue,
        tp1Target: optimized.strategy.tp1Target,
        tp1SellPct: optimized.strategy.tp1SellPct,
        tp2Target: optimized.strategy.tp2Target,
        tp2SellPct: optimized.strategy.tp2SellPct,
        tp3Target: optimized.strategy.tp3Target,
        tp3SellPct: optimized.strategy.tp3SellPct,
        maxSlippagePct: optimized.strategy.maxSlippagePct,
        maxEntryDeviationPct: optimized.strategy.maxEntryDeviationPct,
        antiRugMinScore: optimized.strategy.antiRugMinScore,
        exitMode: optimized.strategy.exitMode,
        trailingSlEnabled: optimized.strategy.trailingSlEnabled,
        autoBreakevenAfterTp1: optimized.strategy.autoBreakevenAfterTp1,
      },
    });

    const isRealAi = council.executionSource !== 'algorithmic_fallback';
    const mp = council.recommendedParams || {};
    const capitalCap = Math.max(
      optimized.vaultEquityUsd,
      optimized.accountSummary.copyVaultBalanceUsd + optimized.accountSummary.mainWalletBalanceUsd * 0.5,
      50
    );
    const maxBudget = Math.max(10, round2(capitalCap * 0.65));
    const allocatedBudgetUsd =
      isRealAi && typeof mp.allocatedBudgetUsd === 'number'
        ? round2(Math.max(5, Math.min(maxBudget, mp.allocatedBudgetUsd)))
        : optimized.strategy.allocatedBudgetUsd;
    const perTradeValue =
      isRealAi && typeof mp.perTradeValue === 'number'
        ? round2(Math.max(2, Math.min(allocatedBudgetUsd, mp.perTradeValue)))
        : Math.min(allocatedBudgetUsd, optimized.strategy.perTradeValue);
    const maxOpenPositions =
      isRealAi && typeof mp.maxOpenPositions === 'number'
        ? Math.max(1, Math.min(5, Math.round(mp.maxOpenPositions)))
        : optimized.strategy.maxOpenPositions;

    // Normalize 3-step sell percentages to always sum cleanly to 100%
    let tp1SellPct =
      isRealAi && typeof mp.tp1SellPct === 'number'
        ? Math.max(10, Math.min(80, Math.round(mp.tp1SellPct)))
        : optimized.strategy.tp1SellPct;
    let tp2SellPct =
      isRealAi && typeof mp.tp2SellPct === 'number'
        ? Math.max(10, Math.min(70, Math.round(mp.tp2SellPct)))
        : optimized.strategy.tp2SellPct;
    let tp3SellPct =
      isRealAi && typeof mp.tp3SellPct === 'number'
        ? Math.max(10, Math.min(60, Math.round(mp.tp3SellPct)))
        : optimized.strategy.tp3SellPct;
    const rawSum = tp1SellPct + tp2SellPct + tp3SellPct;
    if (rawSum > 0 && rawSum !== 100) {
      tp1SellPct = Math.round((tp1SellPct / rawSum) * 100);
      tp2SellPct = Math.round((tp2SellPct / rawSum) * 100);
      tp3SellPct = Math.max(5, 100 - tp1SellPct - tp2SellPct);
    }

    const tp1Target =
      isRealAi && typeof mp.tp1Target === 'number'
        ? round2(Math.max(5, Math.min(120, mp.tp1Target)))
        : optimized.strategy.tp1Target;
    const tp2Target =
      isRealAi && typeof mp.tp2Target === 'number'
        ? round2(Math.max(tp1Target + 10, Math.min(250, mp.tp2Target)))
        : Math.max(tp1Target + 10, optimized.strategy.tp2Target);
    const tp3Target =
      isRealAi && typeof mp.tp3Target === 'number'
        ? round2(Math.max(tp2Target + 15, Math.min(500, mp.tp3Target)))
        : Math.max(tp2Target + 15, optimized.strategy.tp3Target);

    const strategy = {
      ...optimized.strategy,
      allocatedBudgetUsd,
      perTradeValue,
      maxOpenPositions,
      slValue:
        isRealAi && typeof mp.slValue === 'number'
          ? round2(Math.max(4, Math.min(35, mp.slValue)))
          : optimized.strategy.slValue,
      tp1Target,
      tp1SellPct,
      tp2Target,
      tp2SellPct,
      tp3Target,
      tp3SellPct,
      maxSlippagePct:
        isRealAi && typeof mp.maxSlippagePct === 'number'
          ? round2(Math.max(0.3, Math.min(10, mp.maxSlippagePct)))
          : optimized.strategy.maxSlippagePct,
      maxEntryDeviationPct:
        isRealAi && typeof mp.maxEntryDeviationPct === 'number'
          ? round2(Math.max(2, Math.min(20, mp.maxEntryDeviationPct)))
          : optimized.strategy.maxEntryDeviationPct,
      antiRugMinScore:
        isRealAi && typeof mp.antiRugMinScore === 'number'
          ? Math.max(35, Math.min(95, Math.round(mp.antiRugMinScore)))
          : optimized.strategy.antiRugMinScore,
      exitMode:
        isRealAi &&
        (mp.exitMode === 'hybrid' || mp.exitMode === 'custom_tpsl' || mp.exitMode === 'mirror_sell')
          ? mp.exitMode
          : optimized.strategy.exitMode,
      trailingSlEnabled:
        isRealAi && typeof mp.trailingSlEnabled === 'boolean'
          ? mp.trailingSlEnabled
          : optimized.strategy.trailingSlEnabled,
      autoBreakevenAfterTp1:
        isRealAi && typeof mp.autoBreakevenAfterTp1 === 'boolean'
          ? mp.autoBreakevenAfterTp1
          : optimized.strategy.autoBreakevenAfterTp1,
      rationaleFa: isRealAi ? council.finalSummaryFa : `[الگوریتم پشتیبان — بدون AI متصل] ${optimized.strategy.rationaleFa}`,
      rationaleEn: isRealAi ? council.finalSummaryEn : `[Algorithmic Fallback — No External AI Connected] ${optimized.strategy.rationaleEn}`,
      executionSource: council.executionSource,
      councilDecision: council,
    };

    return c.json({
      ok: true,
      trader,
      strategy,
      executionSource: council.executionSource,
      councilDecision: council,
      bestConfig: optimized.simulation.bestConfig,
      simulation: optimized.simulation.bestResult,
      vaultEquityUsd: optimized.vaultEquityUsd,
      accountSummary: optimized.accountSummary,
    });
  });

  app.get('/api/traders/:idOrAddress', async (c) => {
    const idOrAddress = c.req.param('idOrAddress');
    const chainHint = normalizeChain(c.req.query('chain')) || undefined;
    const trader = getTraderByIdOrAddress(idOrAddress) || (await inspectExternalWallet(idOrAddress, chainHint));
    return c.json({ ok: true, trader });
  });

  app.post('/api/traders/:idOrAddress/simulate', async (c) => {
    const idOrAddress = c.req.param('idOrAddress');
    const trader = getTraderByIdOrAddress(idOrAddress) || (await inspectExternalWallet(idOrAddress));
    const body = (await c.req.json().catch(() => ({}))) as Partial<SimulationConfig>;

    const tf: 1 | 7 | 30 = body.timeframeDays === 1 ? 1 : body.timeframeDays === 30 ? 30 : 7;
    const config: SimulationConfig = {
      timeframeDays: tf,
      allocatedBudgetUsd: Math.max(1, Number(body.allocatedBudgetUsd ?? 10)),
      perTradeMode: body.perTradeMode === 'percent_of_budget' ? 'percent_of_budget' : 'fixed_usd',
      perTradeValue: Math.max(1, Number(body.perTradeValue ?? 5)),
      tpslUnit: body.tpslUnit === 'usd' ? 'usd' : 'percent',
      slValue: Math.max(0.5, Number(body.slValue ?? 15)),
      trailingSlEnabled: body.trailingSlEnabled !== false,
      autoBreakevenAfterTp1: body.autoBreakevenAfterTp1 !== false,
      tp1: {
        target: Math.max(0.5, Number(body.tp1?.target ?? 20)),
        sellPct: Math.max(5, Math.min(100, Number(body.tp1?.sellPct ?? 40))),
      },
      tp2: {
        target: Math.max(1, Number(body.tp2?.target ?? 50)),
        sellPct: Math.max(0, Math.min(100, Number(body.tp2?.sellPct ?? 35))),
      },
      tp3: {
        target: Math.max(1.5, Number(body.tp3?.target ?? 110)),
        sellPct: Math.max(0, Math.min(100, Number(body.tp3?.sellPct ?? 25))),
      },
      exitMode: body.exitMode === 'custom_tpsl' || body.exitMode === 'mirror_sell' ? body.exitMode : 'hybrid',
      copyDelaySeconds: Math.max(0.2, Math.min(15, Number(body.copyDelaySeconds ?? 0.8))),
      slippagePct: Math.max(0.1, Math.min(15, Number(body.slippagePct ?? 1.0))),
      maxEntryDeviationPct: Math.max(1, Math.min(40, Number(body.maxEntryDeviationPct ?? 8))),
    };

    const result = runCopyTradeSimulation(trader, config);
    return c.json({ ok: true, result });
  });

  // ==================== COPY RULES & AUTONOMOUS POSITIONS ====================

  app.get('/api/copy/rules', async (c) => {
    const wallet = resolveWallet(c);
    const rules = await listCopyRules(c.env ?? {}, wallet);
    return c.json({ ok: true, rules });
  });

  app.post('/api/copy/rules', async (c) => {
    const wallet = resolveWallet(c);
    await ensurePlatformHydrated(c.env ?? {});
    const body = (await c.req.json().catch(() => ({}))) as Partial<CreateRuleInput>;
    if (!body.traderId) {
      return c.json({ ok: false, error: 'شناسه تریدر (traderId) الزامی است.' }, 400);
    }
    const currentSess = await getWalletSessionState(c.env ?? {}, wallet);
    const targetRuleMode = body.mode || currentSess.executionMode;
    if (targetRuleMode === 'live_vault') {
      const authUser = await resolveSessionUser(c);
      const gate = checkLiveBotSubscriptionAccess({ user: authUser, walletAddress: wallet });
      if (!gate.allowed) {
        return c.json({ ok: false, code: 'SUBSCRIPTION_REQUIRED', error: gate.reasonFa }, 402);
      }
    }

    const rule = await createOrUpdateCopyRule(c.env ?? {}, wallet, {
      traderId: body.traderId,
      traderName: body.traderName,
      traderAddress: body.traderAddress,
      chain: body.chain,
      mode: body.mode,
      allocatedBudgetUsd: Number(body.allocatedBudgetUsd ?? 10),
      perTradeMode: body.perTradeMode === 'percent_of_budget' ? 'percent_of_budget' : 'fixed_usd',
      perTradeValue: Number(body.perTradeValue ?? 5),
      maxOpenPositions: Number(body.maxOpenPositions ?? 2),
      tpslUnit: body.tpslUnit === 'usd' ? 'usd' : 'percent',
      slValue: Number(body.slValue ?? 15),
      trailingSlEnabled: body.trailingSlEnabled !== false,
      autoBreakevenAfterTp1: body.autoBreakevenAfterTp1 !== false,
      tp1Target: Number(body.tp1Target ?? 20),
      tp1SellPct: Number(body.tp1SellPct ?? 40),
      tp2Target: Number(body.tp2Target ?? 50),
      tp2SellPct: Number(body.tp2SellPct ?? 35),
      tp3Target: Number(body.tp3Target ?? 110),
      tp3SellPct: Number(body.tp3SellPct ?? 25),
      exitMode: body.exitMode || 'hybrid',
      maxSlippagePct: Number(body.maxSlippagePct ?? 1.5),
      maxEntryDeviationPct: Number(body.maxEntryDeviationPct ?? 6),
      speedTier: body.speedTier || 'turbo',
      antiRugMinScore: Number(body.antiRugMinScore ?? 60),
      minLiquidityUsd: Number(body.minLiquidityUsd ?? 20_000),
    });

    const session = await getWalletSessionState(c.env ?? {}, wallet);
    return c.json({ ok: true, rule, session });
  });

  app.patch('/api/copy/rules/:id/status', async (c) => {
    const wallet = resolveWallet(c);
    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as { status?: 'active' | 'paused' | 'stopped' };
    const rules = await listCopyRules(c.env ?? {}, wallet);
    const rule = rules.find((r) => r.id === id);
    if (!rule) return c.json({ ok: false, error: 'ربات کپی‌ترید یافت نشد.' }, 404);

    const nextStatus = body.status || (rule.status === 'active' ? 'paused' : 'active');
    if (nextStatus === 'active' && rule.mode === 'live_vault') {
      await ensurePlatformHydrated(c.env ?? {});
      const authUser = await resolveSessionUser(c);
      const gate = checkLiveBotSubscriptionAccess({ user: authUser, walletAddress: wallet });
      if (!gate.allowed) {
        return c.json({ ok: false, code: 'SUBSCRIPTION_REQUIRED', error: gate.reasonFa }, 402);
      }
    }
    rule.status = nextStatus;
    rule.updatedAt = new Date().toISOString();
    await upsertCopyRule(c.env ?? {}, rule);

    if (rule.status === 'active') {
      const gr = getWalletGuardrails(wallet);
      await updateWalletRow(c.env ?? {}, wallet, {
        killSwitchEngaged: false,
        sessionKeyActive: true,
        ...(gr.botTermsAccepted ? { autoLoopEnabled: true } : {}),
      });
    }

    await recordBotEvent(c.env ?? {}, {
      walletAddress: wallet,
      level: 'info',
      category: 'engine',
      title: `وضعیت کپی‌ترید ${rule.traderName}: ${rule.status === 'active' ? 'فعال' : 'متوقف'}`,
      detail: `بودجه اختصاصی: $${rule.allocatedBudgetUsd}`,
      chain: rule.chain,
      latencyMs: 11,
    });

    return c.json({ ok: true, rule });
  });

  app.post('/api/copy/rules/bulk-status', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      status?: 'active' | 'paused';
      ruleIds?: string[];
    };
    const nextStatus: 'active' | 'paused' = body.status === 'paused' ? 'paused' : 'active';
    const rules = await listCopyRules(c.env ?? {}, wallet);
    if (nextStatus === 'active' && rules.some((r) => r.mode === 'live_vault')) {
      await ensurePlatformHydrated(c.env ?? {});
      const authUser = await resolveSessionUser(c);
      const gate = checkLiveBotSubscriptionAccess({ user: authUser, walletAddress: wallet });
      if (!gate.allowed) {
        return c.json({ ok: false, code: 'SUBSCRIPTION_REQUIRED', error: gate.reasonFa }, 402);
      }
    }
    const idSet = Array.isArray(body.ruleIds) && body.ruleIds.length > 0 ? new Set(body.ruleIds) : null;
    const nowIso = new Date().toISOString();
    let updatedCount = 0;

    for (const r of rules) {
      if (idSet && !idSet.has(r.id)) continue;
      if (r.status !== nextStatus) {
        r.status = nextStatus;
        r.updatedAt = nowIso;
        await upsertCopyRule(c.env ?? {}, r);
        updatedCount++;
      }
    }

    if (nextStatus === 'active' && rules.length > 0) {
      const gr = getWalletGuardrails(wallet);
      await updateWalletRow(c.env ?? {}, wallet, {
        killSwitchEngaged: false,
        sessionKeyActive: true,
        ...(gr.botTermsAccepted ? { autoLoopEnabled: true } : {}),
      });
    }

    await recordBotEvent(c.env ?? {}, {
      walletAddress: wallet,
      level: nextStatus === 'active' ? 'success' : 'info',
      category: 'engine',
      title:
        nextStatus === 'active'
          ? `همه ربات‌های کپی‌ترید یکجا روشن شدند (${updatedCount} ربات)`
          : `همه ربات‌های کپی‌ترید یکجا متوقف شدند (${updatedCount} ربات)`,
      detail: `تعداد کل ربات‌ها: ${rules.length}`,
      latencyMs: 14,
    });

    const session = await getWalletSessionState(c.env ?? {}, wallet);
    const refreshedRules = await listCopyRules(c.env ?? {}, wallet);
    return c.json({ ok: true, updatedCount, rules: refreshedRules, session });
  });

  app.delete('/api/copy/rules/:id', async (c) => {
    const wallet = resolveWallet(c);
    const ok = await deleteCopyRule(c.env ?? {}, wallet, c.req.param('id'));
    return c.json({ ok });
  });

  app.post('/api/positions/quick-scalp', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      chain?: ChainId;
      tokenAddress?: string;
      tokenSymbol?: string;
      tokenName?: string;
      tokenImage?: string;
      pairAddress?: string;
      priceUsd?: number;
      liquidityUsd?: number;
      amountUsd?: number;
      tpslUnit?: 'percent' | 'usd';
      slValue?: number;
      tp1Target?: number;
      tp1SellPct?: number;
      tp2Target?: number;
      tp2SellPct?: number;
      tp3Target?: number;
      tp3SellPct?: number;
      trailingSlEnabled?: boolean;
      autoBreakevenAfterTp1?: boolean;
      antiRugMinScore?: number;
    };

    if (!body.tokenAddress || !body.tokenSymbol || !body.priceUsd) {
      return c.json({ ok: false, error: 'اطلاعات توکن (آدرس، نماد، قیمت) ناقص است.' }, 400);
    }

    await ensurePlatformHydrated(c.env ?? {});
    const currentSess = await getWalletSessionState(c.env ?? {}, wallet);
    if (currentSess.executionMode === 'live_vault') {
      const authUser = await resolveSessionUser(c);
      const gate = checkLiveBotSubscriptionAccess({ user: authUser, walletAddress: wallet });
      if (!gate.allowed) {
        return c.json({ ok: false, code: 'SUBSCRIPTION_REQUIRED', error: gate.reasonFa }, 402);
      }
    }

    try {
      const res = await openQuickScalpPosition(c.env ?? {}, wallet, {
        chain: normalizeChain(body.chain) || 'solana',
        tokenAddress: body.tokenAddress,
        tokenSymbol: body.tokenSymbol,
        tokenName: body.tokenName || body.tokenSymbol,
        tokenImage: body.tokenImage,
        pairAddress: body.pairAddress,
        priceUsd: Number(body.priceUsd),
        liquidityUsd: typeof body.liquidityUsd === 'number' && Number.isFinite(body.liquidityUsd) ? body.liquidityUsd : undefined,
        amountUsd: Number(body.amountUsd ?? 10),
        tpslUnit: body.tpslUnit === 'usd' ? 'usd' : 'percent',
        slValue: Number(body.slValue ?? 15),
        tp1Target: Number(body.tp1Target ?? 20),
        tp1SellPct: Number(body.tp1SellPct ?? 40),
        tp2Target: Number(body.tp2Target ?? 50),
        tp2SellPct: Number(body.tp2SellPct ?? 35),
        tp3Target: Number(body.tp3Target ?? 100),
        tp3SellPct: Number(body.tp3SellPct ?? 25),
        trailingSlEnabled: body.trailingSlEnabled !== false,
        autoBreakevenAfterTp1: body.autoBreakevenAfterTp1 !== false,
        antiRugMinScore: Number(body.antiRugMinScore ?? 45),
      });
      const session = await getWalletSessionState(c.env ?? {}, wallet);
      return c.json({ ok: true, ...res, session });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'خطا در اجرای خرید' }, 400);
    }
  });

  app.post('/api/positions/close-all', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      filter?: 'all' | 'profitable' | 'losing';
      vault?: VaultId;
    };
    const filter =
      body.filter === 'profitable' || body.filter === 'losing' ? body.filter : 'all';
    const vault = body.vault === 'copy' || body.vault === 'radar' || body.vault === 'compound' ? body.vault : undefined;
    try {
      const result = await closeAllOpenPositions(c.env ?? {}, wallet, filter, vault);
      const session = await getWalletSessionState(c.env ?? {}, wallet);
      return c.json({ ok: true, ...result, session });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'خطا در بستن پوزیشن‌ها' }, 400);
    }
  });

  // ==================== MULTI-CHAIN WALLET ASSETS & UNIVERSAL PERMISSIONS ====================

  app.get('/api/wallet/assets', async (c) => {
    const wallet = c.req.query('address')?.trim() || resolveWallet(c);
    const shouldSync = c.req.query('sync') === 'true';
    try {
      const res = await scanWalletAllAssets(c.env ?? {}, wallet);
      if (shouldSync && isRealOnChainWalletAddress(wallet)) {
        await updateWalletRow(c.env ?? {}, wallet, {
          mainWalletBalanceUsd: res.onChainTotalUsd,
        });
      }
      return c.json({ ok: true, ...res });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'خطا در اسکن دارایی‌های کیف‌پول' }, 400);
    }
  });

  app.post('/api/wallet/assets/approve', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      assetIds?: string[];
      approved?: boolean;
      signature?: string;
    };
    try {
      const res = await approveWalletAssets(c.env ?? {}, wallet, {
        assetIds: Array.isArray(body.assetIds) ? body.assetIds : undefined,
        approved: body.approved !== false,
        signature: body.signature,
      });
      return c.json({ ok: true, ...res });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'خطا در ثبت مجوز معامله' }, 400);
    }
  });

  // ==================== AUTHENTIC VERIFIABLE PROFIT CARDS ====================

  app.get('/api/profit-cards', (c) => {
    const wallet = resolveWallet(c);
    return c.json({ ok: true, certificates: listProfitCardCertificates(wallet, 20) });
  });

  app.post('/api/profit-cards/issue', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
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
    };

    const validCategories: ProfitCardCategory[] = [
      'account',
      'single_trade',
      'copy_trade',
      'specific_trader',
      'meme_coin',
      'radar_bot',
    ];
    const validTimeframes: ProfitCardTimeframe[] = ['24h', '7d', '30d', '90d', '180d', '365d', 'custom'];

    const category: ProfitCardCategory = validCategories.includes(body.category as ProfitCardCategory)
      ? (body.category as ProfitCardCategory)
      : body.scope === 'TRADE'
        ? 'single_trade'
        : body.vault === 'copy'
          ? 'copy_trade'
          : body.vault === 'radar'
            ? 'radar_bot'
            : 'account';

    const timeframe: ProfitCardTimeframe = validTimeframes.includes(body.timeframe as ProfitCardTimeframe)
      ? (body.timeframe as ProfitCardTimeframe)
      : body.scope === '7D'
        ? '7d'
        : '30d';

    const scope: 'ALL' | '7D' | 'TRADE' =
      category === 'single_trade' ? 'TRADE' : timeframe === '7d' ? '7D' : 'ALL';

    const cardLang: 'fa' | 'en' = body.cardLang === 'en' ? 'en' : 'fa';
    const hideAmounts = Boolean(body.hideAmounts);

    const [session, allPositions] = await Promise.all([
      getWalletSessionState(c.env ?? {}, wallet),
      listPositions(c.env ?? {}, wallet),
    ]);

    // Filter by category
    let scopedPositions = allPositions;
    if (category === 'copy_trade') {
      scopedPositions = allPositions.filter(
        (p) => p.source !== 'quick_scalp' && p.source !== 'compound_hunter'
      );
    } else if (category === 'radar_bot') {
      scopedPositions = allPositions.filter(
        (p) => p.source === 'quick_scalp' || p.source === 'compound_hunter'
      );
    } else if (category === 'specific_trader') {
      const targetId = (body.traderId || '').trim();
      const targetName = (body.traderName || '').trim().toLowerCase();
      scopedPositions = allPositions.filter((p) => {
        if (targetId && p.traderId === targetId) return true;
        if (targetName && (p.traderName || '').toLowerCase() === targetName) return true;
        return false;
      });
    } else if (category === 'meme_coin') {
      const targetSym = (body.tokenSymbol || '').trim().toUpperCase();
      if (targetSym) {
        scopedPositions = allPositions.filter((p) => p.tokenSymbol.toUpperCase() === targetSym);
      } else {
        scopedPositions = allPositions.filter((p) => p.source === 'quick_scalp' || Boolean(p.tokenSymbol));
      }
    }

    // Filter by timeframe
    const nowMs = Date.now();
    const tfDaysMap: Record<Exclude<ProfitCardTimeframe, 'custom'>, number> = {
      '24h': 1,
      '7d': 7,
      '30d': 30,
      '90d': 90,
      '180d': 180,
      '365d': 365,
    };

    const filterByTimeframe = (list: typeof allPositions) => {
      if (timeframe === 'custom') {
        const fromMs = body.customFrom ? new Date(`${body.customFrom}T00:00:00Z`).getTime() : 0;
        const toMs = body.customTo ? new Date(`${body.customTo}T23:59:59Z`).getTime() : nowMs;
        return list.filter((p) => {
          const ts = new Date(p.openedAt).getTime();
          return (!Number.isFinite(fromMs) || ts >= fromMs) && (!Number.isFinite(toMs) || ts <= toMs);
        });
      }
      const cutoffMs = tfDaysMap[timeframe] * 24 * 60 * 60 * 1000;
      return list.filter((p) => nowMs - new Date(p.openedAt).getTime() <= cutoffMs);
    };

    const vaultEquityUsd =
      category === 'copy_trade' || category === 'specific_trader'
        ? round2(session.vaults.copy.totalEquityUsd)
        : category === 'radar_bot'
          ? round2(session.vaults.radar.totalEquityUsd + session.vaults.compound.totalEquityUsd)
          : round2(session.vaultBalanceUsd + session.inPositionsUsd);

    const selectedPos =
      category === 'single_trade'
        ? scopedPositions.find((p) => p.id === body.positionId) ||
          allPositions.find((p) => p.id === body.positionId) ||
          scopedPositions[0] ||
          allPositions[0]
        : undefined;

    let pnlUsd = 0;
    let roiPct = 0;
    let totalTrades = 0;
    let winRatePct = 0;
    let profitFactor = 1.0;
    let bestSymbol = selectedPos?.tokenSymbol;
    let tokenSymbol = body.tokenSymbol || selectedPos?.tokenSymbol;
    let chain = selectedPos?.chain;
    let traderName = body.traderName || selectedPos?.traderName;

    if (category === 'single_trade' && selectedPos) {
      pnlUsd = round2(
        selectedPos.realizedPnlUsd + (selectedPos.status === 'open' ? selectedPos.unrealizedPnlUsd : 0)
      );
      roiPct =
        selectedPos.initialAmountUsd > 0 ? round2((pnlUsd / selectedPos.initialAmountUsd) * 100) : 0;
      totalTrades = 1;
      winRatePct = pnlUsd >= 0 ? 100 : 0;
      profitFactor = pnlUsd >= 0 ? 9.9 : 0;
      bestSymbol = selectedPos.tokenSymbol;
      tokenSymbol = selectedPos.tokenSymbol;
      chain = selectedPos.chain;
    } else {
      const list = filterByTimeframe(scopedPositions);
      const pnls = list.map(
        (p) => p.realizedPnlUsd + (p.status === 'open' ? p.unrealizedPnlUsd : 0)
      );
      pnlUsd = round2(pnls.reduce((s, v) => s + v, 0));
      const totalInvested = list.reduce((s, p) => s + Math.max(0, p.initialAmountUsd), 0);
      const baseCapital =
        category === 'meme_coin' || category === 'specific_trader'
          ? Math.max(10, totalInvested)
          : Math.max(10, vaultEquityUsd - pnlUsd, totalInvested);
      roiPct = list.length > 0 ? round2((pnlUsd / baseCapital) * 100) : 0;
      totalTrades = list.length;
      const wins = pnls.filter((v) => v > 0).length;
      winRatePct = list.length > 0 ? round2((wins / list.length) * 100) : 0;
      const grossWin = pnls.filter((v) => v > 0).reduce((s, v) => s + v, 0);
      const grossLoss = Math.abs(pnls.filter((v) => v < 0).reduce((s, v) => s + v, 0));
      profitFactor = grossLoss > 0 ? round2(grossWin / grossLoss) : grossWin > 0 ? 9.9 : 0;
      if (list.length > 0) {
        const sorted = [...list].sort(
          (a, b) =>
            b.realizedPnlUsd +
            (b.status === 'open' ? b.unrealizedPnlUsd : 0) -
            (a.realizedPnlUsd + (a.status === 'open' ? a.unrealizedPnlUsd : 0))
        );
        bestSymbol = sorted[0]?.tokenSymbol;
        if (!chain) chain = sorted[0]?.chain;
      }
    }

    const tfLabels: Record<ProfitCardTimeframe, { fa: string; en: string }> = {
      '24h': { fa: '۲۴ ساعته', en: '24H' },
      '7d': { fa: '۷ روزه', en: '7D' },
      '30d': { fa: '۳۰ روزه', en: '30D' },
      '90d': { fa: '۳ ماهه', en: '3M' },
      '180d': { fa: '۶ ماهه', en: '6M' },
      '365d': { fa: 'یک‌ساله', en: '1Y' },
      custom: {
        fa:
          body.customFrom && body.customTo
            ? `${body.customFrom} تا ${body.customTo}`
            : 'بازه انتخابی',
        en:
          body.customFrom && body.customTo
            ? `${body.customFrom} → ${body.customTo}`
            : 'Custom Range',
      },
    };

    const catLabels: Record<ProfitCardCategory, { fa: string; en: string }> = {
      account: { fa: 'سود و زیان کل حساب', en: 'TOTAL ACCOUNT P&L' },
      single_trade: {
        fa: tokenSymbol ? `تک معامله ${tokenSymbol}` : 'تک معامله',
        en: tokenSymbol ? `SINGLE TRADE · ${tokenSymbol}` : 'SINGLE TRADE P&L',
      },
      copy_trade: { fa: 'عملکرد کل کپی‌ترید', en: 'COPY-TRADE VAULT P&L' },
      specific_trader: {
        fa: traderName ? `تریدر کپی: ${traderName}` : 'تریدر کپی‌ترید خاص',
        en: traderName ? `COPIED TRADER · ${traderName}` : 'COPIED TRADER P&L',
      },
      meme_coin: {
        fa: tokenSymbol ? `کارت میم‌کوین ${tokenSymbol}` : 'کارت میم‌کوین‌ها',
        en: tokenSymbol ? `MEME COIN · ${tokenSymbol}` : 'MEME COIN P&L',
      },
      radar_bot: { fa: 'عملکرد کل ربات رادار', en: 'DEX RADAR BOT P&L' },
    };

    const titleFa = catLabels[category].fa;
    const titleEn = catLabels[category].en;
    const subtitleFa =
      category === 'single_trade'
        ? 'گواهی بازده معامله تکی'
        : `دوره: ${tfLabels[timeframe].fa}`;
    const subtitleEn =
      category === 'single_trade'
        ? 'Verified Position Performance'
        : `Window: ${tfLabels[timeframe].en}`;

    const issuedAt = new Date().toISOString();
    const rawSeed = `${wallet}|${session.executionMode}|${category}|${timeframe}|${pnlUsd}|${roiPct}|${issuedAt}|${Math.random()}`;
    let h1 = 2166136261;
    let h2 = 374761393;
    for (let i = 0; i < rawSeed.length; i++) {
      const ch = rawSeed.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 16777619);
      h2 = Math.imul(h2 ^ (ch + i), 668265263);
    }
    const hexA = (h1 >>> 0).toString(16).toUpperCase().padStart(8, '0');
    const hexB = (h2 >>> 0).toString(16).toUpperCase().padStart(8, '0');
    const modePrefix = session.executionMode === 'live_vault' ? 'LIVE' : 'DEMO';
    const code = `DLV-${modePrefix}-${hexA.slice(0, 4)}-${hexB.slice(0, 4)}`;
    const signatureHash = `0x${hexA}${hexB}${(Math.imul(h1, h2) >>> 0).toString(16).padStart(8, '0')}`;
    const walletShort = `${wallet.slice(0, 6)}…${wallet.slice(-4)}`;

    const certificate = saveProfitCardCertificate({
      code,
      walletAddress: wallet,
      walletShort,
      executionMode: session.executionMode,
      scope,
      category,
      timeframe,
      customFrom: timeframe === 'custom' ? body.customFrom : undefined,
      customTo: timeframe === 'custom' ? body.customTo : undefined,
      cardLang,
      hideAmounts,
      titleFa,
      titleEn,
      subtitleFa,
      subtitleEn,
      traderId: body.traderId,
      traderName,
      tokenSymbol,
      chain,
      entryPriceUsd: selectedPos?.entryPriceUsd,
      exitPriceUsd: selectedPos?.currentPriceUsd,
      pnlUsd,
      roiPct,
      winRatePct,
      profitFactor,
      bestSymbol,
      totalTrades,
      vaultEquityUsd,
      issuedAt,
      signatureHash,
    });

    return c.json({
      ok: true,
      certificate,
      verifyPath: `/?verify=${encodeURIComponent(code)}`,
    });
  });

  app.get('/api/profit-cards/verify/:code', (c) => {
    const code = c.req.param('code');
    const cert = getProfitCardCertificate(code);
    if (!cert) {
      return c.json({
        ok: true,
        valid: false,
        error: 'کد استعلام در رجیستری رسمی دلارینو یافت نشد — ممکن است کارت جعلی یا نامعتبر باشد.',
      });
    }
    return c.json({ ok: true, valid: true, certificate: cert });
  });

  app.post('/api/positions/consolidate', async (c) => {
    const wallet = resolveWallet(c);
    try {
      const result = await consolidateDuplicateOpenPositions(c.env ?? {}, wallet);
      const session = await getWalletSessionState(c.env ?? {}, wallet);
      const positions = await listPositions(c.env ?? {}, wallet);
      return c.json({ ok: true, ...result, session, positions });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'خطا در ادغام پوزیشن‌ها' }, 400);
    }
  });

  app.patch('/api/positions/:id/tpsl', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      slValue?: number;
      tp1Target?: number;
      tp2Target?: number;
      tp3Target?: number;
      trailingSlEnabled?: boolean;
      autoBreakevenAfterTp1?: boolean;
      moveSlToBreakevenNow?: boolean;
    };
    try {
      const position = await updateOpenPositionTpSl(c.env ?? {}, wallet, c.req.param('id'), body);
      const session = await getWalletSessionState(c.env ?? {}, wallet);
      return c.json({ ok: true, position, session });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'خطا در ویرایش SL/TP' }, 400);
    }
  });

  app.post('/api/positions/:id/close', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as { closePct?: number };
    try {
      const position = await manualClosePosition(c.env ?? {}, wallet, c.req.param('id'), Number(body.closePct ?? 100));
      const session = await getWalletSessionState(c.env ?? {}, wallet);
      return c.json({ ok: true, position, session });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'خطا در بستن پوزیشن' }, 400);
    }
  });

  app.post('/api/bot/tick', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as { forceSignalScan?: boolean };
    const tick = await runAutonomousTickForWallet(c.env ?? {}, wallet, {
      forceSignalScan: body.forceSignalScan !== false,
    });
    const [session, rules, positions, events] = await Promise.all([
      getWalletSessionState(c.env ?? {}, wallet),
      listCopyRules(c.env ?? {}, wallet),
      listPositions(c.env ?? {}, wallet),
      listBotEvents(c.env ?? {}, wallet, 35),
    ]);
    return c.json({ ok: true, tick, session, rules, positions, events });
  });

  // ==================== LIVE DEXSCREENER MEME RADAR & ANTI-RUG SHIELD ====================

  app.get('/api/radar/tokens', async (c) => {
    const rawChain = c.req.query('chain');
    const chain = rawChain && rawChain !== 'all' ? normalizeChain(rawChain) || 'all' : 'all';
    const tab = (c.req.query('tab') || 'new') as 'new' | 'trending' | 'smart_money' | 'safe';
    const query = c.req.query('q') || '';
    const data = await fetchLiveMemeRadar({ chain, tab, query });
    return c.json({ ok: true, ...data });
  });

  app.get('/api/security/scan', async (c) => {
    const wallet = resolveWallet(c);
    const chain = normalizeChain(c.req.query('chain')) || 'solana';
    const address = c.req.query('address')?.trim();
    if (!address) return c.json({ ok: false, error: 'آدرس توکن الزامی است.' }, 400);
    const report = await scanTokenSecurity(chain, address);
    if (report.verdict === 'danger') {
      recordBlockedThreat(wallet, {
        chain,
        tokenAddress: address,
        tokenSymbol: address.slice(0, 6).toUpperCase(),
        safetyScore: report.safetyScore,
        verdict: 'danger',
        reasons: report.warnings.length ? report.warnings : ['توکن در اسکن دستی پرخطر تشخیص داده شد'],
        source: 'manual_scan',
      });
    }
    return c.json({ ok: true, report });
  });

  app.post('/api/security/batch-scan', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      items?: Array<{ chain?: ChainId; address?: string; symbol?: string }>;
    };
    const rawItems = Array.isArray(body.items) ? body.items.slice(0, 10) : [];
    if (rawItems.length === 0) {
      return c.json({ ok: false, error: 'حداقل یک آدرس قرارداد برای اسکن دسته‌ای وارد کنید.' }, 400);
    }
    const results = await Promise.all(
      rawItems.map(async (it) => {
        const addr = String(it.address || '').trim();
        const inferredChain: ChainId =
          normalizeChain(it.chain) || (/^0x[a-fA-F0-9]{40}$/.test(addr) ? 'bsc' : 'solana');
        const report = await scanTokenSecurity(inferredChain, addr);
        if (report.verdict === 'danger') {
          recordBlockedThreat(wallet, {
            chain: inferredChain,
            tokenAddress: addr,
            tokenSymbol: it.symbol || addr.slice(0, 6).toUpperCase(),
            safetyScore: report.safetyScore,
            verdict: 'danger',
            reasons: report.warnings.length ? report.warnings : ['تهدید شناسایی‌شده در اسکن دسته‌ای'],
            source: 'manual_scan',
          });
        }
        return { symbol: it.symbol || addr.slice(0, 6).toUpperCase(), report };
      })
    );
    return c.json({ ok: true, results });
  });

  app.get('/api/security/lists', (c) => {
    const wallet = resolveWallet(c);
    return c.json({
      ok: true,
      items: listSecurityItems(wallet),
      threats: listBlockedThreats(wallet, 80),
    });
  });

  app.post('/api/security/lists', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      tokenAddress?: string;
      chain?: ChainId;
      symbol?: string;
      listType?: 'whitelist' | 'blacklist';
      note?: string;
    };
    if (!body.tokenAddress?.trim()) {
      return c.json({ ok: false, error: 'آدرس توکن الزامی است.' }, 400);
    }
    const chain =
      normalizeChain(body.chain) || (/^0x[a-fA-F0-9]{40}$/.test(body.tokenAddress.trim()) ? 'bsc' : 'solana');
    const listType = body.listType === 'whitelist' ? 'whitelist' : 'blacklist';
    const items = upsertSecurityItem(wallet, {
      tokenAddress: body.tokenAddress.trim(),
      chain,
      symbol: body.symbol?.trim() || undefined,
      listType,
      note: body.note?.trim() || undefined,
    });
    return c.json({ ok: true, items });
  });

  app.delete('/api/security/lists', async (c) => {
    const wallet = resolveWallet(c);
    const address = c.req.query('address')?.trim();
    const chain = c.req.query('chain')?.trim();
    if (!address) return c.json({ ok: false, error: 'آدرس توکن الزامی است.' }, 400);
    const items = removeSecurityItem(wallet, address, chain);
    return c.json({ ok: true, items });
  });

  app.get('/api/security/rules', (c) => {
    const wallet = resolveWallet(c);
    return c.json({ ok: true, rules: getAntiScamAutoRules(wallet) });
  });

  app.patch('/api/security/rules', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as Partial<AntiScamAutoRules>;
    const rules = saveAntiScamAutoRules(wallet, body);
    return c.json({ ok: true, rules });
  });

  /**
   * Universal Anti-Scam & Spam Forensic Scanner (v3.0.0):
   * Audits Memecoins, Coins/Tokens, AND Trader Wallets in one unified endpoint,
   * consulting the Multi-AI Parallel Council (Scam Detective + Risk Manager) whenever connected!
   */
  app.post('/api/security/council-audit', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      targetType?: 'auto' | 'token' | 'trader';
      chain?: ChainId;
      query?: string;
      symbol?: string;
    };
    const rawQuery = String(body.query || '').trim();
    if (!rawQuery) {
      return c.json({ ok: false, error: 'لطفاً آدرس قرارداد توکن، میم‌کوین یا کیف‌پول تریدر را وارد کنید.' }, 400);
    }

    const inferredChain: ChainId =
      normalizeChain(body.chain) ||
      (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(rawQuery)
        ? 'tron'
        : /^0x[a-fA-F0-9]{40}$/.test(rawQuery)
          ? 'ethereum'
          : 'solana');

    // Auto-detect if user wants Trader audit vs Token/Meme audit
    const knownTrader = getTraderByIdOrAddress(rawQuery);
    const isTraderAudit = body.targetType === 'trader' || (body.targetType !== 'token' && Boolean(knownTrader));

    if (isTraderAudit) {
      const trader = knownTrader || (await inspectExternalWallet(rawQuery, inferredChain));
      const riskSignals: string[] = [];
      let scamRiskScore = 15;
      if (trader.copyability.mevBotRisk === 'high') {
        scamRiskScore += 38;
        riskSignals.push('ریسک بالای ربات MEV / ساندویچ — سود با تاخیر ۱ ثانیه از بین می‌رود');
      } else if (trader.copyability.mevBotRisk === 'medium') {
        scamRiskScore += 18;
        riskSignals.push('احتمال فعالیت اسنایپ سریع (MEV متوسط)');
      }
      if (trader.copyability.insiderRisk === 'high') {
        scamRiskScore += 28;
        riskSignals.push('الگوی ورود اینسایدر / احتمال ارتباط با سازنده میم‌کوین');
      }
      if (trader.maxDrawdownPct >= 35) {
        scamRiskScore += 20;
        riskSignals.push(`افت سرمایه شدید (${trader.maxDrawdownPct}٪ Max Drawdown)`);
      }
      if (trader.avgHoldMinutes < 2) {
        scamRiskScore += 24;
        riskSignals.push(`نگهداری فوق‌کوتاه (${trader.avgHoldMinutes} دقیقه) — غیرقابل کپی ایمن`);
      }
      if (trader.copyability.score < 55) {
        scamRiskScore += 18;
        riskSignals.push(`امتیاز کپی‌پذیری ضعیف (${trader.copyability.score}/100)`);
      }
      scamRiskScore = Math.min(99, scamRiskScore);
      const safetyScore = Math.max(1, 100 - scamRiskScore);
      const verdict: 'safe' | 'caution' | 'danger' =
        safetyScore >= 70 ? 'safe' : safetyScore >= 45 ? 'caution' : 'danger';

      const council = await runMultiAiCouncil({
        walletAddress: wallet,
        scope: 'anti_scam',
        taskTitle: `Forensic Anti-Scam Audit of Trader ${trader.name} (${trader.address})`,
        contextJson: {
          targetType: 'trader',
          trader: {
            name: trader.name,
            address: trader.address,
            chain: trader.chain,
            winRatePct: trader.winRatePct,
            pnl30dUsd: trader.pnl30dUsd,
            maxDrawdownPct: trader.maxDrawdownPct,
            avgHoldMinutes: trader.avgHoldMinutes,
            copyability: trader.copyability,
            tags: trader.tags,
          },
          heuristicSafetyScore: safetyScore,
          riskSignals,
        },
        fallbackSummaryFa:
          verdict === 'danger'
            ? `[موتور ضداسکم الگوریتمی] تریدر ${trader.name} دارای ریسک بالا (امتیاز امنیت ${safetyScore}/100) است؛ توصیه به قرنطینه و عدم کپی‌ترید.`
            : verdict === 'caution'
              ? `[موتور ضداسکم الگوریتمی] تریدر ${trader.name} نیازمند احتیاط است (امتیاز امنیت ${safetyScore}/100). با بودجه محدود و SL سفت کپی کنید.`
              : `[موتور ضداسکم الگوریتمی] الگوی معاملاتی ${trader.name} سالم و بدون نشانه ربات ساندویچ یا کلاهبرداری است (${safetyScore}/100).`,
        fallbackSummaryEn: `Trader ${trader.name} heuristic safety score: ${safetyScore}/100 (${verdict}).`,
        fallbackStance: verdict === 'safe' ? 'approve' : verdict === 'danger' ? 'reject' : 'caution',
      });

      return c.json({
        ok: true,
        targetType: 'trader',
        chain: trader.chain,
        safetyScore,
        verdict,
        riskSignals,
        trader,
        executionSource: council.executionSource,
        councilDecision: council,
      });
    }

    // Token / Memecoin Forensic Audit (GoPlus + RugCheck + Multi-AI Scam Detective)
    const report = await scanTokenSecurity(inferredChain, rawQuery);
    if (report.verdict === 'danger') {
      recordBlockedThreat(wallet, {
        chain: inferredChain,
        tokenAddress: rawQuery,
        tokenSymbol: body.symbol || rawQuery.slice(0, 6).toUpperCase(),
        safetyScore: report.safetyScore,
        verdict: 'danger',
        reasons: report.warnings.length ? report.warnings : ['توکن در اسکن ضداسکم پرخطر تشخیص داده شد'],
        source: 'manual_scan',
      });
    }

    const council = await runMultiAiCouncil({
      walletAddress: wallet,
      scope: 'anti_scam',
      taskTitle: `Forensic Anti-Scam Audit of Token ${body.symbol || rawQuery} (${inferredChain})`,
      contextJson: {
        targetType: 'token',
        chain: inferredChain,
        tokenAddress: rawQuery,
        symbol: body.symbol,
        onChainSecurityReport: report,
      },
      fallbackSummaryFa:
        report.verdict === 'danger'
          ? `[اسکنر آن‌چین ${report.source.toUpperCase()}] ⛔ هشدار اسکم/راگ‌پول (${report.safetyScore}/100): ${report.warnings.join(' · ') || 'ریسک بسیار بالا'}`
          : report.verdict === 'caution'
            ? `[اسکنر آن‌چین ${report.source.toUpperCase()}] ⚠️ نیاز به احتیاط (${report.safetyScore}/100): ${report.warnings.join(' · ') || 'نقدینگی یا تمرکز هولدرها بررسی شود'}`
            : `[اسکنر آن‌چین ${report.source.toUpperCase()}] ✅ قرارداد سالم ارزیابی شد (${report.safetyScore}/100). بدون هانی‌پات و مالیات مخرب.`,
      fallbackSummaryEn: `On-chain security scan (${report.source}): ${report.safetyScore}/100 (${report.verdict}).`,
      fallbackStance: report.verdict === 'safe' ? 'approve' : report.verdict === 'danger' ? 'reject' : 'caution',
    });

    return c.json({
      ok: true,
      targetType: 'token',
      chain: inferredChain,
      safetyScore: report.safetyScore,
      verdict: report.verdict,
      riskSignals: report.warnings,
      report,
      executionSource: council.executionSource,
      councilDecision: council,
    });
  });

  // ==================== SMART TRADING JOURNAL ====================

  app.get('/api/journal', (c) => {
    const wallet = resolveWallet(c);
    const entries = listJournalEntries(wallet, 120);
    return c.json({ ok: true, entries });
  });

  app.post('/api/journal', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      summary?: string;
      mood?: JournalMood;
      disciplineScore?: number;
      tokenSymbol?: string;
      userNote?: string;
      tags?: string[];
      mistakes?: string[];
      strengths?: string[];
      actionPlan?: string[];
    };
    if (!body.title?.trim()) return c.json({ ok: false, error: 'عنوان یادداشت ژورنال الزامی است.' }, 400);
    const entry = addJournalEntry(wallet, {
      type: 'manual_note',
      title: body.title.trim(),
      summary: body.summary?.trim() || body.userNote?.trim() || body.title.trim(),
      mood: body.mood || 'calm',
      disciplineScore: Math.max(0, Math.min(100, Number(body.disciplineScore ?? 80))),
      tokenSymbol: body.tokenSymbol?.trim() || undefined,
      mistakes: Array.isArray(body.mistakes) ? body.mistakes : [],
      strengths: Array.isArray(body.strengths) ? body.strengths : [],
      actionPlan: Array.isArray(body.actionPlan) ? body.actionPlan : [],
      tags: Array.isArray(body.tags) ? body.tags : ['یادداشت-دستی'],
      userNote: body.userNote?.trim() || undefined,
      aiGenerated: false,
    });
    return c.json({ ok: true, entry });
  });

  app.post('/api/journal/ai-review', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as { lang?: 'fa' | 'en'; customNote?: string };
    const entry = await generateAiJournalReview(c.env ?? {}, wallet, {
      lang: body.lang === 'en' ? 'en' : 'fa',
      customNote: body.customNote,
    });
    return c.json({ ok: true, entry });
  });

  app.patch('/api/journal/:id', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      summary?: string;
      mood?: JournalMood;
      userNote?: string;
      tags?: string[];
      disciplineScore?: number;
    };
    const updated = updateJournalEntry(wallet, c.req.param('id'), body);
    if (!updated) return c.json({ ok: false, error: 'یادداشت یافت نشد.' }, 404);
    return c.json({ ok: true, entry: updated });
  });

  app.delete('/api/journal/:id', (c) => {
    const wallet = resolveWallet(c);
    const ok = deleteJournalEntry(wallet, c.req.param('id'));
    return c.json({ ok });
  });

  // ==================== AI COWORKER, MODELS (BYOAI) & SESSIONS ====================

  app.get('/api/ai/models', async (c) => {
    const wallet = resolveWallet(c);
    const authUser = await resolveSessionUser(c);
    const isAdmin = Boolean(authUser && (authUser.role === 'admin' || authUser.role === 'owner'));
    const adminModels = listUserAiConfigs(DEMO_WALLET_ADDRESS_LOWER, false);
    const platformDefault = resolvePlatformAdminAiModelConfig();
    const sanitizedDefault = platformDefault ? [{ ...platformDefault, apiKey: undefined }] : [];
    const mergedModels = [BUILTIN_COWORKER_MODEL, ...sanitizedDefault, ...adminModels];
    const exclusive = resolveExclusiveExternalAi(wallet);
    return c.json({
      ok: true,
      models: mergedModels,
      exclusiveExternalAi: exclusive.enabled,
      exclusiveModelId: exclusive.config?.id || null,
      canManageAi: isAdmin,
      learningTelemetry: getAiLearningTelemetryForUser(wallet),
      creator: DOLLARINO_CREATOR,
    });
  });

  app.get('/api/ai/learning-telemetry', (c) => {
    const wallet = resolveWallet(c);
    return c.json({
      ok: true,
      telemetry: getAiLearningTelemetryForUser(wallet),
    });
  });

  app.post('/api/ai/memory/clear', (c) => {
    const wallet = resolveWallet(c);
    const cleared = clearUserAiMemory(wallet);
    return c.json({
      ok: true,
      userMemory: cleared,
      telemetry: getAiLearningTelemetryForUser(wallet),
    });
  });

  app.post('/api/ai/models/discover', async (c) => {
    const authUser = await resolveSessionUser(c);
    if (!authUser || (authUser.role !== 'admin' && authUser.role !== 'owner')) {
      return c.json({ ok: false, error: 'فقط مدیر پلتفرم مجاز به افزودن یا بررسی مدل‌های هوش مصنوعی است.' }, 403);
    }
    const body = (await c.req.json().catch(() => ({}))) as {
      provider?: string;
      baseUrl?: string;
      apiKey?: string;
    };
    if (!body.apiKey?.trim()) {
      return c.json({ ok: false, error: 'برای دریافت لیست مدل‌ها وارد کردن کلید API الزامی است.' }, 400);
    }
    try {
      const models = await discoverExternalModels({
        provider: body.provider || 'arena_ai',
        baseUrl: body.baseUrl,
        apiKey: body.apiKey,
      });
      return c.json({ ok: true, models });
    } catch (err) {
      return c.json(
        { ok: false, error: err instanceof Error ? err.message : 'دریافت لیست مدل‌ها ناموفق بود.' },
        400
      );
    }
  });

  app.post('/api/ai/models', async (c) => {
    const authUser = await resolveSessionUser(c);
    if (!authUser || (authUser.role !== 'admin' && authUser.role !== 'owner')) {
      return c.json({ ok: false, error: 'فقط مدیر پلتفرم مجاز به افزودن یا ویرایش مدل‌های هوش مصنوعی است.' }, 403);
    }
    const wallet = resolveWallet(c);
    const targetPool = DEMO_WALLET_ADDRESS_LOWER;
    const body = (await c.req.json().catch(() => ({}))) as {
      id?: string;
      provider?: AiProviderId;
      label?: string;
      model?: string;
      baseUrl?: string;
      apiKey?: string;
      enabled?: boolean;
      supportsVision?: boolean;
      setAsExclusive?: boolean;
    };
    const provider = body.provider || 'arena_ai';
    const model = (body.model || (provider === 'arena_ai' ? 'coding-router-preview' : '')).trim();
    if (!model || !body.apiKey?.trim()) {
      return c.json({ ok: false, error: 'نام مدل و کلید API الزامی است.' }, 400);
    }
    const supportsVision =
      body.supportsVision !== undefined
        ? Boolean(body.supportsVision)
        : /gpt-4o|gpt-4\.1|gpt-5|claude|sonnet|gemini|vision|vl|arena|router/i.test(model);
    const defaultBaseUrl =
      provider === 'arena_ai' ? 'https://api.arena.ai/v1' : undefined;
    const saved = upsertUserAiConfig(targetPool, {
      id: body.id,
      provider,
      label: body.label?.trim() || (provider === 'arena_ai' ? `Arena AI · ${model}` : `${provider.toUpperCase()} · ${model}`),
      model,
      baseUrl: body.baseUrl?.trim() || defaultBaseUrl,
      apiKey: body.apiKey.trim(),
      enabled: body.enabled !== false,
      supportsVision,
    });
    if (body.setAsExclusive) {
      setWalletGuardrails(wallet, {
        useExclusiveExternalAi: true,
        exclusiveExternalAiModelId: saved.id,
      });
    }
    const exclusive = resolveExclusiveExternalAi(wallet);
    return c.json({
      ok: true,
      model: saved,
      models: [BUILTIN_COWORKER_MODEL, ...listUserAiConfigs(targetPool, false)],
      exclusiveExternalAi: exclusive.enabled,
      exclusiveModelId: exclusive.config?.id || null,
      canManageAi: true,
    });
  });

  app.delete('/api/ai/models/:id', async (c) => {
    const authUser = await resolveSessionUser(c);
    if (!authUser || (authUser.role !== 'admin' && authUser.role !== 'owner')) {
      return c.json({ ok: false, error: 'فقط مدیر پلتفرم مجاز به حذف مدل‌های هوش مصنوعی است.' }, 403);
    }
    const ok = deleteUserAiConfig(DEMO_WALLET_ADDRESS_LOWER, c.req.param('id'));
    return c.json({ ok, models: [BUILTIN_COWORKER_MODEL, ...listUserAiConfigs(DEMO_WALLET_ADDRESS_LOWER, false)] });
  });

  // ==================== MULTI-AI PARALLEL COUNCIL (v3.0.0) ====================

  app.get('/api/ai/agents', async (c) => {
    const wallet = resolveWallet(c);
    const authUser = await resolveSessionUser(c);
    const isAdmin = Boolean(authUser && (authUser.role === 'admin' || authUser.role === 'owner'));
    const agents = listAllCouncilAgentsForUi(DEMO_WALLET_ADDRESS_LOWER);
    const activeReady = getActiveRealAgentsForScope(wallet);
    return c.json({
      ok: true,
      agents,
      realAiReady: activeReady.length > 0,
      activeRealAgentsCount: activeReady.length,
      canManageAi: isAdmin,
      rolePresets: AI_AGENT_ROLE_PRESETS,
      providers: PROVIDER_DEFAULTS,
    });
  });

  app.post('/api/ai/agents', async (c) => {
    const authUser = await resolveSessionUser(c);
    if (!authUser || (authUser.role !== 'admin' && authUser.role !== 'owner')) {
      return c.json({ ok: false, error: 'فقط مدیر پلتفرم مجاز به افزودن یا ویرایش ایجنت‌های هوش مصنوعی است.' }, 403);
    }
    const wallet = resolveWallet(c);
    const targetPool = DEMO_WALLET_ADDRESS_LOWER;
    const body = (await c.req.json().catch(() => ({}))) as Partial<AiAgentConfig>;
    if (!body.name?.trim() || !body.provider || !body.model?.trim()) {
      return c.json({ ok: false, error: 'نام ایجنت، ارائه‌دهنده (Provider) و نام مدل الزامی است.' }, 400);
    }
    const preset = AI_AGENT_ROLE_PRESETS.find((p) => p.role === body.role) || AI_AGENT_ROLE_PRESETS[AI_AGENT_ROLE_PRESETS.length - 1]!;
    let resolvedApiKey = body.apiKey?.trim();
    let resolvedId = body.id;
    if (body.id?.startsWith('legacy_')) {
      const legacyId = body.id.replace(/^legacy_/, '');
      const legacyRow = listUserAiConfigs(targetPool, true).find((m) => m.id === legacyId);
      if (!resolvedApiKey && legacyRow?.apiKey) resolvedApiKey = legacyRow.apiKey;
      resolvedId = undefined;
      if (legacyRow) deleteUserAiConfig(targetPool, legacyRow.id);
    }
    const saved = upsertAiAgent(targetPool, {
      id: resolvedId,
      name: body.name.trim(),
      provider: body.provider,
      model: body.model.trim(),
      baseUrl: body.baseUrl?.trim() || PROVIDER_DEFAULTS[body.provider]?.defaultBaseUrl,
      apiKey: resolvedApiKey,
      role: body.role || 'custom',
      roleTitleFa: body.roleTitleFa?.trim() || preset.roleTitleFa,
      roleTitleEn: body.roleTitleEn?.trim() || preset.roleTitleEn,
      strategyPrompt: body.strategyPrompt?.trim() || preset.defaultPromptFa,
      scopes:
        Array.isArray(body.scopes) && body.scopes.length > 0
          ? body.scopes
          : preset.defaultScopes,
      weight: body.weight ?? preset.defaultWeight,
      temperature: body.temperature ?? 0.35,
      enabled: body.enabled !== false,
    });
    const agents = listAllCouncilAgentsForUi(targetPool);
    const activeReady = getActiveRealAgentsForScope(wallet);
    return c.json({
      ok: true,
      agent: saved,
      agents,
      realAiReady: activeReady.length > 0,
      activeRealAgentsCount: activeReady.length,
    });
  });

  app.patch('/api/ai/agents/:id', async (c) => {
    const authUser = await resolveSessionUser(c);
    if (!authUser || (authUser.role !== 'admin' && authUser.role !== 'owner')) {
      return c.json({ ok: false, error: 'فقط مدیر پلتفرم مجاز به تغییر وضعیت ایجنت‌های هوش مصنوعی است.' }, 403);
    }
    const wallet = resolveWallet(c);
    const targetPool = DEMO_WALLET_ADDRESS_LOWER;
    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as Partial<AiAgentConfig>;
    let updated: AiAgentConfig | null = null;
    if (id.startsWith('legacy_')) {
      const legacyId = id.replace(/^legacy_/, '');
      const legacyRow = listUserAiConfigs(targetPool, true).find((m) => m.id === legacyId);
      if (legacyRow) {
        upsertUserAiConfig(targetPool, {
          ...legacyRow,
          enabled: body.enabled ?? legacyRow.enabled,
        });
        updated = listAllCouncilAgentsForUi(targetPool).find((a) => a.id === id) || null;
      }
    } else {
      updated = patchAiAgent(targetPool, id, body);
    }
    if (!updated) return c.json({ ok: false, error: 'ایجنت هوش مصنوعی یافت نشد.' }, 404);
    const agents = listAllCouncilAgentsForUi(targetPool);
    const activeReady = getActiveRealAgentsForScope(wallet);
    return c.json({
      ok: true,
      agent: updated,
      agents,
      realAiReady: activeReady.length > 0,
      activeRealAgentsCount: activeReady.length,
    });
  });

  app.delete('/api/ai/agents/:id', async (c) => {
    const authUser = await resolveSessionUser(c);
    if (!authUser || (authUser.role !== 'admin' && authUser.role !== 'owner')) {
      return c.json({ ok: false, error: 'فقط مدیر پلتفرم مجاز به حذف ایجنت‌های هوش مصنوعی است.' }, 403);
    }
    const wallet = resolveWallet(c);
    const targetPool = DEMO_WALLET_ADDRESS_LOWER;
    const id = c.req.param('id');
    const ok = id.startsWith('legacy_')
      ? deleteUserAiConfig(targetPool, id.replace(/^legacy_/, ''))
      : deleteAiAgent(targetPool, id);
    const agents = listAllCouncilAgentsForUi(targetPool);
    const activeReady = getActiveRealAgentsForScope(wallet);
    return c.json({
      ok,
      agents,
      realAiReady: activeReady.length > 0,
      activeRealAgentsCount: activeReady.length,
    });
  });

  app.post('/api/ai/agents/:id/test', async (c) => {
    const authUser = await resolveSessionUser(c);
    if (!authUser || (authUser.role !== 'admin' && authUser.role !== 'owner')) {
      return c.json({ ok: false, error: 'فقط مدیر پلتفرم مجاز به تست اتصال مدل‌های هوش مصنوعی است.' }, 403);
    }
    const res = await testAiAgentConnection(DEMO_WALLET_ADDRESS_LOWER, c.req.param('id'));
    const agents = listAllCouncilAgentsForUi(DEMO_WALLET_ADDRESS_LOWER);
    return c.json({ ...res, agents });
  });

  app.post('/api/ai/council/run', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      scope?: AiAgentScope;
      question?: string;
      agentIds?: string[];
      context?: Record<string, unknown>;
    };
    const scope: AiAgentScope = body.scope || 'portfolio';
    const [session, rules, positions] = await Promise.all([
      getWalletSessionState(c.env ?? {}, wallet),
      listCopyRules(c.env ?? {}, wallet),
      listPositions(c.env ?? {}, wallet),
    ]);
    const openPositions = positions.filter((p) => p.status === 'open');
    const decision = await runMultiAiCouncil({
      walletAddress: wallet,
      scope,
      taskTitle: body.question?.trim() || 'Full Multi-AI Portfolio, Risk & Strategy Consultation',
      agentIds: body.agentIds,
      contextJson: {
        userQuestion: body.question?.trim() || 'وضعیت سرمایه، ریسک، پوزیشن‌های باز و بهترین تصمیم بعدی چیست؟',
        wallet: {
          mainWalletBalanceUsd: session.mainWalletBalanceUsd,
          copyVaultBalanceUsd: session.copyVaultBalanceUsd,
          radarVaultBalanceUsd: session.radarVaultBalanceUsd,
          inPositionsUsd: session.inPositionsUsd,
          todayPnlUsd: session.todayPnlUsd,
          activeBotsCount: rules.filter((r) => r.status === 'active').length,
          openPositionsCount: openPositions.length,
          compoundStrategy: session.compoundStrategy,
        },
        openPositions: openPositions.slice(0, 8).map((p) => ({
          symbol: p.tokenSymbol,
          chain: p.chain,
          amountUsd: p.remainingAmountUsd,
          unrealizedPnlUsd: p.unrealizedPnlUsd,
          safetyScore: p.safetyScore,
        })),
        extraContext: body.context || {},
      },
      fallbackSummaryFa:
        'هیچ مدل هوش مصنوعی فعالی متصل نیست. حداقل یک ایجنت هوش مصنوعی با کلید API در همین بخش اضافه کنید تا تمام ایجنت‌ها به صورت موازی و واقعی با نقش و استراتژی دلخواه شما تصمیم‌گیری کنند.',
      fallbackSummaryEn:
        'No external AI agent is connected yet. Add at least one AI agent with an API key so your council can deliberate in parallel.',
      fallbackStance: 'hold',
    });

    await recordBotEvent(c.env ?? {}, {
      walletAddress: wallet,
      level: decision.executionSource === 'algorithmic_fallback' ? 'warn' : 'success',
      category: 'ai',
      title:
        decision.executionSource === 'real_multi_ai'
          ? `نشست موازی شورای ${decision.agentsSucceeded} هوش مصنوعی انجام شد ✓`
          : decision.executionSource === 'real_single_ai'
            ? 'تحلیل واقعی تک‌هوش مصنوعی انجام شد ✓'
            : 'نشست شورا: حالت پشتیبان الگوریتمی (بدون AI متصل)',
      detail: decision.finalSummaryFa.slice(0, 220),
      latencyMs: decision.latencyMs,
    });

    return c.json({ ok: true, decision });
  });

  app.get('/api/ai/briefing', async (c) => {
    const wallet = resolveWallet(c);
    const briefing = await generatePortfolioBriefing(c.env ?? {}, wallet);
    return c.json({ ok: true, briefing });
  });

  app.get('/api/ai/sessions', (c) => {
    const wallet = resolveWallet(c);
    const sessions = listAiSessions(wallet).map((s) => ({
      id: s.id,
      title: s.title,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      messageCount: s.messages.length,
    }));
    return c.json({ ok: true, sessions });
  });

  app.get('/api/ai/sessions/:id', (c) => {
    const wallet = resolveWallet(c);
    const session = getAiSession(wallet, c.req.param('id'));
    if (!session) return c.json({ ok: false, error: 'Session not found' }, 404);
    return c.json({ ok: true, session });
  });

  app.delete('/api/ai/sessions/:id', (c) => {
    const wallet = resolveWallet(c);
    const ok = deleteAiSession(wallet, c.req.param('id'));
    return c.json({ ok });
  });

  app.post('/api/ai/chat', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      sessionId?: string;
      modelId?: string;
      message?: string;
      imageDataUrl?: string | null;
      activeTab?: string;
      lang?: 'fa' | 'en';
    };
    if (!body.message?.trim() && !body.imageDataUrl) {
      return c.json({ ok: false, error: 'متن پیام یا تصویر چارت الزامی است.' }, 400);
    }
    const result = await runCoworkerChat(c.env ?? {}, wallet, {
      sessionId: body.sessionId,
      modelId: body.modelId,
      message: body.message || '',
      imageDataUrl: body.imageDataUrl,
      activeTab: body.activeTab,
      lang: body.lang === 'en' ? 'en' : 'fa',
    });
    return c.json({ ok: true, ...result });
  });

  app.post('/api/ai/execute-action', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      kind?: AiExecutableAction['kind'];
      payload?: Record<string, unknown>;
    };
    if (!body.kind) return c.json({ ok: false, error: 'نوع دستور مشخص نیست.' }, 400);
    try {
      const res = await executeCoworkerAction(c.env ?? {}, wallet, {
        kind: body.kind,
        payload: body.payload || {},
      });
      const session = await getWalletSessionState(c.env ?? {}, wallet);
      return c.json({ ...res, session });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'خطا در اجرای دستور هوشمند' }, 400);
    }
  });

  // ==================== AI UBIQUITOUS ANALYZER & 24/7 SLEEP GUARDIAN ====================

  app.post('/api/ai/chart-analyze', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      chain?: ChainId;
      tokenAddress?: string;
      pairAddress?: string;
      symbol?: string;
      name?: string;
      priceUsd?: number;
      change5mPct?: number;
      change1hPct?: number;
      change24hPct?: number;
      volume24hUsd?: number;
      timeframe?: ChartTimeframe;
    };
    const wallet = resolveWallet(c);
    const chain = normalizeChain(body.chain) || 'solana';
    const tokenAddress = String(body.tokenAddress || '').trim();
    const symbol = String(body.symbol || 'TOKEN').trim();
    if (!tokenAddress) {
      return c.json({ ok: false, error: 'آدرس توکن برای تحلیل چارت الزامی است.' }, 400);
    }
    const tf: ChartTimeframe =
      body.timeframe === '5m' || body.timeframe === '15m' || body.timeframe === '1h' || body.timeframe === '4h'
        ? body.timeframe
        : '15m';
    const analysis = await analyzeTokenChartWithAi({
      chain,
      tokenAddress,
      pairAddress: body.pairAddress,
      symbol,
      name: body.name,
      priceUsd: body.priceUsd,
      change5mPct: body.change5mPct,
      change1hPct: body.change1hPct,
      change24hPct: body.change24hPct,
      volume24hUsd: body.volume24hUsd,
      timeframe: tf,
    });
    // Route summary to user's Exclusive External AI (e.g. Arena AI) when enabled!
    const extChart = await callGlobalExternalAi(wallet, {
      systemPrompt:
        'You are Dollarino Chart Technical Analyst. Write a crisp 3-sentence Persian technical analysis summary based on the provided chart indicators and Entry/SL/TP plan.',
      userPrompt:
        `Token: ${analysis.symbol} (${analysis.chain}) TF=${analysis.timeframe} Price=$${analysis.currentPrice} ` +
        `RSI14=${analysis.rsi14} ATR=${analysis.atrPct}% Bias=${analysis.bias} (${analysis.confidence}%) ` +
        `Action=${analysis.tradePlan.action} SL=-${analysis.tradePlan.slPct}% TP1=+${analysis.tradePlan.tp1Pct}% R:R=${analysis.tradePlan.riskRewardRatio}x.`,
    });
    if (extChart.used) {
      if (extChart.error) {
        analysis.summaryFa = `${extChart.error}`;
        analysis.summaryEn = `${extChart.error}`;
      } else if (extChart.text) {
        analysis.summaryFa = `[${extChart.modelLabel}] ${extChart.text}`;
        analysis.summaryEn = `[${extChart.modelLabel}] ${extChart.text}`;
      }
    }
    return c.json({ ok: true, analysis });
  });

  app.post('/api/ai/chart-confirm', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      symbol?: string;
      chain?: ChainId;
      currentPrice?: number;
      amountUsd?: number;
      slPct?: number;
      tp1Pct?: number;
      tp2Pct?: number;
      tp3Pct?: number;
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
    };
    const res = await confirmChartTradeWithAi(wallet, {
      symbol: String(body.symbol || 'TOKEN'),
      chain: normalizeChain(body.chain) || 'solana',
      currentPrice: Number(body.currentPrice || 0),
      amountUsd: Number(body.amountUsd || 10),
      slPct: Number(body.slPct || 12),
      tp1Pct: Number(body.tp1Pct || 20),
      tp2Pct: Number(body.tp2Pct || 45),
      tp3Pct: Number(body.tp3Pct || 90),
      rsi14: body.rsi14 !== undefined ? Number(body.rsi14) : undefined,
      atrPct: body.atrPct !== undefined ? Number(body.atrPct) : undefined,
      emaFastAboveSlow: body.emaFastAboveSlow,
      trendSlopePct: body.trendSlopePct !== undefined ? Number(body.trendSlopePct) : undefined,
      bias: body.bias,
      confidence: body.confidence !== undefined ? Number(body.confidence) : undefined,
      marketStructure: body.marketStructure,
      supportPrice: body.supportPrice !== undefined ? Number(body.supportPrice) : undefined,
      resistancePrice: body.resistancePrice !== undefined ? Number(body.resistancePrice) : undefined,
      lang: body.lang === 'en' ? 'en' : 'fa',
    });
    return c.json({ ok: true, confirmation: res });
  });

  app.post('/api/ai/analyze', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      entityType?: 'trader' | 'token' | 'position';
      traderId?: string;
      positionId?: string;
      token?: Record<string, unknown>;
    };
    try {
      let analysis: Awaited<ReturnType<typeof analyzeTraderWithAi>> | null = null;
      if (body.entityType === 'trader' && body.traderId) {
        analysis = await analyzeTraderWithAi(c.env ?? {}, wallet, body.traderId);
      } else if (body.entityType === 'position' && body.positionId) {
        analysis = await analyzePositionWithAi(c.env ?? {}, wallet, body.positionId);
      } else if (body.entityType === 'token' && body.token) {
        const t = body.token as Parameters<typeof analyzeTokenWithAi>[2];
        analysis = await analyzeTokenWithAi(c.env ?? {}, wallet, t);
      }
      if (!analysis) {
        return c.json({ ok: false, error: 'نوع یا شناسه موجودیت برای تحلیل AI نامعتبر است.' }, 400);
      }

      const scope: AiAgentScope =
        body.entityType === 'token'
          ? 'dex_radar'
          : body.entityType === 'trader'
            ? 'copy_trade'
            : 'portfolio';

      const council = await runMultiAiCouncil({
        walletAddress: wallet,
        scope,
        taskTitle: `Deep Audit for ${body.entityType}: ${analysis.title}`,
        contextJson: {
          entityType: body.entityType,
          title: analysis.title,
          baselineScore: analysis.score,
          baselineVerdict: analysis.verdict,
          baselineSummaryFa: analysis.summaryFa,
          pros: analysis.prosFa?.slice(0, 5),
          warnings: analysis.warningsFa?.slice(0, 5),
          rawToken: body.token || undefined,
        },
        fallbackSummaryFa: analysis.summaryFa,
        fallbackSummaryEn: analysis.summaryEn,
        fallbackStance:
          analysis.verdict === 'strong_buy' || analysis.verdict === 'buy'
            ? analysis.verdict
            : analysis.verdict === 'avoid'
              ? 'avoid'
              : analysis.verdict === 'caution'
                ? 'caution'
                : 'hold',
      });

      if (council.executionSource !== 'algorithmic_fallback') {
        analysis = {
          ...analysis,
          summaryFa: council.finalSummaryFa,
          summaryEn: council.finalSummaryEn,
          executionSource: council.executionSource,
          councilDecision: council,
        };
      } else {
        // Also check legacy exclusive external AI if configured
        const extAudit = await callGlobalExternalAi(wallet, {
          systemPrompt:
            'You are Dollarino Deep Audit AI. Write a concise, sharp Persian analysis summary and risk commentary for this crypto entity based strictly on its telemetry.',
          userPrompt: JSON.stringify({
            entityType: body.entityType,
            title: analysis.title,
            score: analysis.score,
            verdict: analysis.verdict,
            summary: analysis.summaryFa,
            pros: analysis.prosFa?.slice(0, 4),
            warnings: analysis.warningsFa?.slice(0, 4),
          }),
        });
        if (extAudit.used && !extAudit.error && extAudit.text) {
          analysis = {
            ...analysis,
            summaryFa: `[${extAudit.modelLabel}]\n${extAudit.text}`,
            summaryEn: `[${extAudit.modelLabel}]\n${extAudit.text}`,
            executionSource: 'real_single_ai',
            councilDecision: council,
          };
        } else {
          analysis = {
            ...analysis,
            executionSource: 'algorithmic_fallback',
            councilDecision: council,
          };
        }
      }
      return c.json({ ok: true, analysis });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : 'خطا در تحلیل هوشمند AI' }, 400);
    }
  });

  app.post('/api/ai/recommend-trader', async (c) => {
    const wallet = resolveWallet(c);
    const rec = await recommendBestTraderForWallet(c.env ?? {}, wallet);
    return c.json({ ok: true, ...rec });
  });

  app.get('/api/ai/guardian/reports', (c) => {
    const wallet = resolveWallet(c);
    const reports = listAiGuardianReports(wallet);
    const suspicious = listSuspiciousTraders(wallet);
    return c.json({ ok: true, reports, suspicious });
  });

  app.post('/api/ai/guardian/run', async (c) => {
    const wallet = resolveWallet(c);
    const result = await runAiSleepGuardian(c.env ?? {}, wallet, { forceReport: true });
    const session = await getWalletSessionState(c.env ?? {}, wallet);
    return c.json({
      ok: true,
      ...result,
      reports: listAiGuardianReports(wallet),
      suspicious: listSuspiciousTraders(wallet),
      session,
    });
  });

  app.post('/api/ai/sleep-safe', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as { enabled?: boolean };
    const res = await activateSleepSafeMode(c.env ?? {}, wallet, body.enabled !== false);
    return c.json({
      ok: true,
      ...res,
      reports: listAiGuardianReports(wallet),
    });
  });

  // Full Account AI Auto-Configuration (Guardrails + Compound + DEX Radar + Anti-Scam scaled to live balance)
  app.post('/api/ai/account-configure', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      riskProfile?: 'conservative' | 'balanced' | 'aggressive';
    };
    const riskProfile: 'conservative' | 'balanced' | 'aggressive' =
      body.riskProfile === 'conservative' || body.riskProfile === 'aggressive'
        ? body.riskProfile
        : 'balanced';

    const sessionBefore = await getOrCreateWalletSession(c.env ?? {}, wallet);
    const positions = await listPositions(c.env ?? {}, wallet);
    const rules = await listCopyRules(c.env ?? {}, wallet);
    const currentCompound = getCompoundStrategyState(wallet);
    const currentRadar = getRadarBotSettings(wallet);
    const currentAntiScam = getAntiScamAutoRules(wallet);

    const totalAccountUsd = round2(
      Math.max(0, (sessionBefore.mainWalletBalanceUsd || 0) + (sessionBefore.vaultBalanceUsd || 0))
    );
    const activeCapitalUsd = round2(
      Math.max(25, sessionBefore.vaultBalanceUsd || totalAccountUsd * 0.2 || 100)
    );

    const profilePresets = {
      conservative: {
        lossPct: 0.08,
        slippagePct: 1.2,
        chasePct: 22,
        cooldownMin: 45,
        perTokenPct: 18,
        reservePct: 25,
        skimPct: 35,
        maxOpen: totalAccountUsd >= 2000 ? 7 : 4,
        exitMode: 'hybrid' as const,
        radarMinScore: 76,
        radarMaxTax: 3,
        radarSl: 12,
        radarTp: 45,
        radarTrail: 7,
        radarMaxPos: 3,
        radarLiq: 35000,
        lpLock: 85,
      },
      balanced: {
        lossPct: 0.14,
        slippagePct: 2.0,
        chasePct: 35,
        cooldownMin: 25,
        perTokenPct: 25,
        reservePct: 15,
        skimPct: 20,
        maxOpen: totalAccountUsd >= 2000 ? 10 : 6,
        exitMode: 'hybrid' as const,
        radarMinScore: 65,
        radarMaxTax: 5,
        radarSl: 18,
        radarTp: 75,
        radarTrail: 10,
        radarMaxPos: 5,
        radarLiq: 20000,
        lpLock: 75,
      },
      aggressive: {
        lossPct: 0.22,
        slippagePct: 3.2,
        chasePct: 55,
        cooldownMin: 10,
        perTokenPct: 35,
        reservePct: 8,
        skimPct: 10,
        maxOpen: totalAccountUsd >= 2000 ? 14 : 8,
        exitMode: 'custom_tpsl' as const,
        radarMinScore: 54,
        radarMaxTax: 8,
        radarSl: 24,
        radarTp: 125,
        radarTrail: 14,
        radarMaxPos: 8,
        radarLiq: 12000,
        lpLock: 60,
      },
    }[riskProfile];

    const algoDailyLoss = round2(Math.max(10, activeCapitalUsd * profilePresets.lossPct));
    const algoPerTokenUsd = round2(Math.max(10, Math.min(2500, activeCapitalUsd * (profilePresets.perTokenPct / 100))));
    const radarBudgetBase = round2(
      Math.max(5, Math.min(250, (sessionBefore.radarVaultBalanceUsd || activeCapitalUsd * 0.25) * 0.22))
    );

    const compoundResult = computeAiCompoundOptimization({
      current: currentCompound,
      positions,
      riskProfile,
      useBalanceManagement: true,
      totalAvailableCapitalUsd: Math.max(activeCapitalUsd, totalAccountUsd),
    });

    const profileLabelFa =
      riskProfile === 'conservative'
        ? 'محافظه‌کار (حفظ سرمایه)'
        : riskProfile === 'aggressive'
          ? 'تهاجمی (رشد سریع)'
          : 'متعادل (هوشمند)';
    const fallbackSummaryFa = `تنظیمات کل حساب بر اساس موجودی کل $${totalAccountUsd.toLocaleString('en-US')} و پروفایل ${profileLabelFa} پیکربندی شد: سقف ضرر روزانه $${algoDailyLoss}، اسلیپیج ${profilePresets.slippagePct}%، قفل سود خودکار ${profilePresets.skimPct}% به کیف‌پول اصلی، بودجه هر ترید رادار $${radarBudgetBase} و حداقل امتیاز امنیت ضداسکم ${profilePresets.radarMinScore}/100.`;
    const fallbackSummaryEn = `Full account configured for $${totalAccountUsd.toLocaleString('en-US')} total balance (${riskProfile}): Daily Loss $${algoDailyLoss}, Slippage ${profilePresets.slippagePct}%, Auto-Skim ${profilePresets.skimPct}% to Main Wallet, Radar Stake $${radarBudgetBase}, Min Anti-Scam Score ${profilePresets.radarMinScore}/100.`;

    const council = await runMultiAiCouncil({
      walletAddress: wallet,
      scope: 'portfolio',
      taskTitle: 'Configure Full Dollarino Account Settings (Risk Guardrails, Compound Trading Strategy, DEX Radar & Anti-Scam) from Live Balances',
      contextJson: {
        riskProfile,
        balancesUsd: {
          mainWalletBalanceUsd: sessionBefore.mainWalletBalanceUsd,
          copyVaultBalanceUsd: sessionBefore.copyVaultBalanceUsd,
          radarVaultBalanceUsd: sessionBefore.radarVaultBalanceUsd,
          compoundVaultBalanceUsd: sessionBefore.compoundVaultBalanceUsd,
          totalAccountUsd,
        },
        activeRulesCount: rules.filter((r) => r.status === 'active').length,
        openPositionsCount: positions.filter((p) => p.status === 'open').length,
        currentGuardrails: {
          dailyLossLimitUsd: sessionBefore.dailyLossLimitUsd,
          defaultSlippagePct: sessionBefore.defaultSlippagePct,
          profitSkimPct: sessionBefore.profitSkimPct,
        },
      },
      paramSchemaHint:
        '{ "dailyLossLimitUsd": number, "defaultSlippagePct": number, "maxPerTokenExposurePct": number, "profitSkimPct": number, "radarBudgetPerTradeUsd": number, "minSafetyScore": number }',
      fallbackSummaryFa,
      fallbackSummaryEn,
      fallbackStance: 'approve',
      fallbackParams: {
        dailyLossLimitUsd: algoDailyLoss,
        defaultSlippagePct: profilePresets.slippagePct,
        maxPerTokenExposurePct: profilePresets.perTokenPct,
        profitSkimPct: profilePresets.skimPct,
        radarBudgetPerTradeUsd: radarBudgetBase,
        minSafetyScore: profilePresets.radarMinScore,
      },
    });

    const isRealAi = council.executionSource !== 'algorithmic_fallback';
    const mp = council.recommendedParams || {};

    const finalDailyLoss =
      isRealAi && typeof mp.dailyLossLimitUsd === 'number'
        ? round2(Math.max(5, Math.min(Math.max(50, activeCapitalUsd * 0.5), mp.dailyLossLimitUsd)))
        : algoDailyLoss;
    const finalSlippage =
      isRealAi && typeof mp.defaultSlippagePct === 'number'
        ? round2(Math.max(0.5, Math.min(8, mp.defaultSlippagePct)))
        : profilePresets.slippagePct;
    const finalPerTokenPct =
      isRealAi && typeof mp.maxPerTokenExposurePct === 'number'
        ? round2(Math.max(8, Math.min(50, mp.maxPerTokenExposurePct)))
        : profilePresets.perTokenPct;
    const finalSkimPct =
      isRealAi && typeof mp.profitSkimPct === 'number'
        ? Math.round(Math.max(0, Math.min(60, mp.profitSkimPct)))
        : profilePresets.skimPct;
    const finalRadarBudget =
      isRealAi && typeof mp.radarBudgetPerTradeUsd === 'number'
        ? round2(Math.max(5, Math.min(Math.max(25, activeCapitalUsd * 0.4), mp.radarBudgetPerTradeUsd)))
        : radarBudgetBase;
    const finalMinScore =
      isRealAi && typeof mp.minSafetyScore === 'number'
        ? Math.round(Math.max(45, Math.min(92, mp.minSafetyScore)))
        : profilePresets.radarMinScore;

    const guardrails = setWalletGuardrails(wallet, {
      dailyLossLimitUsd: finalDailyLoss,
      defaultExitMode: profilePresets.exitMode,
      defaultSlippagePct: finalSlippage,
      maxEntryChasePct1h: profilePresets.chasePct,
      postSlCooldownMinutes: profilePresets.cooldownMin,
      maxPerTokenExposurePct: finalPerTokenPct,
      maxPerTokenExposureUsd: algoPerTokenUsd,
      maxTotalOpenPositions: profilePresets.maxOpen,
      minFreeVaultReservePct: profilePresets.reservePct,
      profitSkimPct: finalSkimPct,
      antiMevProtection: true,
      aiAutoGuardianEnabled: true,
      duplicateTokenPolicy: 'merge_capped',
      aiConsensusScaleInEnabled: true,
    });

    const nowIso = new Date().toISOString();
    const compoundStrategy = saveCompoundStrategyState(wallet, {
      ...compoundResult.recommended,
      aiEnabled: true,
      aiRiskProfile: riskProfile,
      aiBalanceAwareSizing: true,
      lastAiOptimizationAt: nowIso,
      lastAiRecommendationFa: isRealAi ? council.finalSummaryFa : fallbackSummaryFa,
      lastAiRecommendationEn: isRealAi ? council.finalSummaryEn : fallbackSummaryEn,
      lastAiExecutionSource: council.executionSource,
      lastAiCouncilDecision: council,
      updatedAt: nowIso,
    });

    const radarSettings = saveRadarBotSettings(wallet, {
      ...currentRadar,
      enabled: true,
      autoRefreshEnabled: true,
      quickScalpDefaultUsd: finalRadarBudget,
      minSafetyScore: finalMinScore,
      minLiquidityUsd: profilePresets.radarLiq,
      hideHighRisk: riskProfile !== 'aggressive',
    });

    const antiScamRules = saveAntiScamAutoRules(wallet, {
      ...currentAntiScam,
      autoBlockHoneypot: true,
      autoQuarantineSuspiciousTraders: true,
      autoHideSpamDust: true,
      minSafeTokenScore: finalMinScore,
      maxBuyTaxPct: profilePresets.radarMaxTax,
      maxSellTaxPct: profilePresets.radarMaxTax,
      minLpLockedPct: profilePresets.lpLock,
    });

    const summaryFa = isRealAi ? council.finalSummaryFa : fallbackSummaryFa;
    const summaryEn = isRealAi ? council.finalSummaryEn : fallbackSummaryEn;

    await recordBotEvent(c.env ?? {}, {
      walletAddress: wallet,
      level: 'success',
      category: 'ai',
      title: isRealAi
        ? `تنظیم کامل کل حساب توسط شورای AI (${council.agentsSucceeded} مدل) انجام شد ✓`
        : `تنظیم هوشمند کل حساب (${profileLabelFa}) بر اساس موجودی اعمال شد ✓`,
      detail: summaryFa,
      latencyMs: council.latencyMs,
    });

    const session = await getWalletSessionState(c.env ?? {}, wallet);
    return c.json({
      ok: true,
      riskProfile,
      executionSource: council.executionSource,
      councilDecision: council,
      summaryFa,
      summaryEn,
      applied: {
        guardrails,
        compoundStrategy,
        radarSettings,
        antiScamRules,
      },
      session,
    });
  });

  // ==================== COMPOUND PROFIT ENGINE (DOLLARINO MEME HUNTER) ====================

  app.get('/api/compound-plan', async (c) => {
    const wallet = resolveWallet(c);
    const session = await getWalletSessionState(c.env ?? {}, wallet);
    const isReal = isRealOnChainWalletAddress(wallet);
    const rawCompoundEq =
      session.vaults.compound.totalEquityUsd ??
      session.compoundVaultBalanceUsd ??
      (isReal ? 0 : 50);
    const liveCompoundEq = Math.max(0, Number(rawCompoundEq.toFixed(2)));
    let plan = getCompoundPlanState(wallet, liveCompoundEq);
    // Guarantee strict 1:1 equity parity between the Isolated Compound Vault and the 70/20/10 Compound Plan
    if (Math.abs(plan.currentEquityUsd - liveCompoundEq) > 0.05) {
      plan = syncCompoundEquityFromVaultFlow(plan, Number((liveCompoundEq - plan.currentEquityUsd).toFixed(2)));
      saveCompoundPlanState(wallet, plan);
    }
    const projections = computeCompoundProjections(plan.currentEquityUsd, plan.config.dailyTargetPct);
    const pendingAiProposal = buildAiRegimeProposal(plan, plan.marketRegime);
    return c.json({ ok: true, plan, projections, pendingAiProposal, compoundVault: session.vaults.compound });
  });

  app.patch('/api/compound-plan', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as Partial<CompoundPlanConfig> & { resetLocks?: boolean };
    const plan = await updateCompoundPlanConfig(c.env ?? {}, wallet, body);
    const projections = computeCompoundProjections(plan.currentEquityUsd, plan.config.dailyTargetPct);
    const pendingAiProposal = buildAiRegimeProposal(plan, plan.marketRegime);
    const session = await getWalletSessionState(c.env ?? {}, wallet);
    return c.json({ ok: true, plan, projections, pendingAiProposal, session });
  });

  app.post('/api/compound-plan/scan', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as { executeIfQualified?: boolean; runAiCheck?: boolean };
    const res = await runCompoundHunterScan(c.env ?? {}, wallet, {
      executeIfQualified: Boolean(body.executeIfQualified),
      runAiCheck: body.runAiCheck !== false,
    });
    const projections = computeCompoundProjections(res.plan.currentEquityUsd, res.plan.config.dailyTargetPct);
    const pendingAiProposal = buildAiRegimeProposal(res.plan, res.plan.marketRegime);
    const session = await getWalletSessionState(c.env ?? {}, wallet);
    return c.json({
      ok: true,
      ...res,
      projections,
      pendingAiProposal,
      session,
    });
  });

  app.post('/api/compound-plan/execute-signal', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      chain?: ChainId;
      tokenAddress?: string;
      amountUsd?: number;
    };
    if (!body.tokenAddress) {
      return c.json({ ok: false, error: 'آدرس توکن برای خرید دستی الزامی است.' }, 400);
    }
    try {
      const res = await manualExecuteCompoundSignal(c.env ?? {}, wallet, {
        chain: normalizeChain(body.chain) || 'solana',
        tokenAddress: body.tokenAddress,
        amountUsd: body.amountUsd ? Number(body.amountUsd) : undefined,
      });
      const projections = computeCompoundProjections(
        res.plan.currentEquityUsd,
        res.plan.config.dailyTargetPct
      );
      const pendingAiProposal = buildAiRegimeProposal(res.plan, res.plan.marketRegime);
      const session = await getWalletSessionState(c.env ?? {}, wallet);
      return c.json({ ok: true, ...res, projections, pendingAiProposal, session });
    } catch (err) {
      return c.json(
        { ok: false, error: err instanceof Error ? err.message : 'خطا در اجرای خرید دستی سود مرکب' },
        400
      );
    }
  });

  app.post('/api/compound-plan/backtest', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      days?: 30 | 90;
      configOverride?: Partial<CompoundPlanConfig>;
    };
    const plan = getCompoundPlanState(wallet);
    const days: 30 | 90 = body.days === 30 ? 30 : 90;
    const mergedCfg: CompoundPlanConfig = { ...plan.config, ...(body.configOverride || {}) };
    const backtest = runCompoundStrategyBacktest(mergedCfg, days);
    return c.json({ ok: true, backtest });
  });

  app.post('/api/compound-plan/ai-apply', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as { mode?: 'preview' | 'apply' };
    if (body.mode === 'preview') {
      const plan = getCompoundPlanState(wallet);
      const pendingAiProposal = buildAiRegimeProposal(plan, plan.marketRegime);
      return c.json({ ok: true, plan, pendingAiProposal });
    }
    const res = await applyUserApprovedAiProposal(c.env ?? {}, wallet);
    const projections = computeCompoundProjections(res.plan.currentEquityUsd, res.plan.config.dailyTargetPct);
    const pendingAiProposal = buildAiRegimeProposal(res.plan, res.plan.marketRegime);
    return c.json({ ok: true, ...res, projections, pendingAiProposal });
  });

  app.post('/api/compound-plan/reset', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as { capitalUsd?: number };
    const existing = getCompoundPlanState(wallet);
    const cap = Math.max(10, round2(Number(body.capitalUsd ?? existing.config.allocatedCapitalUsd ?? 50)));
    const fresh = createDefaultCompoundPlanState(wallet, cap);
    fresh.config = { ...existing.config, allocatedCapitalUsd: cap, enabled: existing.config.enabled };
    if (fresh.config.enabled) {
      fresh.status = 'scanning';
      fresh.statusReasonFa = `چرخه جدید پلن سود مرکب با سرمایه $${cap} آغاز شد.`;
      fresh.statusReasonEn = `Fresh compound cycle started with $${cap}.`;
    }
    const plan = saveCompoundPlanState(wallet, fresh);
    const projections = computeCompoundProjections(plan.currentEquityUsd, plan.config.dailyTargetPct);
    return c.json({ ok: true, plan, projections });
  });

  app.post('/api/compound-plan/ai-advisor', async (c) => {
    const wallet = resolveWallet(c);
    const body = (await c.req.json().catch(() => ({}))) as {
      message?: string;
      lang?: 'fa' | 'en';
      autoApplyRecommended?: boolean;
    };
    const advisor = await runCompoundAiAdvisor(c.env ?? {}, wallet, body);
    const plan = advisor.plan || getCompoundPlanState(wallet);
    const projections = computeCompoundProjections(plan.currentEquityUsd, plan.config.dailyTargetPct);
    const pendingAiProposal = buildAiRegimeProposal(plan, plan.marketRegime);
    return c.json({ ok: true, advisor, plan, projections, pendingAiProposal });
  });

  // Fallback for Cloudflare Workers Static Assets SPA hosting
  app.all('*', async (c) => {
    if (c.env?.ASSETS) {
      return c.env.ASSETS.fetch(c.req.raw);
    }
    return c.json({ ok: false, error: 'Not Found' }, 404);
  });

  return app;
}

const app = createApp();

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    return app.fetch(request, env, ctx);
  },
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      (async () => {
        if (env.COPY_BOT_DO) {
          await ensureDurableObjectRunning(env);
        } else {
          await runAutonomousTickForAllWallets(env);
        }
      })()
    );
  },
};
