import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  Award,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Flame,
  Lock,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Trophy,
  Users,
  Vault,
  Zap,
} from 'lucide-react';
import {
  QUANT_STRATEGIES_CATALOG,
  type AiAgentConfig,
  type AiCouncilDecision,
  type ChainId,
  type CopyPosition,
  type CopyRule,
  type QuantStrategyKey,
  type SmartTrader,
  type TokenSecurityReport,
  type VaultId,
  type WalletSessionState,
} from '@dollarino/core';
import type { Lang } from '../lib/i18n';
import { pushFloatingToast } from '../lib/toast';

const WALLET_KEY = 'dollarino_unified_vault_wallet';

function getActiveVaultWallet(linkedWallet?: string | null): string {
  if (linkedWallet && linkedWallet.trim()) return linkedWallet.trim();
  try {
    const saved = localStorage.getItem(WALLET_KEY);
    if (saved) return saved;
    const fresh = '0x71C7656EC7ab88b098defB751B7401B5f6d8976F';
    localStorage.setItem(WALLET_KEY, fresh);
    return fresh;
  } catch {
    return '0x71C7656EC7ab88b098defB751B7401B5f6d8976F';
  }
}

async function wbFetch<T>(path: string, wallet: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set('X-Wallet-Address', wallet);
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(path, { ...init, headers });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Error ${res.status}`);
  }
  return data;
}

type HubSection = 'vaults' | 'whales' | 'council' | 'shield' | 'quant6';

export function UnifiedVaultAndCouncilPage({
  lang,
  linkedWalletAddress,
  onOpenTerminalSymbol,
}: {
  lang: Lang;
  linkedWalletAddress?: string | null;
  onOpenTerminalSymbol?: (sym: string) => void;
}) {
  const isFa = lang === 'fa';
  const wallet = getActiveVaultWallet(linkedWalletAddress);

  const [section, setSection] = useState<HubSection>('vaults');
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<WalletSessionState | null>(null);
  const [positions, setPositions] = useState<CopyPosition[]>([]);
  const [rules, setRules] = useState<CopyRule[]>([]);
  const [traders, setTraders] = useState<SmartTrader[]>([]);
  const [agents, setAgents] = useState<AiAgentConfig[]>([]);

  // Vault Transfer State
  const [transferVault, setTransferVault] = useState<VaultId>('copy');
  const [transferAmount, setTransferAmount] = useState('50');
  const [busyAction, setBusyAction] = useState(false);

  // Multi-AI Council State
  const [councilPrompt, setCouncilPrompt] = useState(
    isFa
      ? 'وضعیت فعلی بازار BTC و SOL را بررسی کن و بهترین تخصیص بین خزانه کپی‌ترید، سود مرکب و رادار را پیشنهاد بده.'
      : 'Analyze BTC & SOL regime and recommend optimal allocation across Copy, Compound, and Radar sub-vaults.'
  );
  const [councilDecision, setCouncilDecision] = useState<AiCouncilDecision | null>(null);
  const [runningCouncil, setRunningCouncil] = useState(false);

  // Anti-Scam Security Shield State
  const [scanChain, setScanChain] = useState<ChainId>('solana');
  const [scanAddress, setScanAddress] = useState('DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263');
  const [scanReport, setScanReport] = useState<TokenSecurityReport | null>(null);
  const [scanning, setScanning] = useState(false);

  // 6 Quant Engines Head-to-Head Leaderboard State
  const [quantSymbol, setQuantSymbol] = useState('BTCUSDT');
  const [quantBoard, setQuantBoard] = useState<
    Array<{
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
    }>
  >([]);
  const [runningQuantBt, setRunningQuantBt] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [st, tr, ag] = await Promise.all([
        wbFetch<{
          session: WalletSessionState;
          positions: CopyPosition[];
          rules: CopyRule[];
        }>('/api/wallet/state', wallet),
        wbFetch<{ traders: SmartTrader[] }>('/api/traders', wallet),
        wbFetch<{ agents: AiAgentConfig[] }>('/api/ai/agents', wallet).catch(() => ({ agents: [] })),
      ]);
      setSession(st.session);
      setPositions(st.positions || []);
      setRules(st.rules || []);
      setTraders(tr.traders || []);
      setAgents(ag.agents || []);
    } catch (e) {
      pushFloatingToast(e instanceof Error ? e.message : 'Load error', 'error');
    } finally {
      setLoading(false);
    }
  }, [wallet]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleVaultDepositOrWithdraw = async (kind: 'deposit' | 'withdraw') => {
    const amt = Number(transferAmount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    setBusyAction(true);
    try {
      await wbFetch(`/api/wallet/vault/${kind}`, wallet, {
        method: 'POST',
        body: JSON.stringify({ amountUsd: amt, vaultId: transferVault }),
      });
      await loadAll();
      pushFloatingToast(
        isFa
          ? `${kind === 'deposit' ? 'شارژ' : 'برداشت'} $${amt} در خزانه ${transferVault.toUpperCase()} انجام شد.`
          : `Vault ${kind} $${amt} completed.`,
        'success'
      );
    } catch (e) {
      pushFloatingToast(e instanceof Error ? e.message : 'Vault error', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleTriggerAutonomousTick = async () => {
    setBusyAction(true);
    try {
      const res = await wbFetch<{
        tick: { checkedPositions: number; newEntries: number; triggeredEvents: number };
      }>('/api/bot/tick', wallet, {
        method: 'POST',
        body: JSON.stringify({ forceSignalScan: true }),
      });
      await loadAll();
      pushFloatingToast(
        isFa
          ? `اسکن خودکار نهنگ‌ها انجام شد: ${res.tick.newEntries} ورود جدید · ${res.tick.checkedPositions} پوزیشن بررسی شد.`
          : `Bot tick complete: ${res.tick.newEntries} new entries.`,
        'success'
      );
    } catch (e) {
      pushFloatingToast(e instanceof Error ? e.message : 'Tick error', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleFollowWhale = async (trader: SmartTrader) => {
    setBusyAction(true);
    try {
      await wbFetch('/api/copy/rules', wallet, {
        method: 'POST',
        body: JSON.stringify({
          traderId: trader.id,
          traderName: trader.name,
          traderAddress: trader.address,
          chain: trader.chain,
          allocatedBudgetUsd: 50,
          perTradeMode: 'fixed_usd',
          perTradeValue: 15,
          tpslUnit: 'percent',
          slValue: 14,
          tp1Target: 22,
          tp2Target: 48,
          tp3Target: 95,
          trailingSlEnabled: true,
          autoBreakevenAfterTp1: true,
          exitMode: 'hybrid',
        }),
      });
      await loadAll();
      pushFloatingToast(
        isFa ? `کپی‌ترید خودکار نهنگ «${trader.name}» فعال شد!` : `Now copying ${trader.name}!`,
        'success'
      );
    } catch (e) {
      pushFloatingToast(e instanceof Error ? e.message : 'Follow error', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRunCouncil = async () => {
    setRunningCouncil(true);
    try {
      const res = await wbFetch<{ decision: AiCouncilDecision }>('/api/ai/council/run', wallet, {
        method: 'POST',
        body: JSON.stringify({
          scope: 'general_strategy',
          question: councilPrompt,
        }),
      });
      setCouncilDecision(res.decision);
    } catch (e) {
      pushFloatingToast(e instanceof Error ? e.message : 'Council error', 'error');
    } finally {
      setRunningCouncil(false);
    }
  };

  const handleRunSecurityScan = async () => {
    if (!scanAddress.trim()) return;
    setScanning(true);
    try {
      const res = await wbFetch<{ report: TokenSecurityReport }>(
        `/api/security/scan?chain=${encodeURIComponent(scanChain)}&address=${encodeURIComponent(scanAddress.trim())}`,
        wallet
      );
      setScanReport(res.report);
    } catch (e) {
      pushFloatingToast(e instanceof Error ? e.message : 'Scan error', 'error');
    } finally {
      setScanning(false);
    }
  };

  const handleCompareAllQuant = async () => {
    setRunningQuantBt(true);
    try {
      const res = await wbFetch<{
        leaderboard: typeof quantBoard;
      }>('/api/quant/backtest', wallet, {
        method: 'POST',
        body: JSON.stringify({
          compareAll: true,
          symbol: quantSymbol,
          timeframe: '1h',
          bars: 220,
          initialCapitalUsd: 1000,
          riskPerTradePct: 2,
          leverage: 5,
        }),
      });
      setQuantBoard(res.leaderboard || []);
    } catch (e) {
      pushFloatingToast(e instanceof Error ? e.message : 'Backtest error', 'error');
    } finally {
      setRunningQuantBt(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Unified Super-Banner */}
      <div className="panel rounded-3xl p-4 sm:p-5 border border-[var(--line-strong)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                NON-CUSTODIAL SMART VAULTS · SOLIDITY + SOLANA
              </span>
            </div>
            <h1 className="text-lg sm:text-xl font-black text-main flex items-center gap-2">
              <Vault className="w-5 h-5 text-[var(--gold)]" />
              {isFa
                ? 'خزانه‌های هوشمند غیرحضانتی ۳گانه، کپی‌ترید نهنگ‌ها، شورای چند AI و سپر ضدکلاهبرداری'
                : '3-Tier Non-Custodial Smart Vaults, Whale Copy, Multi-AI Council & Security Shield'}
            </h1>
            <p className="text-xs text-sub">
              {isFa
                ? 'ترکیب کامل قرارداد هوشمند DollarinoCopyVault با ایزولاسیون ۳ خزانه مجزا (Copy / Compound / Radar)، شورای رای‌گیری هم‌زمان هوش مصنوعی و ۶ موتور کوانت نسل جدید'
                : 'Isolated Copy, Compound & Radar Sub-Vaults powered by DollarinoCopyVault.sol, Multi-AI Parallel Council & 6 Causal Quant Engines'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busyAction}
              onClick={handleTriggerAutonomousTick}
              className="btn-gold px-3.5 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1.5"
            >
              <Zap className="w-3.5 h-3.5" />
              {isFa ? 'اسکن آنی نهنگ‌ها و اجرای تیک' : 'Run Live Bot Tick'}
            </button>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="p-2 rounded-xl bg-[var(--soft)] border hairline text-sub hover:text-main"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Sub-Navigation Pills */}
        <div className="flex flex-wrap gap-1.5 pt-2 border-t hairline">
          {[
            { id: 'vaults' as const, icon: Lock, fa: '۳ خزانه هوشمند مجزا (Sub-Vaults)', en: '3 Isolated Sub-Vaults' },
            { id: 'whales' as const, icon: Users, fa: `نهنگ‌های آن‌چین (${traders.length})`, en: `Smart Whales (${traders.length})` },
            { id: 'quant6' as const, icon: Cpu, fa: 'رقابت ۶ موتور کوانت جدید', en: '6 New Quant Engines' },
            { id: 'council' as const, icon: Sparkles, fa: 'شورای موازی چند AI', en: 'Multi-AI Council' },
            { id: 'shield' as const, icon: ShieldCheck, fa: 'سپر ضد هانی‌پات و راگ‌پول', en: 'Anti-Scam Shield' },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1.5 transition ${
                  active
                    ? 'bg-[var(--gold)] text-black shadow-md'
                    : 'bg-[var(--soft)] text-sub hover:text-main border hairline'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{isFa ? tab.fa : tab.en}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* SECTION 1: 3-TIER ISOLATED NON-CUSTODIAL SUB-VAULTS */}
      {section === 'vaults' && session && (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-4">
            <div className="panel rounded-2xl p-4 border hairline">
              <div className="text-[11px] text-dim font-bold">
                {isFa ? 'موجودی کیف‌پول اصلی' : 'Main Wallet Balance'}
              </div>
              <div className="num text-xl font-black text-main mt-1">
                ${session.mainWalletBalanceUsd.toFixed(2)}
              </div>
              <div className="text-[10px] text-emerald-400 mt-1 font-bold">
                {isFa ? '۱۰۰٪ تحت کنترل کلید خصوصی شما' : '100% Self-Custody'}
              </div>
            </div>

            {[
              {
                id: 'copy' as const,
                titleFa: 'خزانه ۱: کپی‌ترید نهنگ‌ها',
                titleEn: 'Copy-Trade Sub-Vault',
                bal: session.copyVaultBalanceUsd ?? 0,
                color: 'text-sky-400',
              },
              {
                id: 'compound' as const,
                titleFa: 'خزانه ۲: شکارچی سود مرکب',
                titleEn: 'Compound Hunter Sub-Vault',
                bal: session.compoundVaultBalanceUsd ?? 0,
                color: 'text-emerald-400',
              },
              {
                id: 'radar' as const,
                titleFa: 'خزانه ۳: رادار دکس و Perp کوانت',
                titleEn: 'Radar & Quant Perp Sub-Vault',
                bal: session.radarVaultBalanceUsd ?? 0,
                color: 'text-amber-400',
              },
            ].map((v) => (
              <div key={v.id} className="panel rounded-2xl p-4 border hairline">
                <div className="text-[11px] text-dim font-bold">{isFa ? v.titleFa : v.titleEn}</div>
                <div className={`num text-xl font-black mt-1 ${v.color}`}>${v.bal.toFixed(2)}</div>
                <div className="text-[10px] text-sub mt-1">
                  {isFa ? 'ایزوله در برابر ضرر سایر بخش‌ها' : 'Strict Ring-Fenced Margin'}
                </div>
              </div>
            ))}
          </div>

          {/* Deposit / Withdraw Bar */}
          <div className="panel rounded-2xl p-4 border hairline flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-black text-main">
                <ArrowLeftRight className="w-4 h-4 inline me-1 text-[var(--gold)]" />
                {isFa ? 'انتقال آنی بین ولت و خزانه‌های ایزوله:' : 'Instant Sub-Vault Transfer:'}
              </span>
              <select
                value={transferVault}
                onChange={(e) => setTransferVault(e.target.value as VaultId)}
                className="rounded-xl bg-[var(--soft)] border hairline px-3 py-1.5 text-xs font-bold text-main"
              >
                <option value="copy">{isFa ? 'خزانه کپی‌ترید (Copy Vault)' : 'Copy Vault'}</option>
                <option value="compound">{isFa ? 'خزانه سود مرکب (Compound Vault)' : 'Compound Vault'}</option>
                <option value="radar">{isFa ? 'خزانه رادار و کوانت (Radar Vault)' : 'Radar & Quant Vault'}</option>
              </select>
              <input
                type="number"
                value={transferAmount}
                onChange={(e) => setTransferAmount(e.target.value)}
                className="num w-28 rounded-xl bg-[var(--soft)] border hairline px-3 py-1.5 text-xs font-black text-main"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleVaultDepositOrWithdraw('deposit')}
                className="btn-gold px-3.5 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1"
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
                {isFa ? 'واریز به خزانه' : 'Deposit'}
              </button>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleVaultDepositOrWithdraw('withdraw')}
                className="px-3.5 py-2 rounded-xl bg-[var(--soft)] border hairline text-xs font-black text-main inline-flex items-center gap-1"
              >
                <ArrowUpFromLine className="w-3.5 h-3.5" />
                {isFa ? 'برداشت به ولت' : 'Withdraw'}
              </button>
            </div>
          </div>

          {/* Open Vault Positions */}
          <div className="panel rounded-2xl p-4 border hairline space-y-2.5">
            <h3 className="text-sm font-black text-main">
              {isFa
                ? `پوزیشن‌های فعال خزانه‌های هوشمند (${positions.filter((p) => p.status === 'open').length})`
                : `Active Smart Vault Positions (${positions.filter((p) => p.status === 'open').length})`}
            </h3>
            {positions.filter((p) => p.status === 'open').length === 0 ? (
              <p className="text-xs text-dim py-4 text-center">
                {isFa
                  ? 'پوزیشن بازی وجود ندارد. از تب «نهنگ‌های آن‌چین» یک تریدر برتر را دنبال کنید یا «اسکن آنی نهنگ‌ها» را بزنید.'
                  : 'No open vault positions yet. Follow a Smart Whale or trigger a live bot tick.'}
              </p>
            ) : (
              <div className="grid gap-2 md:grid-cols-2">
                {positions
                  .filter((p) => p.status === 'open')
                  .map((pos) => (
                    <div
                      key={pos.id}
                      className="rounded-xl bg-[var(--soft)] border hairline p-3 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="font-black text-main">
                          {pos.tokenSymbol} <span className="text-[10px] uppercase text-dim">({pos.chain})</span>
                        </div>
                        <div className="text-[11px] text-sub">
                          {pos.traderName || pos.source} · Size: ${pos.remainingAmountUsd.toFixed(2)}
                        </div>
                      </div>
                      <div className="text-end num">
                        <div
                          className={`font-black ${
                            pos.unrealizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {pos.unrealizedPnlUsd >= 0 ? '+' : ''}${pos.unrealizedPnlUsd.toFixed(2)}
                        </div>
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 2: ON-CHAIN SMART WHALE LEADERBOARD */}
      {section === 'whales' && (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {traders.slice(0, 12).map((tr) => {
            const isFollowing = rules.some((r) => r.traderId === tr.id && r.status === 'active');
            return (
              <div key={tr.id} className="panel rounded-2xl p-4 border hairline flex flex-col justify-between gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-black text-sm text-main flex items-center gap-1.5">
                      <Trophy className="w-4 h-4 text-[var(--gold)]" />
                      <span>{tr.name}</span>
                    </div>
                    <div className="text-[11px] text-dim font-mono mt-0.5">
                      {tr.chain.toUpperCase()} · {tr.address.slice(0, 6)}...{tr.address.slice(-4)}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-400 text-[11px] font-black num">
                    Win {tr.winRatePct.toFixed(0)}%
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs num bg-[var(--soft)] rounded-xl p-2.5">
                  <div>
                    <div className="text-[10px] text-dim">30d ROI</div>
                    <div className="font-black text-emerald-400">+{tr.pnl30dPct.toFixed(1)}%</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-dim">30d PnL</div>
                    <div className="font-black text-main">${(tr.pnl30dUsd / 1000).toFixed(1)}K</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-dim">Copy Score</div>
                    <div className="font-black text-sky-400">{tr.copyability.score}/100</div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={busyAction || isFollowing}
                  onClick={() => void handleFollowWhale(tr)}
                  className={`w-full py-2 rounded-xl text-xs font-black transition ${
                    isFollowing
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'btn-gold'
                  }`}
                >
                  {isFollowing
                    ? isFa
                      ? '✓ در حال کپی‌ترید ۲۴/۷ در خزانه'
                      : '✓ Active Copy Rule'
                    : isFa
                      ? 'کپی خودکار با ۳ حد سود و استاپ متحرک'
                      : 'Auto-Copy Whale (3-TP + Trailing SL)'}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* SECTION 3: 6 BRAND-NEW CAUSAL QUANT ENGINES SHOWCASE & HEAD-TO-HEAD RACE */}
      {section === 'quant6' && (
        <div className="space-y-4">
          <div className="panel rounded-2xl p-4 border hairline flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Flame className="w-4 h-4 text-amber-400" />
              <span className="text-xs font-black text-main">
                {isFa
                  ? 'مسابقه بک‌تست هم‌زمان هر ۶ موتور کوانت جدید بدون آینده‌نگری (Zero-Lookahead):'
                  : 'Head-to-Head Causal Backtest Across All 6 New Quant Engines:'}
              </span>
              <select
                value={quantSymbol}
                onChange={(e) => setQuantSymbol(e.target.value)}
                className="rounded-xl bg-[var(--soft)] border hairline px-3 py-1.5 text-xs font-black text-main"
              >
                {['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT'].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={runningQuantBt}
              onClick={handleCompareAllQuant}
              className="btn-gold px-4 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              {runningQuantBt
                ? isFa
                  ? 'در حال شبیه‌سازی ۶ موتور...'
                  : 'Running 6 Engines...'
                : isFa
                  ? `اجرای رقابت ۶ استراتژی روی ${quantSymbol}`
                  : `Compare All 6 Engines (${quantSymbol})`}
            </button>
          </div>

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {QUANT_STRATEGIES_CATALOG.map((st) => {
              const row = quantBoard.find((b) => b.strategyKey === st.key);
              return (
                <div key={st.key} className="panel rounded-2xl p-4 border hairline space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span
                      className="px-2.5 py-0.5 rounded-lg text-[10px] font-black"
                      style={{ backgroundColor: `${st.accentHex}22`, color: st.accentHex }}
                    >
                      {st.code}
                    </span>
                    <span className="text-[11px] text-dim font-bold">{st.bestTimeframes.join(' / ')}</span>
                  </div>
                  <div className="font-black text-sm text-main">{isFa ? st.nameFa : st.nameEn}</div>
                  <p className="text-xs text-sub leading-relaxed">{isFa ? st.taglineFa : st.taglineEn}</p>

                  {row && (
                    <div className="grid grid-cols-3 gap-2 rounded-xl bg-[var(--soft)] p-2.5 text-xs num">
                      <div>
                        <div className="text-[10px] text-dim">Return</div>
                        <div className={`font-black ${row.totalReturnPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {row.totalReturnPct >= 0 ? '+' : ''}
                          {row.totalReturnPct}%
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-dim">Win Rate</div>
                        <div className="font-black text-sky-400">{row.winRatePct}%</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-dim">PF / DD</div>
                        <div className="font-black text-main">
                          {row.profitFactor} / -{row.maxDrawdownPct}%
                        </div>
                      </div>
                    </div>
                  )}

                  {onOpenTerminalSymbol && (
                    <button
                      type="button"
                      onClick={() => onOpenTerminalSymbol(quantSymbol)}
                      className="w-full py-1.5 rounded-xl bg-[var(--soft)] border hairline text-xs font-bold text-main hover:border-[var(--gold)] inline-flex items-center justify-center gap-1"
                    >
                      <TrendingUp className="w-3.5 h-3.5 text-[var(--gold)]" />
                      {isFa ? 'باز کردن در ترمینال SuperChart' : 'Open in SuperChart Terminal'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SECTION 4: PARALLEL MULTI-AI COUNCIL */}
      {section === 'council' && (
        <div className="panel rounded-2xl p-4 border hairline space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black text-main flex items-center gap-2">
                <Award className="w-4 h-4 text-[var(--gold)]" />
                {isFa
                  ? `شورای موازی چند هوش مصنوعی (${agents.length} عضو تخصصی فعال)`
                  : `Parallel Multi-AI Voting Council (${agents.length} Specialist Agents)`}
              </h3>
              <p className="text-xs text-sub">
                {isFa
                  ? 'تحلیل هم‌زمان رژیم بازار، مدیریت ریسک، شکار نقدینگی و امنیت قرارداد با رای‌گیری وزنی'
                  : 'Simultaneous multi-agent deliberation across Risk, Alpha, Macro, and On-Chain Security'}
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={councilPrompt}
              onChange={(e) => setCouncilPrompt(e.target.value)}
              className="flex-1 rounded-xl bg-[var(--soft)] border hairline px-3.5 py-2.5 text-xs text-main"
            />
            <button
              type="button"
              disabled={runningCouncil}
              onClick={handleRunCouncil}
              className="btn-gold px-4 py-2.5 rounded-xl text-xs font-black shrink-0"
            >
              {runningCouncil ? (isFa ? 'در حال رای‌گیری شورا...' : 'Deliberating...') : isFa ? 'تشکیل جلسه شورا' : 'Convene Council'}
            </button>
          </div>

          {councilDecision && (
            <div className="space-y-3 pt-2">
              <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-3.5 text-xs space-y-1">
                <div className="font-black text-emerald-400">
                  {isFa ? 'رای نهایی شورا:' : 'Final Verdict:'} {councilDecision.consensusStance.toUpperCase()} (
                  {councilDecision.consensusConfidencePct}% Consensus)
                </div>
                <p className="text-main leading-relaxed">
                  {isFa ? councilDecision.finalSummaryFa : councilDecision.finalSummaryEn}
                </p>
              </div>

              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {councilDecision.agentVotes.map((v) => (
                  <div key={v.agentId} className="rounded-xl bg-[var(--soft)] border hairline p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between font-black text-main">
                      <span>{v.agentName}</span>
                      <span className="text-[var(--gold)]">{v.confidencePct}%</span>
                    </div>
                    <p className="text-sub text-[11px]">{isFa ? v.summaryFa : v.summaryEn}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION 5: ANTI-SCAM & HONEYPOT SECURITY SHIELD */}
      {section === 'shield' && (
        <div className="panel rounded-2xl p-4 border hairline space-y-3.5">
          <h3 className="text-sm font-black text-main flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            {isFa
              ? 'اسکنر امنیتی زنده قرارداد هوشمند (ضد Honeypot، مالیات پنهان و Mint باز)'
              : 'Live Smart-Contract Security & Honeypot Scanner'}
          </h3>

          <div className="flex flex-wrap gap-2">
            <select
              value={scanChain}
              onChange={(e) => setScanChain(e.target.value as ChainId)}
              className="rounded-xl bg-[var(--soft)] border hairline px-3 py-2 text-xs font-bold text-main"
            >
              <option value="solana">Solana</option>
              <option value="bsc">BNB Chain</option>
              <option value="ethereum">Ethereum</option>
              <option value="base">Base</option>
              <option value="arbitrum">Arbitrum</option>
              <option value="tron">Tron</option>
            </select>
            <input
              dir="ltr"
              value={scanAddress}
              onChange={(e) => setScanAddress(e.target.value)}
              placeholder="Contract / Mint Address..."
              className="flex-1 min-w-[240px] rounded-xl bg-[var(--soft)] border hairline px-3.5 py-2 text-xs font-mono text-main"
            />
            <button
              type="button"
              disabled={scanning}
              onClick={handleRunSecurityScan}
              className="btn-gold px-4 py-2 rounded-xl text-xs font-black"
            >
              {scanning ? (isFa ? 'در حال کالبدشکافی...' : 'Scanning...') : isFa ? 'اسکن امنیتی آن‌چین' : 'Scan Contract'}
            </button>
          </div>

          {scanReport && (
            <div className="rounded-2xl bg-[var(--soft)] border hairline p-4 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-black text-sm text-main flex items-center gap-2">
                  {scanReport.isHoneypot ? (
                    <ShieldAlert className="w-5 h-5 text-rose-400" />
                  ) : (
                    <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                  )}
                  <span>
                    {scanReport.chain.toUpperCase()} · {scanReport.tokenAddress.slice(0, 8)}... — Score: {scanReport.safetyScore}/100
                  </span>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-lg font-black uppercase ${
                    scanReport.verdict === 'safe'
                      ? 'bg-emerald-500/20 text-emerald-400'
                      : 'bg-rose-500/20 text-rose-400'
                  }`}
                >
                  {scanReport.verdict}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 num">
                <div>
                  <span className="text-dim">Buy / Sell Tax:</span>{' '}
                  <b>
                    {scanReport.buyTaxPct}% / {scanReport.sellTaxPct}%
                  </b>
                </div>
                <div>
                  <span className="text-dim">Honeypot:</span>{' '}
                  <b className={scanReport.isHoneypot ? 'text-rose-400' : 'text-emerald-400'}>
                    {scanReport.isHoneypot ? 'YES (BLOCKED)' : 'NO (CLEAN)'}
                  </b>
                </div>
                <div>
                  <span className="text-dim">LP Locked:</span>{' '}
                  <b>{scanReport.lpLockedPct}%</b>
                </div>
                <div>
                  <span className="text-dim">Top 10 Holders:</span>{' '}
                  <b>{scanReport.top10HolderPct}%</b>
                </div>
              </div>

              {scanReport.warnings.length > 0 && (
                <div className="text-amber-300 space-y-0.5 pt-1">
                  {scanReport.warnings.map((w, idx) => (
                    <div key={idx}>• {w}</div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
