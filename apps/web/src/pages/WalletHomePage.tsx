import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  BarChart3,
  Bot,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Cpu,
  Layers,
  LineChart,
  Loader2,
  Moon,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  Power,
  QrCode,
  Radar,
  RefreshCw,
  Scale,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  TrendingUp,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import type {
  AiCompoundRiskProfile,
  ChainId,
  CopyPosition,
  CopyRule,
  SmartTrader,
  VaultId,
  WalletMultiChainAsset,
  WalletSessionState,
} from '@dollarino/core';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import { api, isDemoWalletAddress } from '../lib/api';
import { fmtFullDateTime, fmtHoldDuration, fmtSignedPct, fmtSignedUsd, fmtTokenPrice, fmtUsd, shortAddr } from '../lib/format';
import { CoinIcon } from '../components/CoinIcon';
import { ChainLogo, WalletLogo } from '../components/BrandLogos';
import { AnalyticsPanel } from '../components/AnalyticsPanel';
import type { AiAnalyzeRequest } from '../components/AiAnalyzeModal';
import { IosSwitch } from '../components/IosSwitch';
import { TomanEq, useToman } from '../components/TomanContext';
import { VaultCardDeck } from '../components/VaultCardDeck';

type HomeWorkspaceTab = 'positions' | 'bots' | 'analytics';

interface GroupedOpenPosition {
  key: string;
  chain: ChainId;
  tokenAddress: string;
  tokenSymbol: string;
  tokenName: string;
  tokenImage?: string;
  positions: CopyPosition[];
  totalInvestedUsd: number;
  totalRemainingUsd: number;
  avgEntryPriceUsd: number;
  currentPriceUsd: number;
  totalUnrealizedPnlUsd: number;
  totalRealizedPnlUsd: number;
  netPnlUsd: number;
  roiPct: number;
  traderNames: string[];
  confluenceCount: number;
  safetyScore: number;
  primaryPos: CopyPosition;
}

export function WalletHomePage({
  lang,
  session,
  walletLabel,
  rules,
  positions,
  traders,
  ticking,
  onManualTick,
  onDepositVault,
  onWithdrawVault,
  onOpenVaultModal,
  onManualSell,
  onCloseAllPositions,
  onOpenWalletAssets,
  onConsolidatePositions,
  onEditPositionTpSl,
  onOpenPositionChart,
  onToggleRule,
  onBulkSetRulesStatus,
  onDeleteRule,
  onEditRule,
  onNavigate,
  onKillSwitch,
  onAnalyzeWithAi,
  onToggleSleepSafe,
  onToggleAutoGuardian,
  onRunGuardian,
  onConfigureAccountAi,
  suspiciousCount = 0,
  hideBalances = false,
  onToggleBot,
  onSetDemoBalance,
  onOpenProfitCardStudio,
  onOpenPublicVerify,
  aiEngineLabel,
  aiEngineIsReal = false,
  onOpenBotConsent,
  onToggleTradingEngine,
  onOpenAiSettings,
}: {
  lang: Lang;
  session: WalletSessionState;
  walletLabel?: string;
  rules: CopyRule[];
  positions: CopyPosition[];
  traders: SmartTrader[];
  ticking: boolean;
  onManualTick: () => void;
  onDepositVault: (amountUsd: number, vault?: VaultId) => Promise<void>;
  onWithdrawVault: (amountUsd: number, vault?: VaultId) => Promise<void>;
  onOpenVaultModal?: (mode: 'deposit' | 'withdraw' | 'transfer', vault: VaultId) => void;
  onManualSell: (posId: string, pct: number) => Promise<void>;
  onCloseAllPositions?: (filter: 'all' | 'profitable' | 'losing') => Promise<void>;
  onOpenWalletAssets?: () => void;
  onConsolidatePositions?: () => Promise<void>;
  onEditPositionTpSl?: (pos: CopyPosition) => void;
  onOpenPositionChart?: (pos: CopyPosition) => void;
  onToggleRule: (rule: CopyRule) => Promise<void>;
  onBulkSetRulesStatus?: (status: 'active' | 'paused') => Promise<void>;
  onDeleteRule: (ruleId: string) => Promise<void>;
  onEditRule: (rule: CopyRule) => void;
  onNavigate: (tab: 'quant' | 'traders' | 'radar' | 'shield' | 'ai' | 'vault') => void;
  onKillSwitch: () => void;
  onAnalyzeWithAi?: (req: AiAnalyzeRequest) => void;
  onToggleSleepSafe?: (enabled: boolean) => Promise<void>;
  onToggleAutoGuardian?: (enabled: boolean) => Promise<void>;
  onRunGuardian?: () => Promise<void>;
  onConfigureAccountAi?: (riskProfile: AiCompoundRiskProfile) => Promise<{
    riskProfile: AiCompoundRiskProfile;
    executionSource: string;
    summaryFa: string;
    summaryEn: string;
    applied: {
      guardrails: { dailyLossLimitUsd: number; defaultSlippagePct: number; profitSkimPct?: number };
      radarSettings: { quickScalpDefaultUsd: number; minSafetyScore: number };
    };
  } | null>;
  suspiciousCount?: number;
  hideBalances?: boolean;
  onToggleBot?: () => void;
  onSetDemoBalance?: (mainWalletBalanceUsd: number) => Promise<void>;
  onOpenProfitCardStudio?: () => void;
  onOpenPublicVerify?: (code?: string) => void;
  aiEngineLabel?: string;
  aiEngineIsReal?: boolean;
  onOpenBotConsent?: () => void;
  onToggleTradingEngine?: (engine: 'copyTrade' | 'dexRadar' | 'compound', next: boolean) => Promise<void> | void;
  onOpenAiSettings?: () => void;
}) {
  const isFa = lang === 'fa';
  const { showToman, toggleToman, usdtToman, rate, setCalculatorOpen } = useToman();
  const [workspaceTab, setWorkspaceTab] = useState<HomeWorkspaceTab>('positions');
  const [posTab, setPosTab] = useState<'open' | 'closed'>('open');
  const [historySourceFilter, setHistorySourceFilter] = useState<'all' | 'copy_bot' | 'quick_scalp'>('all');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [transferModal, setTransferModal] = useState<'deposit' | 'withdraw' | null>(null);
  const [transferAmount, setTransferAmount] = useState('100');
  const [transferBusy, setTransferBusy] = useState(false);
  const [sellingId, setSellingId] = useState<string | null>(null);
  const [closingGroupKey, setClosingGroupKey] = useState<string | null>(null);
  const [closingAll, setClosingAll] = useState(false);
  const [consolidating, setConsolidating] = useState(false);
  const [sleepBusy, setSleepBusy] = useState(false);
  const [guardianSwitchBusy, setGuardianSwitchBusy] = useState(false);
  const [guardianBusy, setGuardianBusy] = useState(false);
  const [aiRiskProfile, setAiRiskProfile] = useState<AiCompoundRiskProfile>(
    session.compoundStrategy?.aiRiskProfile || 'balanced'
  );
  const [aiConfiguring, setAiConfiguring] = useState(false);
  const [lastAccountAiSummary, setLastAccountAiSummary] = useState<{
    summaryFa: string;
    summaryEn: string;
    dailyLoss: number;
    slippage: number;
    skimPct: number;
    radarBudget: number;
    minScore: number;
    realAi: boolean;
  } | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [editingDemoBal, setEditingDemoBal] = useState(false);
  const [demoBalInput, setDemoBalInput] = useState(String(session.mainWalletBalanceUsd));
  const [savingDemoBal, setSavingDemoBal] = useState(false);
  const [liveAssets, setLiveAssets] = useState<WalletMultiChainAsset[]>([]);
  const [loadingLiveAssets, setLoadingLiveAssets] = useState(false);

  useEffect(() => {
    const addr = session.walletAddress;
    if (!addr || isDemoWalletAddress(addr)) {
      setLiveAssets([]);
      return;
    }
    let cancelled = false;
    setLoadingLiveAssets(true);
    api
      .getWalletAssets(addr)
      .then((res) => {
        if (!cancelled) {
          setLiveAssets(
            (res.assets || []).filter((a) => a.source === 'onchain_rpc' && a.balance > 0)
          );
        }
      })
      .catch(() => {
        if (!cancelled) setLiveAssets([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingLiveAssets(false);
      });
    return () => {
      cancelled = true;
    };
  }, [session.walletAddress, session.mainWalletBalanceUsd]);

  const openPositions = useMemo(() => positions.filter((p) => p.status === 'open'), [positions]);
  const closedPositions = useMemo(() => positions.filter((p) => p.status === 'closed'), [positions]);

  const unrealizedPnl = useMemo(
    () => openPositions.reduce((sum, p) => sum + (p.unrealizedPnlUsd || 0), 0),
    [openPositions]
  );
  const openMarketValue = useMemo(
    () => openPositions.reduce((sum, p) => sum + p.remainingAmountUsd + (p.unrealizedPnlUsd || 0), 0),
    [openPositions]
  );
  const vaultEquity = session.vaultBalanceUsd + openMarketValue;
  const totalNetWorth = session.mainWalletBalanceUsd + vaultEquity;
  const totalPnl = (session.totalRealizedPnlUsd || 0) + unrealizedPnl;
  const activeRulesCount = rules.filter((r) => r.status === 'active').length;
  const pausedRulesCount = rules.filter((r) => r.status !== 'active').length;
  const filteredClosedPositions = useMemo(() => {
    if (historySourceFilter === 'all') return closedPositions;
    if (historySourceFilter === 'quick_scalp') {
      return closedPositions.filter((p) => p.source === 'quick_scalp' || p.source === 'compound_hunter');
    }
    return closedPositions.filter((p) => p.source !== 'quick_scalp' && p.source !== 'compound_hunter');
  }, [closedPositions, historySourceFilter]);

  const groupedOpenPositions = useMemo<GroupedOpenPosition[]>(() => {
    const map = new Map<string, CopyPosition[]>();
    for (const p of openPositions) {
      const k = `${p.chain}:${(p.tokenAddress || p.tokenSymbol).toLowerCase()}`;
      const arr = map.get(k) || [];
      arr.push(p);
      map.set(k, arr);
    }
    const groups: GroupedOpenPosition[] = [];
    for (const [key, list] of map.entries()) {
      const sorted = [...list].sort((a, b) => b.remainingAmountUsd - a.remainingAmountUsd);
      const primaryPos = sorted[0];
      const totalInvestedUsd = list.reduce((s, p) => s + p.initialAmountUsd, 0);
      const totalRemainingUsd = list.reduce((s, p) => s + p.remainingAmountUsd, 0);
      const weightedEntryNum = list.reduce((s, p) => s + p.entryPriceUsd * p.remainingAmountUsd, 0);
      const avgEntryPriceUsd = totalRemainingUsd > 0 ? weightedEntryNum / totalRemainingUsd : primaryPos.entryPriceUsd;
      const currentPriceUsd = primaryPos.currentPriceUsd || avgEntryPriceUsd;
      const totalUnrealizedPnlUsd = list.reduce((s, p) => s + (p.unrealizedPnlUsd || 0), 0);
      const totalRealizedPnlUsd = list.reduce((s, p) => s + (p.realizedPnlUsd || 0), 0);
      const netPnlUsd = totalUnrealizedPnlUsd + totalRealizedPnlUsd;
      const roiPct = totalInvestedUsd > 0 ? (netPnlUsd / totalInvestedUsd) * 100 : 0;
      const traderSet = new Set<string>();
      for (const p of list) {
        if (p.contributors && p.contributors.length > 0) {
          p.contributors.forEach((c) => traderSet.add(c.traderName));
        } else if (p.traderName) {
          traderSet.add(p.traderName);
        }
      }
      const traderNames = Array.from(traderSet);
      const confluenceCount = Math.max(
        traderNames.length,
        list.reduce((m, p) => Math.max(m, p.confluenceCount || 1), 1),
        list.length
      );
      groups.push({
        key,
        chain: primaryPos.chain,
        tokenAddress: primaryPos.tokenAddress,
        tokenSymbol: primaryPos.tokenSymbol,
        tokenName: primaryPos.tokenName,
        tokenImage: primaryPos.tokenImage,
        positions: sorted,
        totalInvestedUsd,
        totalRemainingUsd,
        avgEntryPriceUsd,
        currentPriceUsd,
        totalUnrealizedPnlUsd,
        totalRealizedPnlUsd,
        netPnlUsd,
        roiPct,
        traderNames,
        confluenceCount,
        safetyScore: primaryPos.safetyScore,
        primaryPos,
      });
    }
    return groups.sort((a, b) => b.totalRemainingUsd - a.totalRemainingUsd);
  }, [openPositions]);

  const mergeableDuplicateCount = useMemo(() => {
    let extras = 0;
    for (const g of groupedOpenPositions) {
      const mergeable = g.positions.filter((p) => !p.tp1Hit && p.remainingPct >= 99.9);
      if (mergeable.length > 1) extras += mergeable.length - 1;
    }
    return extras;
  }, [groupedOpenPositions]);

  const copyAddress = () => {
    void navigator.clipboard?.writeText(session.walletAddress);
    setCopiedAddr(true);
    window.setTimeout(() => setCopiedAddr(false), 1500);
  };

  const handleTransferSubmit = async () => {
    const val = Number(transferAmount);
    if (!transferModal || !Number.isFinite(val) || val <= 0) return;
    setTransferBusy(true);
    try {
      if (transferModal === 'deposit') {
        await onDepositVault(val);
      } else {
        await onWithdrawVault(val);
      }
      setTransferModal(null);
    } finally {
      setTransferBusy(false);
    }
  };

  const handleCloseGroup = async (group: GroupedOpenPosition, pct = 100) => {
    setClosingGroupKey(`${group.key}:${pct}`);
    try {
      for (const p of group.positions) {
        await onManualSell(p.id, pct);
      }
    } finally {
      setClosingGroupKey(null);
    }
  };

  const handleBulkRules = async (status: 'active' | 'paused') => {
    if (!onBulkSetRulesStatus) return;
    setBulkBusy(true);
    try {
      await onBulkSetRulesStatus(status);
    } finally {
      setBulkBusy(false);
    }
  };

  const [closingAllFilter, setClosingAllFilter] = useState<'all' | 'profitable' | 'losing' | null>(null);
  const profitableOpenPositions = useMemo(
    () => openPositions.filter((p) => p.unrealizedPnlUsd + p.realizedPnlUsd > 0),
    [openPositions]
  );
  const losingOpenPositions = useMemo(
    () => openPositions.filter((p) => p.unrealizedPnlUsd + p.realizedPnlUsd <= 0),
    [openPositions]
  );

  const handleCloseAll = async (filter: 'all' | 'profitable' | 'losing') => {
    if (!onCloseAllPositions) return;
    setClosingAll(true);
    setClosingAllFilter(filter);
    try {
      await onCloseAllPositions(filter);
    } finally {
      setClosingAll(false);
      setClosingAllFilter(null);
    }
  };

  const handleConsolidate = async () => {
    if (!onConsolidatePositions) return;
    setConsolidating(true);
    try {
      await onConsolidatePositions();
    } finally {
      setConsolidating(false);
    }
  };

  const walletLogoKind: 'universal' | 'evm' | 'solana' | 'tron' =
    session.chainType === 'solana'
      ? 'solana'
      : session.chainType === 'tron'
        ? 'tron'
        : session.chainType === 'evm'
          ? 'evm'
          : 'universal';

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* NEW v4.0 PRO QUANT TERMINAL & 6-ENGINE LAUNCH BANNER */}
      <div
        onClick={() => onNavigate('quant')}
        className="glass-card rounded-[24px] p-3.5 sm:p-4 border border-blue-500/35 hover:border-blue-500/70 transition cursor-pointer flex flex-wrap items-center justify-between gap-3 relative overflow-hidden"
        style={{
          background:
            'linear-gradient(125deg, rgba(37,99,235,0.16) 0%, rgba(16,185,129,0.10) 55%, rgba(139,92,246,0.10) 100%)',
        }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white grid place-items-center shrink-0 shadow-md">
            <LineChart className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-black text-xs sm:text-sm text-main">
                {t(
                  lang,
                  'ترمینال کوانت پرو، سوپرچارت و ۶ استراتژی الگوریتمی نسل جدید',
                  'Pro Quant Terminal, SuperChart & 6 Next-Gen Quant Engines'
                )}
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500 text-white">
                NEW v4.0
              </span>
            </div>
            <div className="text-[11px] text-sub truncate">
              {t(
                lang,
                'AstraPulse · Vortex Squeeze · Chronos VWAP · Aegis Sweep · Helios · Nexus-6X + فیوچرز دکس غیرحضانتی',
                'AstraPulse · Vortex Squeeze · Chronos VWAP · Aegis Sweep · Helios · Nexus-6X + Non-Custodial Perp DEX'
              )}
            </div>
          </div>
        </div>
        <span className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shrink-0 inline-flex items-center gap-1.5 shadow-sm">
          <Zap className="w-3.5 h-3.5" />
          {t(lang, 'بازکردن ترمینال کوانت', 'Open Quant Terminal')}
        </span>
      </div>

      {/* 1. SIGNATURE DUAL HERO CARDS: MAIN WALLET (OBSIDIAN-GOLD / CHAMPAGNE-IVORY) + 24/7 COPY VAULT (COBALT-EMERALD) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* A) SIGNATURE MAIN PERSONAL WALLET CARD */}
        <div className="lg:col-span-5 ios-wallet-card rounded-[26px] sm:rounded-[28px] p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-1 rounded-full text-[10px] font-black bg-amber-500/20 dark:bg-amber-400/25 border border-amber-600/40 dark:border-amber-300/45 text-amber-950 dark:text-amber-100 inline-flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3 text-amber-700 dark:text-amber-300" />
                  {t(lang, 'کیف‌پول اصلی · ۱۰۰٪ ایزوله', 'PRIMARY WALLET · SAFE')}
                </span>
                <span className="ios-glass-stat px-2.5 py-1 rounded-full text-[11px] font-extrabold inline-flex items-center gap-1.5">
                  <WalletLogo wallet={walletLogoKind} size={15} />
                  <span>{walletLabel || 'Trust Wallet'}</span>
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      session.ownershipStatus === 'verified_owner'
                        ? 'bg-emerald-400'
                        : session.ownershipStatus === 'watch_only'
                          ? 'bg-amber-400'
                          : 'bg-slate-400'
                    }`}
                  />
                </span>
                {session.ownershipStatus === 'verified_owner' ? (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/20 border border-emerald-600/40 text-emerald-950 dark:text-emerald-200 inline-flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3 text-emerald-700 dark:text-emerald-300" />
                    {t(lang, 'امضا تایید شده ✓', 'Signed ✓')}
                  </span>
                ) : session.ownershipStatus === 'watch_only' ? (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500/20 border border-amber-600/40 text-amber-950 dark:text-amber-200 inline-flex items-center gap-1">
                    {t(lang, 'مشاهده‌ای', 'Watch-Only')}
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={copyAddress}
                  className="ios-glass-stat px-2.5 py-1 rounded-full text-[10px] font-mono inline-flex items-center gap-1 hover:brightness-110 transition"
                >
                  <span>{shortAddr(session.walletAddress)}</span>
                  {copiedAddr ? <Check className="w-3 h-3 text-emerald-300" /> : <Copy className="w-3 h-3 opacity-80" />}
                </button>
              </div>
              <div className="text-xs font-extrabold text-amber-950/90 dark:text-amber-100/90 pt-1">
                {session.executionMode === 'paper'
                  ? t(lang, 'موجودی کیف‌پول دمو (قابل تنظیم دلخواه)', 'Demo Wallet Balance (User Editable)')
                  : t(lang, 'موجودی کیف‌پول شخصی اصلی (غیرقابل لمس ربات)', 'Personal Main Wallet (Untouched by Bot)')}
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-block text-3xl sm:text-[36px] font-black num tracking-tight leading-none">
                    {hideBalances ? '•••••' : fmtUsd(session.mainWalletBalanceUsd, 2)}
                  </span>
                  {session.executionMode === 'paper' && onSetDemoBalance && (
                    <button
                      type="button"
                      onClick={() => {
                        setDemoBalInput(String(session.mainWalletBalanceUsd));
                        setEditingDemoBal((v) => !v);
                      }}
                      className="ios-glass-stat px-2.5 py-1 rounded-full text-[10.5px] font-black inline-flex items-center gap-1 hover:brightness-110 transition cursor-pointer whitespace-nowrap"
                    >
                      <Pencil className="w-3 h-3" />
                      {t(lang, 'تغییر موجودی', 'Edit Balance')}
                    </button>
                  )}
                </div>

                {editingDemoBal && session.executionMode === 'paper' && onSetDemoBalance && (
                  <div className="mt-2 p-2.5 rounded-2xl ios-glass-stat space-y-2">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min="0"
                        step="1"
                        dir="ltr"
                        value={demoBalInput}
                        onChange={(e) => setDemoBalInput(e.target.value)}
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-white/90 dark:bg-slate-900/90 text-slate-900 dark:text-white text-xs font-black num border border-white/30"
                        placeholder="500"
                      />
                      <button
                        type="button"
                        disabled={savingDemoBal}
                        onClick={async () => {
                          const val = Math.max(0, Number(demoBalInput) || 0);
                          setSavingDemoBal(true);
                          try {
                            await onSetDemoBalance(val);
                            setEditingDemoBal(false);
                          } finally {
                            setSavingDemoBal(false);
                          }
                        }}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black whitespace-nowrap shrink-0"
                      >
                        {savingDemoBal ? '...' : t(lang, 'ثبت', 'Save')}
                      </button>
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      {[50, 100, 500, 1000].map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setDemoBalInput(String(v))}
                          className="py-1 rounded-lg bg-black/15 dark:bg-white/10 text-[10px] font-black num hover:bg-black/25 transition"
                        >
                          ${v}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="mt-1">
                  <TomanEq
                    usd={session.mainWalletBalanceUsd}
                    hidden={hideBalances}
                    lang={lang}
                    compact={false}
                    className="text-[11.5px] font-black text-amber-950/90 dark:text-emerald-200"
                  />
                </div>
              </div>
              <div className="text-[11px] text-amber-950/80 dark:text-blue-100/85 font-bold pt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span>
                  {t(lang, 'کل دارایی (کیف‌پول + خزانه):', 'Total Net Worth:')}{' '}
                  <span className="num font-black">{hideBalances ? '•••••' : fmtUsd(totalNetWorth, 2)}</span>
                </span>
                <TomanEq
                  usd={totalNetWorth}
                  hidden={hideBalances}
                  lang={lang}
                  compact
                  className="text-[10.5px] font-extrabold opacity-90"
                />
              </div>
            </div>

            <img
              src="/images/transparent/piggy-wallet-3d.webp"
              alt="Main Wallet"
              className="w-16 h-16 sm:w-20 sm:h-20 object-contain shrink-0 drop-shadow-2xl animate-float"
            />
          </div>

          {/* LIVE USDT -> TOMAN CONTROL STRIP DIRECTLY ON MAIN WALLET CARD (STRICT SINGLE-ROW ON MOBILE) */}
          <div
            data-testid="toman-calc-strip"
            className="ios-glass-stat rounded-2xl px-2 sm:px-3 py-1.5 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1.5"
          >
            <button
              type="button"
              onClick={toggleToman}
              title={t(lang, 'فعال یا غیرفعال کردن نمایش معادل تومانی کنار همه مبالغ دلاری سایت', 'Toggle Toman Equivalents Across Entire Site')}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-xl text-[10px] sm:text-[10.5px] font-black border transition shrink-0 whitespace-nowrap cursor-pointer ${
                showToman
                  ? 'bg-emerald-500 text-white border-emerald-400/70 shadow-xs'
                  : 'bg-slate-200/90 dark:bg-white/12 text-slate-700 dark:text-white/85 border-slate-300 dark:border-white/20'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${showToman ? 'bg-white' : 'bg-slate-500 dark:bg-white/40'}`} />
              <span>{showToman ? t(lang, 'تومان روشن', 'IRT ON') : t(lang, 'تومان خاموش', 'IRT OFF')}</span>
            </button>

            <button
              type="button"
              onClick={toggleToman}
              className="min-w-0 text-center num text-[10px] sm:text-[11px] font-extrabold opacity-95 truncate cursor-pointer px-0.5"
              title={t(lang, `نرخ لحظه‌ای تتر: ${usdtToman.toLocaleString('en-US')} تومان`, `Live USDT: ${usdtToman.toLocaleString('en-US')} IRT`)}
            >
              {t(lang, `تتر: ${usdtToman.toLocaleString('en-US')} ت`, `USDT: ${usdtToman.toLocaleString('en-US')}`)}
            </button>

            <button
              type="button"
              onClick={() => setCalculatorOpen(true)}
              className="px-2 sm:px-2.5 py-1 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[10px] sm:text-[10.5px] font-black inline-flex items-center gap-1 shadow-sm transition cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Calculator className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
              <span>{t(lang, 'ماشین‌حساب', 'Calc')}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (onOpenVaultModal) {
                  onOpenVaultModal('deposit', 'copy');
                } else {
                  setTransferAmount('100');
                  setTransferModal('deposit');
                }
              }}
              className="flex-1 ios-glass-gold-btn py-2.5 px-3 rounded-2xl text-xs font-black inline-flex items-center justify-center gap-1.5"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
              {t(lang, 'شارژ خزانه‌ها', 'Fund Vaults')}
            </button>
            <button
              type="button"
              onClick={() => {
                if (onOpenVaultModal) {
                  onOpenVaultModal('withdraw', 'copy');
                } else {
                  setTransferAmount(String(Math.min(50, Math.floor(session.vaultBalanceUsd || 0)) || 25));
                  setTransferModal('withdraw');
                }
              }}
              className="flex-1 ios-glass-btn py-2.5 px-3 rounded-2xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
            >
              <ArrowUpFromLine className="w-3.5 h-3.5" />
              {t(lang, 'برداشت به ولت', 'Withdraw')}
            </button>
            <button
              type="button"
              onClick={onKillSwitch}
              title={t(lang, 'توقف اضطراری (Kill Switch)', 'Emergency Kill Switch')}
              className="ios-glass-btn h-10 w-10 rounded-2xl grid place-items-center shrink-0 text-rose-300"
            >
              <ShieldAlert className="w-4 h-4" />
            </button>
          </div>
          {!isDemoWalletAddress(session.walletAddress) && (liveAssets.length > 0 || loadingLiveAssets) && (
            <div className="ios-glass-stat rounded-2xl px-2.5 py-2 space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-extrabold opacity-90">
                <span>{t(lang, 'دارایی‌های آن‌چین کیف‌پول:', 'On-Chain Held Assets:')}</span>
                {loadingLiveAssets && <Loader2 className="w-3 h-3 animate-spin" />}
              </div>
              {liveAssets.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {liveAssets.slice(0, 6).map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => onOpenWalletAssets?.()}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/12 hover:bg-white/20 border border-white/15 text-[10px] font-black num cursor-pointer transition"
                      title={`${a.name} (${a.chain.toUpperCase()})`}
                    >
                      <span>{a.balance.toLocaleString('en-US', { maximumFractionDigits: 4 })}</span>
                      <span className="text-amber-300">{a.symbol.split(' ')[0]}</span>
                      {a.valueUsd > 0 && <span className="opacity-75">({fmtUsd(a.valueUsd, 2)})</span>}
                    </button>
                  ))}
                  {liveAssets.length > 6 && (
                    <button
                      type="button"
                      onClick={() => onOpenWalletAssets?.()}
                      className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-black cursor-pointer"
                    >
                      +{liveAssets.length - 6}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          {onOpenWalletAssets && (
            <button
              type="button"
              onClick={onOpenWalletAssets}
              className="w-full ios-glass-stat hover:bg-white/15 py-2 px-3 rounded-xl text-[11px] font-extrabold inline-flex items-center justify-between gap-2 transition cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-amber-300" />
                {t(lang, 'مشاهده همه دارایی‌های کیف‌پول و مجوزهای معامله', 'View All Multi-Chain Assets & Trading Permissions')}
              </span>
              <span className="text-[10px] font-black text-emerald-300">
                {t(lang, 'باز کردن ←', 'Open →')}
              </span>
            </button>
          )}
        </div>

        {/* B) SLEEK BANKING-APP SWIPEABLE 2-VAULT CARD STACK (Copy-Trade · Live Radar — Compound Strategy toggles inline!) */}
        <div className="lg:col-span-7">
          <VaultCardDeck
            lang={lang}
            session={session}
            ticking={ticking}
            hideBalances={hideBalances}
            onManualTick={onManualTick}
            onOpenVaultModal={onOpenVaultModal}
            onNavigate={onNavigate}
          />
        </div>
      </section>

      {/* 2. UNIFIED MASTER BOT POWER, FULL-ACCOUNT AI SETUP & 24/7 GUARDIAN CONTROL HUB */}
      <section
        data-testid="home-control-hub"
        className="panel rounded-[26px] p-3.5 sm:p-4 border border-blue-500/25 space-y-3"
      >
        {/* TOP ROW: MASTER BOT POWER + FULL ACCOUNT AI CONFIGURATOR */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
          {/* A) Dedicated Master Bot On/Off Control (Removed from Guardian card!) */}
          {onToggleBot && (
            <div
              className={`lg:col-span-4 rounded-2xl p-3 border flex items-center justify-between gap-3 transition ${
                session.autoLoopEnabled
                  ? 'bg-emerald-500/12 border-emerald-500/40'
                  : 'bg-amber-500/10 border-amber-500/35'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-10 h-10 rounded-2xl grid place-items-center shrink-0 border ${
                    session.autoLoopEnabled
                      ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-500 dark:text-emerald-300'
                      : 'bg-amber-500/20 border-amber-400/40 text-amber-600 dark:text-amber-300'
                  }`}
                >
                  <Power className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-[13px] font-black text-main flex items-center gap-1.5 flex-wrap">
                    <span>{t(lang, 'ربات ترید ۲۴/۷', '24/7 Trading Bot')}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[9.5px] font-black ${
                        session.autoLoopEnabled
                          ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {session.autoLoopEnabled ? t(lang, 'روشن', 'ON') : t(lang, 'خاموش', 'OFF')}
                    </span>
                  </div>
                  <div className="text-[10.5px] text-sub truncate mt-0.5">
                    {session.autoLoopEnabled
                      ? t(
                          lang,
                          `${activeRulesCount} ربات کپی · موتور فعال: ${[
                            (session.activeTradingEngines?.copyTrade ?? true) ? 'کپی‌ترید' : null,
                            (session.activeTradingEngines?.dexRadar ?? Boolean(session.radarSettings?.enabled)) ? 'رادار دکس' : null,
                            (session.activeTradingEngines?.compound ?? Boolean(session.compoundStrategy?.enabledOnCopyTrade || session.compoundStrategy?.enabledOnDexRadar)) ? 'سود مرکب' : null,
                          ].filter(Boolean).join(' + ') || 'در حال آماده‌سازی'}`,
                          `${activeRulesCount} rules · Running: ${[
                            (session.activeTradingEngines?.copyTrade ?? true) ? 'Copy' : null,
                            (session.activeTradingEngines?.dexRadar ?? Boolean(session.radarSettings?.enabled)) ? 'Radar' : null,
                            (session.activeTradingEngines?.compound ?? Boolean(session.compoundStrategy?.enabledOnCopyTrade || session.compoundStrategy?.enabledOnDexRadar)) ? 'Compound' : null,
                          ].filter(Boolean).join(' + ') || 'Ready'}`
                        )
                      : session.botTermsAccepted
                        ? t(lang, 'قوانین تایید شده · آماده روشن شدن دستی', 'Rules accepted · Ready for manual start')
                        : t(lang, 'خاموش · ابتدا قوانین را تایید و موتور را انتخاب کنید', 'OFF · Confirm rules & select engine first')}
                  </div>
                </div>
              </div>
              <IosSwitch
                checked={session.autoLoopEnabled}
                accent="emerald"
                size="md"
                ariaLabel={t(lang, 'روشن یا خاموش کردن کل ربات', 'Master Bot Power Toggle')}
                onChange={() => onToggleBot()}
              />
            </div>
          )}

          {/* B) Full-Account AI Auto-Configuration Card */}
          <div
            className={`${
              onToggleBot ? 'lg:col-span-8' : 'lg:col-span-12'
            } rounded-2xl p-3 border border-violet-500/35 bg-gradient-to-br from-violet-500/10 via-blue-500/5 to-transparent flex flex-col sm:flex-row sm:items-center justify-between gap-3`}
          >
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="w-7 h-7 rounded-xl bg-gradient-to-br from-violet-600 to-blue-600 text-white grid place-items-center shrink-0">
                  <Sparkles className="w-3.5 h-3.5" />
                </span>
                <span className="text-xs sm:text-[13px] font-black text-main">
                  {t(lang, 'تنظیم کامل کل حساب با هوش مصنوعی', 'Configure Full Account with AI')}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[9.5px] font-black bg-violet-500/15 text-violet-700 dark:text-violet-300">
                  {t(lang, `موجودی مبنا: ${fmtUsd(totalNetWorth, 0)}`, `Account: ${fmtUsd(totalNetWorth, 0)}`)}
                </span>
              </div>
              <p className="text-[10.5px] text-sub leading-relaxed">
                {t(
                  lang,
                  'تنظیم خودکار ریسک، سقف ضرر روزانه، اسلیپیج، سود مرکب، رادار دکس و سپر ضداسکم دقیقاً متناسب با موجودی واقعی حساب شما.',
                  'Auto-tunes risk guardrails, daily loss, slippage, compound sizing, DEX radar & anti-scam rules to match your exact account balance.'
                )}
              </p>
            </div>

            <div className="flex flex-col sm:items-end gap-2 shrink-0 w-full sm:w-auto">
              <div className="grid grid-cols-3 gap-1 p-0.5 rounded-xl surface-soft border hairline w-full sm:w-auto">
                {(
                  [
                    { id: 'conservative' as const, fa: 'کم‌ریسک', en: 'Safe' },
                    { id: 'balanced' as const, fa: 'متعادل', en: 'Balanced' },
                    { id: 'aggressive' as const, fa: 'تهاجمی', en: 'Aggressive' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setAiRiskProfile(p.id)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-black transition cursor-pointer whitespace-nowrap ${
                      aiRiskProfile === p.id
                        ? 'bg-violet-600 text-white shadow-xs'
                        : 'text-sub hover:text-main'
                    }`}
                  >
                    {isFa ? p.fa : p.en}
                  </button>
                ))}
              </div>

              {onConfigureAccountAi && (
                <button
                  type="button"
                  data-testid="home-ai-configure-btn"
                  disabled={aiConfiguring}
                  onClick={async () => {
                    setAiConfiguring(true);
                    try {
                      const res = await onConfigureAccountAi(aiRiskProfile);
                      if (res) {
                        setLastAccountAiSummary({
                          summaryFa: res.summaryFa,
                          summaryEn: res.summaryEn,
                          dailyLoss: res.applied.guardrails.dailyLossLimitUsd,
                          slippage: res.applied.guardrails.defaultSlippagePct,
                          skimPct: res.applied.guardrails.profitSkimPct ?? 0,
                          radarBudget: res.applied.radarSettings.quickScalpDefaultUsd,
                          minScore: res.applied.radarSettings.minSafetyScore,
                          realAi: res.executionSource !== 'algorithmic_fallback',
                        });
                      }
                    } finally {
                      setAiConfiguring(false);
                    }
                  }}
                  className="w-full sm:w-auto px-3.5 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:brightness-110 text-white text-[11px] font-black inline-flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  {aiConfiguring ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  {t(lang, 'تنظیم کل حساب با هوش مصنوعی', 'Auto-Configure Account with AI')}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* AI APPLIED SUMMARY BANNER (Shown after running Full-Account AI Config) */}
        {lastAccountAiSummary && (
          <div
            data-testid="home-ai-summary-banner"
            className="rounded-2xl p-3 bg-violet-500/10 border border-violet-500/30 space-y-2"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="text-[11px] font-black text-main flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-emerald-500" />
                <span>
                  {lastAccountAiSummary.realAi
                    ? t(lang, 'تنظیم شده توسط شورای هوش مصنوعی واقعی ✓', 'Configured by Live Multi-AI Council ✓')
                    : t(lang, 'تنظیمات بهینه بر اساس موجودی حساب اعمال شد ✓', 'Balance-Scaled AI Settings Applied ✓')}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setLastAccountAiSummary(null)}
                className="text-[10px] font-bold text-dim hover:text-main"
              >
                {t(lang, 'بستن', 'Dismiss')}
              </button>
            </div>
            <p className="text-[11px] text-sub leading-relaxed">
              {isFa ? lastAccountAiSummary.summaryFa : lastAccountAiSummary.summaryEn}
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 text-[10px] font-black">
              <div className="rounded-xl surface-soft px-2.5 py-1.5 num">
                <span className="text-dim block text-[9px]">{t(lang, 'سقف ضرر روزانه', 'Daily Loss')}</span>
                ${lastAccountAiSummary.dailyLoss}
              </div>
              <div className="rounded-xl surface-soft px-2.5 py-1.5 num">
                <span className="text-dim block text-[9px]">{t(lang, 'اسلیپیج پیش‌فرض', 'Slippage')}</span>
                {lastAccountAiSummary.slippage}%
              </div>
              <div className="rounded-xl surface-soft px-2.5 py-1.5 num">
                <span className="text-dim block text-[9px]">{t(lang, 'قفل سود خودکار', 'Auto-Skim')}</span>
                {lastAccountAiSummary.skimPct}%
              </div>
              <div className="rounded-xl surface-soft px-2.5 py-1.5 num">
                <span className="text-dim block text-[9px]">{t(lang, 'ترید رادار دکس', 'Radar Stake')}</span>
                ${lastAccountAiSummary.radarBudget}
              </div>
              <div className="col-span-2 sm:col-span-1 rounded-xl surface-soft px-2.5 py-1.5 num">
                <span className="text-dim block text-[9px]">{t(lang, 'حداقل امنیت توکن', 'Min Safety')}</span>
                {lastAccountAiSummary.minScore}/100
              </div>
            </div>
          </div>
        )}

        {/* MIDDLE ROW: ACTIVE BOT ENGINE SELECTOR & RULES CONSENT STATUS */}
        {(() => {
          const termsAccepted = Boolean(session.botTermsAccepted);
          const copyOn = session.activeTradingEngines?.copyTrade ?? true;
          const radarOn = session.activeTradingEngines?.dexRadar ?? Boolean(session.radarSettings?.enabled);
          const compoundOn =
            session.activeTradingEngines?.compound ??
            Boolean(session.compoundStrategy?.enabledOnCopyTrade || session.compoundStrategy?.enabledOnDexRadar);
          return (
            <div
              data-testid="home-active-engines-panel"
              className="rounded-2xl p-3 border border-blue-500/25 surface-soft space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-7 h-7 rounded-xl bg-blue-600/15 text-blue-600 dark:text-sky-300 grid place-items-center shrink-0">
                    <Cpu className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-black text-main flex items-center gap-1.5 flex-wrap">
                      <span>{t(lang, 'موتورهای فعال ربات (مشخص کنید ربات با کدام موتور کار کند)', 'Active Bot Engines (Select Engine for Bot)')}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[9.5px] font-black inline-flex items-center gap-1 ${
                          termsAccepted
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {termsAccepted ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                        {termsAccepted
                          ? t(lang, 'قوانین تایید شده ✓', 'Rules Accepted ✓')
                          : t(lang, 'قوانین در انتظار تایید', 'Rules Pending Consent')}
                      </span>
                    </div>
                  </div>
                </div>

                {onOpenBotConsent && (
                  <button
                    type="button"
                    data-testid="home-open-consent-btn"
                    onClick={onOpenBotConsent}
                    className="px-2.5 py-1.5 rounded-xl bg-blue-600/15 hover:bg-blue-600/25 border border-blue-500/35 text-blue-700 dark:text-sky-300 text-[10.5px] font-black inline-flex items-center gap-1.5 transition cursor-pointer shrink-0"
                  >
                    <Scale className="w-3.5 h-3.5" />
                    {termsAccepted
                      ? t(lang, 'مرور قوانین و تنظیم موتور', 'Rules & Engine Setup')
                      : t(lang, 'مطالعه قوانین و روشن کردن ربات', 'Read Rules & Start Bot')}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {/* 1. Copy-Trade Engine */}
                <div
                  className={`rounded-xl p-2.5 border flex items-center justify-between gap-2 transition ${
                    copyOn
                      ? 'border-blue-500/45 bg-blue-500/10'
                      : 'border-[var(--glass-border)] surface-soft opacity-80'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onNavigate('traders')}
                    className="flex items-center gap-2 min-w-0 text-start cursor-pointer"
                  >
                    <span className="w-7 h-7 rounded-lg bg-blue-600 text-white grid place-items-center shrink-0">
                      <Bot className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[11px] font-black text-main truncate">
                        {t(lang, 'موتور کپی‌ترید', 'Copy-Trade Engine')}
                      </div>
                      <div className="text-[9.5px] text-dim truncate">
                        {copyOn
                          ? t(lang, `فعال · ${activeRulesCount} تریدر`, `Active · ${activeRulesCount} rules`)
                          : t(lang, 'خاموش', 'Off')}
                      </div>
                    </div>
                  </button>
                  {onToggleTradingEngine && (
                    <IosSwitch
                      checked={copyOn}
                      accent="emerald"
                      size="sm"
                      ariaLabel={t(lang, 'موتور کپی‌ترید', 'Toggle Copy-Trade Engine')}
                      onChange={(next) => void onToggleTradingEngine('copyTrade', next)}
                    />
                  )}
                </div>

                {/* 2. DEX Radar Engine */}
                <div
                  className={`rounded-xl p-2.5 border flex items-center justify-between gap-2 transition ${
                    radarOn
                      ? 'border-violet-500/45 bg-violet-500/10'
                      : 'border-[var(--glass-border)] surface-soft opacity-80'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onNavigate('radar')}
                    className="flex items-center gap-2 min-w-0 text-start cursor-pointer"
                  >
                    <span className="w-7 h-7 rounded-lg bg-violet-600 text-white grid place-items-center shrink-0">
                      <Radar className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[11px] font-black text-main truncate">
                        {t(lang, 'موتور رادار دکس', 'DEX Radar Engine')}
                      </div>
                      <div className="text-[9.5px] text-dim truncate">
                        {radarOn
                          ? t(lang, `فعال · امنیت +${session.radarSettings?.minSafetyScore ?? 70}`, `Active · Safety +${session.radarSettings?.minSafetyScore ?? 70}`)
                          : t(lang, 'خاموش', 'Off')}
                      </div>
                    </div>
                  </button>
                  {onToggleTradingEngine && (
                    <IosSwitch
                      checked={radarOn}
                      accent="emerald"
                      size="sm"
                      ariaLabel={t(lang, 'موتور رادار دکس', 'Toggle DEX Radar Engine')}
                      onChange={(next) => void onToggleTradingEngine('dexRadar', next)}
                    />
                  )}
                </div>

                {/* 3. Compound 70/20/10 Engine */}
                <div
                  className={`rounded-xl p-2.5 border flex items-center justify-between gap-2 transition ${
                    compoundOn
                      ? 'border-emerald-500/45 bg-emerald-500/10'
                      : 'border-[var(--glass-border)] surface-soft opacity-80'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onNavigate('vault')}
                    className="flex items-center gap-2 min-w-0 text-start cursor-pointer"
                  >
                    <span className="w-7 h-7 rounded-lg bg-emerald-600 text-white grid place-items-center shrink-0">
                      <TrendingUp className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[11px] font-black text-main truncate">
                        {t(lang, 'موتور سود مرکب', 'Compound Engine')}
                      </div>
                      <div className="text-[9.5px] text-dim truncate">
                        {compoundOn
                          ? t(lang, 'فعال · ۷۰/۲۰/۱۰', 'Active · 70/20/10')
                          : t(lang, 'خاموش', 'Off')}
                      </div>
                    </div>
                  </button>
                  {onToggleTradingEngine && (
                    <IosSwitch
                      checked={compoundOn}
                      accent="emerald"
                      size="sm"
                      ariaLabel={t(lang, 'موتور سود مرکب', 'Toggle Compound Engine')}
                      onChange={(next) => void onToggleTradingEngine('compound', next)}
                    />
                  )}
                </div>

                {/* 4. Active AI Engine */}
                <button
                  type="button"
                  onClick={() => (onOpenAiSettings ? onOpenAiSettings() : onNavigate('vault'))}
                  className="rounded-xl p-2.5 border border-indigo-500/35 bg-indigo-500/10 flex items-center justify-between gap-2 text-start hover:brightness-105 transition cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-600 to-fuchsia-600 text-white grid place-items-center shrink-0">
                      <Sparkles className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[11px] font-black text-main truncate">
                        {t(lang, 'موتور AI ناظر', 'Active AI Engine')}
                      </div>
                      <div className="text-[9.5px] text-indigo-700 dark:text-indigo-300 font-bold truncate">
                        {aiEngineLabel ||
                          (aiEngineIsReal
                            ? t(lang, 'شورای چند-AI متصل', 'Live Multi-AI Council')
                            : t(lang, 'موتور دوگانه کوانت داخلی', 'Built-in Quant AI'))}
                      </div>
                    </div>
                  </div>
                  <span className="px-1.5 py-0.5 rounded-md bg-indigo-500/20 text-[9px] font-black text-indigo-700 dark:text-indigo-200 shrink-0">
                    {aiEngineIsReal ? 'LIVE' : 'QUANT'}
                  </span>
                </button>
              </div>
            </div>
          );
        })()}

        {/* BOTTOM ROW: UNIFIED 24/7 AI GUARDIAN + SLEEP SAFE + AI SCAN */}
        <div className="rounded-2xl p-3 border border-emerald-500/25 surface-soft flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 border ${
                session.aiAutoGuardianEnabled === false
                  ? 'bg-slate-500/15 border-slate-400/30 text-dim'
                  : session.sleepSafeMode
                    ? 'bg-indigo-500/18 border-indigo-400/40 text-indigo-500 dark:text-indigo-300'
                    : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-600 dark:text-emerald-300'
              }`}
            >
              {session.sleepSafeMode ? <Moon className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-black text-main">
                  {session.aiAutoGuardianEnabled === false
                    ? t(lang, 'نگهبان هوشمند ۲۴/۷ خاموش است', '24/7 AI Guardian Paused')
                    : session.sleepSafeMode
                      ? t(lang, 'نگهبان ۲۴/۷ + خواب آسوده فعال است', '24/7 Guardian & Sleep Safe Active')
                      : t(lang, 'نگهبان هوشمند ۲۴/۷ آماده پایش', '24/7 AI Guardian Active')}
                </span>
                {(session.profitSkimPct || 0) > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[9.5px] font-black bg-amber-500/15 text-amber-700 dark:text-amber-300">
                    {t(lang, `قفل سود ${session.profitSkimPct}% ← ولت اصلی`, `Auto-Skim ${session.profitSkimPct}%`)}
                  </span>
                )}
                {suspiciousCount > 0 && (
                  <button
                    type="button"
                    onClick={() => onNavigate('traders')}
                    className="px-2 py-0.5 rounded-full text-[9.5px] font-black bg-rose-500/15 text-rose-600 dark:text-rose-300 hover:bg-rose-500/25 transition inline-flex items-center gap-1"
                  >
                    <ShieldAlert className="w-3 h-3" />
                    {t(lang, `${suspiciousCount} تریدر مشکوک متوقف‌شده`, `${suspiciousCount} Quarantined`)}
                  </button>
                )}
              </div>
              <p className="text-[10.5px] text-sub truncate mt-0.5">
                {t(
                  lang,
                  'قرنطینه خودکار تریدرهای مشکوک، قفل سود روی سر‌به‌سر و ارسال گزارش شیفت امنیتی',
                  'Auto-quarantines suspicious traders, locks breakeven profits & logs security audits'
                )}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full lg:w-auto shrink-0">
            {onToggleAutoGuardian && (
              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl surface-card border hairline">
                <span className="text-[11px] font-black text-main inline-flex items-center gap-1 whitespace-nowrap">
                  <ShieldCheck className={`w-3.5 h-3.5 shrink-0 ${session.aiAutoGuardianEnabled !== false ? 'text-emerald-500' : 'text-dim'}`} />
                  {t(lang, 'نگهبان', 'Guardian')}
                </span>
                <IosSwitch
                  checked={session.aiAutoGuardianEnabled !== false}
                  busy={guardianSwitchBusy}
                  accent="emerald"
                  size="sm"
                  ariaLabel={t(lang, 'روشن/خاموش کردن نگهبان هوشمند', 'Toggle AI Guardian')}
                  onChange={async (next) => {
                    setGuardianSwitchBusy(true);
                    try {
                      await onToggleAutoGuardian(next);
                    } finally {
                      setGuardianSwitchBusy(false);
                    }
                  }}
                />
              </div>
            )}
            {onToggleSleepSafe && (
              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl surface-card border hairline">
                <span className="text-[11px] font-black text-main inline-flex items-center gap-1 whitespace-nowrap">
                  <Moon className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                  {t(lang, 'خواب آسوده', 'Sleep Safe')}
                </span>
                <IosSwitch
                  checked={Boolean(session.sleepSafeMode)}
                  busy={sleepBusy}
                  accent="indigo"
                  size="sm"
                  ariaLabel={t(lang, 'حالت خواب آسوده', 'Sleep Safe Mode')}
                  onChange={async (next) => {
                    setSleepBusy(true);
                    try {
                      await onToggleSleepSafe(next);
                    } finally {
                      setSleepBusy(false);
                    }
                  }}
                />
              </div>
            )}
            {onRunGuardian && (
              <button
                type="button"
                data-testid="home-guardian-scan-btn"
                disabled={guardianBusy}
                onClick={async () => {
                  setGuardianBusy(true);
                  try {
                    await onRunGuardian();
                  } finally {
                    setGuardianBusy(false);
                  }
                }}
                className="col-span-2 sm:col-span-1 px-3 py-2 rounded-xl text-[11px] font-black bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                {guardianBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                {t(lang, 'اسکن نگهبان AI', 'Run Guardian Scan')}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 3. NEAT 3-TAB SEGMENTED WORKSPACE */}
      <section className="panel rounded-2xl p-1.5 grid grid-cols-3 gap-1.5">
        {(
          [
            { id: 'positions' as const, label: t(lang, 'پوزیشن‌ها', 'Positions'), count: openPositions.length, icon: Layers },
            { id: 'bots' as const, label: t(lang, 'ربات‌ها', 'Copy Bots'), count: rules.length, icon: Bot },
            { id: 'analytics' as const, label: t(lang, 'آمار و تحلیل', 'Analytics'), count: null, icon: BarChart3 },
          ] as const
        ).map((tabItem) => {
          const Icon = tabItem.icon;
          const active = workspaceTab === tabItem.id;
          return (
            <button
              key={tabItem.id}
              type="button"
              onClick={() => setWorkspaceTab(tabItem.id)}
              className={`py-2.5 px-2 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition ${
                active ? 'btn-gold shadow-sm' : 'text-sub hover:text-main'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{tabItem.label}</span>
              {tabItem.count !== null && (
                <span
                  className={`num text-[10px] px-1.5 py-0.5 rounded-full font-black ${
                    active ? 'bg-white/20 text-white' : 'surface-soft text-dim'
                  }`}
                >
                  {tabItem.count}
                </span>
              )}
            </button>
          );
        })}
      </section>

      {/* ==================== TAB 1: POSITIONS ==================== */}
      {workspaceTab === 'positions' && (
        <section className="space-y-3.5">
          {/* Clean Controls Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 panel rounded-xl p-1">
              <button
                type="button"
                onClick={() => setPosTab('open')}
                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition ${
                  posTab === 'open' ? 'btn-gold' : 'text-sub hover:text-main'
                }`}
              >
                {t(lang, `باز (${openPositions.length})`, `Open (${openPositions.length})`)}
              </button>
              <button
                type="button"
                onClick={() => setPosTab('closed')}
                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition ${
                  posTab === 'closed' ? 'btn-gold' : 'text-sub hover:text-main'
                }`}
              >
                {t(lang, `بسته (${closedPositions.length})`, `Closed (${closedPositions.length})`)}
              </button>
            </div>

            {posTab === 'open' && openPositions.length > 0 && onCloseAllPositions && (
              <div className="grid grid-cols-2 sm:flex sm:items-center gap-1.5 w-full sm:w-auto">
                <button
                  type="button"
                  disabled={closingAll || profitableOpenPositions.length === 0}
                  onClick={() => void handleCloseAll('profitable')}
                  className="px-2.5 py-2 rounded-xl text-[11px] sm:text-xs font-black bg-emerald-500/16 hover:bg-emerald-600 hover:text-white border border-emerald-500/45 text-emerald-700 dark:text-emerald-200 inline-flex items-center justify-center gap-1 shadow-sm transition cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                  {closingAllFilter === 'profitable'
                    ? '...'
                    : t(
                        lang,
                        `بستن سودده (${profitableOpenPositions.length})`,
                        `Profitable (${profitableOpenPositions.length})`
                      )}
                </button>
                <button
                  type="button"
                  disabled={closingAll || losingOpenPositions.length === 0}
                  onClick={() => void handleCloseAll('losing')}
                  className="px-2.5 py-2 rounded-xl text-[11px] sm:text-xs font-black bg-rose-500/16 hover:bg-rose-600 hover:text-white border border-rose-500/45 text-rose-700 dark:text-rose-200 inline-flex items-center justify-center gap-1 shadow-sm transition cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <XCircle className="w-3.5 h-3.5 shrink-0" />
                  {closingAllFilter === 'losing'
                    ? '...'
                    : t(
                        lang,
                        `بستن ضررده (${losingOpenPositions.length})`,
                        `Losing (${losingOpenPositions.length})`
                      )}
                </button>
                {profitableOpenPositions.length > 0 && losingOpenPositions.length > 0 && (
                  <button
                    type="button"
                    disabled={closingAll}
                    onClick={() => void handleCloseAll('all')}
                    className="col-span-2 sm:col-span-1 px-2.5 py-2 rounded-xl text-[11px] font-bold surface-soft hover:bg-rose-500/15 border border-[var(--line)] text-sub hover:text-rose-500 inline-flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap disabled:opacity-40"
                  >
                    {closingAllFilter === 'all' ? '...' : t(lang, 'بستن همه پوزیشن‌ها', 'Close All')}
                  </button>
                )}
              </div>
            )}

            {posTab === 'closed' && closedPositions.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', fa: `همه (${closedPositions.length})`, en: `All (${closedPositions.length})`, Icon: null },
                    { id: 'copy_bot', fa: 'کپی‌ترید', en: 'Copy Bot', Icon: Bot },
                    { id: 'quick_scalp', fa: 'رادار و اسکلپ', en: 'Radar / Scalp', Icon: Zap },
                  ] as const
                ).map((f) => {
                  const FilterIcon = f.Icon;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setHistorySourceFilter(f.id)}
                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border transition cursor-pointer inline-flex items-center gap-1 ${
                        historySourceFilter === f.id
                          ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                          : 'surface-soft border-[var(--line)] text-sub hover:text-main'
                      }`}
                    >
                      {FilterIcon && <FilterIcon className="w-3 h-3" />}
                      <span>{isFa ? f.fa : f.en}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Smart Banner when 24/7 Bot is ON while copy bots are still paused */}
          {session.autoLoopEnabled && pausedRulesCount > 0 && onBulkSetRulesStatus && (
            <div className="panel rounded-2xl p-3 sm:p-3.5 border border-emerald-500/40 bg-emerald-500/10 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <PlayCircle className="w-4 h-4 text-emerald-500 shrink-0" />
                <span className="text-xs font-bold text-main">
                  {t(
                    lang,
                    `ربات ۲۴/۷ روشن است اما ${pausedRulesCount} ربات کیف‌پول هنوز متوقف هستند — با یک کلیک همه را روشن کنید.`,
                    `24/7 Bot is ON while ${pausedRulesCount} copy bots are still paused — resume all in 1 click.`
                  )}
                </span>
              </div>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleBulkRules('active')}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black inline-flex items-center gap-1.5 shadow-sm transition cursor-pointer shrink-0 disabled:opacity-50"
              >
                {bulkBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PlayCircle className="w-3.5 h-3.5" />}
                {t(lang, `روشن کردن همه (${pausedRulesCount})`, `Enable All (${pausedRulesCount})`)}
              </button>
            </div>
          )}

          {/* 1-Tap Duplicate Consolidation Banner */}
          {posTab === 'open' && mergeableDuplicateCount > 0 && onConsolidatePositions && (
            <div className="panel rounded-2xl p-3 sm:p-3.5 border border-blue-500/30 bg-blue-500/10 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="w-4 h-4 text-[var(--gold)] shrink-0" />
                <span className="text-xs font-bold text-main">
                  {t(
                    lang,
                    `${mergeableDuplicateCount} پوزیشن تکراری هم‌توکن شناسایی شد — با یک لمس میانگین‌گیری و ادغام کنید.`,
                    `${mergeableDuplicateCount} duplicate same-token positions found — merge cleanly in 1 tap.`
                  )}
                </span>
              </div>
              <button
                type="button"
                disabled={consolidating}
                onClick={() => void handleConsolidate()}
                className="btn-gold px-3.5 py-1.5 rounded-xl text-xs font-black shrink-0 disabled:opacity-60"
              >
                {consolidating ? '...' : t(lang, 'ادغام هوشمند', 'Merge Now')}
              </button>
            </div>
          )}

          {/* OPEN POSITIONS */}
          {posTab === 'open' ? (
            openPositions.length === 0 ? (
              <div className="panel rounded-3xl p-8 text-center space-y-3">
                <img
                  src="/images/transparent/mascot-astronaut.webp"
                  alt="Ready"
                  className="w-16 h-16 mx-auto object-contain opacity-90"
                />
                <div className="text-sm font-black text-main">
                  {t(lang, 'هنوز پوزیشن بازی ندارید', 'No open positions yet')}
                </div>
                <p className="text-xs text-dim max-w-sm mx-auto">
                  {t(
                    lang,
                    'یک تریدر برتر کپی کنید یا از رادار دکس یک توکن امن اسکالپ کنید.',
                    'Auto-copy a verified trader or quick-scalp a safe token from Live DEX Radar.'
                  )}
                </p>
                <div className="flex justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onNavigate('traders')}
                    className="btn-gold px-4 py-2 rounded-xl text-xs"
                  >
                    {t(lang, 'کشف تریدرها', 'Browse Traders')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('radar')}
                    className="btn-ghost px-4 py-2 rounded-xl text-xs"
                  >
                    {t(lang, 'رادار دکس', 'DEX Radar')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {groupedOpenPositions.map((g) => {
                  const isProfit = g.netPnlUsd >= 0;
                  const isExpanded = Boolean(expandedGroups[g.key]);
                  const isBusy100 = closingGroupKey === `${g.key}:100`;
                  const isBusy50 = closingGroupKey === `${g.key}:50`;
                  const isAnyBusy = isBusy100 || isBusy50;
                  const p0 = g.primaryPos;
                  const isCompound = g.positions.some((p) => p.source === 'compound_hunter');
                  const isScalp = !isCompound && g.positions.some((p) => p.source === 'quick_scalp');
                  const unitSuffix = p0.tpslUnit === 'usd' ? '$' : '%';
                  return (
                    <article
                      key={g.key}
                      className={`rounded-3xl p-4 space-y-3 transition ${
                        isCompound
                          ? 'panel bg-gradient-to-br from-amber-500/14 via-amber-500/5 to-emerald-500/8 border-2 border-amber-500/50 shadow-[0_10px_30px_rgba(245,158,11,0.12)]'
                          : isScalp
                            ? 'panel border border-violet-500/35'
                            : 'panel'
                      }`}
                    >
                      {/* Header Row */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <CoinIcon symbol={g.tokenSymbol} imageUrl={g.tokenImage} size={40} />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-black text-sm text-main truncate">{g.tokenSymbol}</span>
                              <ChainLogo chain={g.chain} size={14} />
                              {isCompound ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500 text-slate-950 whitespace-nowrap shadow-sm inline-flex items-center gap-1">
                                  <TrendingUp className="w-2.5 h-2.5" />
                                  {t(lang, 'پلن سود مرکب', 'Compound Plan')}
                                </span>
                              ) : isScalp ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-violet-500/18 text-violet-700 dark:text-violet-300 whitespace-nowrap inline-flex items-center gap-1">
                                  <Zap className="w-2.5 h-2.5" />
                                  {t(lang, 'اسکلپ سریع', 'Quick Scalp')}
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-500/14 text-blue-700 dark:text-blue-300 whitespace-nowrap inline-flex items-center gap-1">
                                  <Bot className="w-2.5 h-2.5" />
                                  {t(lang, 'کپی‌ترید', 'Copy Bot')}
                                </span>
                              )}
                              <span className="num text-[10px] font-black px-1.5 py-0.5 rounded bg-emerald-500/15 text-jade">
                                {g.safetyScore}/100
                              </span>
                              {g.confluenceCount > 1 && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-500/15 text-[var(--gold)] whitespace-nowrap">
                                  {t(lang, `تأیید ${g.confluenceCount} نهنگ`, `${g.confluenceCount}x Whales`)}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-dim truncate mt-0.5">
                              {g.traderNames.slice(0, 2).join(' · ')}
                              {g.traderNames.length > 2 ? ` +${g.traderNames.length - 2}` : ''}
                            </div>
                            <div className="text-[10px] text-sub mt-0.5 inline-flex items-center gap-1 num">
                              <Clock className="w-3 h-3 text-dim shrink-0" />
                              <span>{t(lang, 'ورود:', 'Opened:')} {fmtFullDateTime(p0.openedAt, !isFa)}</span>
                              {fmtHoldDuration(p0.openedAt, undefined, !isFa) && (
                                <span className="text-dim">({fmtHoldDuration(p0.openedAt, undefined, !isFa)})</span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="text-end shrink-0">
                          <div dir="ltr" className={`num text-sm font-black ${isProfit ? 'text-jade' : 'text-loss'}`}>
                            {fmtSignedUsd(g.netPnlUsd)}
                          </div>
                          <div dir="ltr" className={`num text-[11px] font-extrabold ${isProfit ? 'text-jade' : 'text-loss'}`}>
                            {fmtSignedPct(g.roiPct)}
                          </div>
                          <TomanEq
                            usd={g.netPnlUsd}
                            signed
                            compact
                            hidden={hideBalances}
                            lang={lang}
                            className={`text-[10px] font-bold mt-0.5 ${isProfit ? 'text-jade/90' : 'text-loss/90'}`}
                          />
                        </div>
                      </div>

                      {/* 3-Col Live Metrics */}
                      <div className="grid grid-cols-3 gap-2 surface-soft rounded-2xl p-2.5 text-center">
                        <div>
                          <div className="text-[10px] text-dim">{t(lang, 'حجم فعال', 'Active Size')}</div>
                          <div className="num text-xs font-black text-main mt-0.5">
                            {fmtUsd(g.totalRemainingUsd, 2)}
                          </div>
                          <TomanEq
                            usd={g.totalRemainingUsd}
                            compact
                            hidden={hideBalances}
                            lang={lang}
                            className="text-[9.5px] font-bold text-dim"
                          />
                        </div>
                        <div>
                          <div className="text-[10px] text-dim">{t(lang, 'میانگین ورود', 'Avg Entry')}</div>
                          <div className="num text-xs font-black text-main mt-0.5">
                            {fmtTokenPrice(g.avgEntryPriceUsd)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-dim">{t(lang, 'قیمت زنده', 'Live Price')}</div>
                          <div className="num text-xs font-black text-main mt-0.5">
                            {fmtTokenPrice(g.currentPriceUsd)}
                          </div>
                        </div>
                      </div>

                      {/* Clean SL / TP1 / TP2 / TP3 Ladder Pills */}
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-black num">
                        <span className="px-2 py-0.5 rounded-lg bg-rose-500/12 text-rose-acc">
                          SL -{p0.slValue}
                          {unitSuffix}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-lg ${
                            p0.tp1Hit ? 'bg-emerald-600 text-white' : 'surface-soft text-sub'
                          }`}
                        >
                          TP1 +{p0.tp1Target}
                          {unitSuffix}
                          {p0.tp1Hit ? ' ✓' : ''}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-lg ${
                            p0.tp2Hit ? 'bg-emerald-600 text-white' : 'surface-soft text-sub'
                          }`}
                        >
                          TP2 +{p0.tp2Target}
                          {unitSuffix}
                          {p0.tp2Hit ? ' ✓' : ''}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-lg ${
                            p0.tp3Hit ? 'bg-emerald-600 text-white' : 'surface-soft text-sub'
                          }`}
                        >
                          TP3 +{p0.tp3Target}
                          {unitSuffix}
                          {p0.tp3Hit ? ' ✓' : ''}
                        </span>
                        {p0.profitLockArmed && (
                          <span className="px-2 py-0.5 rounded-lg bg-emerald-600/20 text-emerald-700 dark:text-emerald-300">
                            {t(lang, `قفل سود +${p0.profitLockTriggerPct ?? 3}% ✓`, `Profit Lock +${p0.profitLockTriggerPct ?? 3}% ✓`)}
                          </span>
                        )}
                        {(p0.consensusConfidencePct ?? 0) > 65 && (
                          <span className="px-2 py-0.5 rounded-lg bg-violet-500/15 text-violet-700 dark:text-violet-300">
                            {t(lang, `اطمینان AI: ${p0.consensusConfidencePct}%`, `AI Conf: ${p0.consensusConfidencePct}%`)}
                          </span>
                        )}
                      </div>

                      {/* Action Footer — Strictly Aligned Mobile-First Rows (No Wrapping Drop!) */}
                      <div className="space-y-1.5 pt-2 border-t hairline">
                        <div className="grid grid-cols-3 gap-1.5">
                          {onAnalyzeWithAi && (
                            <button
                              type="button"
                              onClick={() =>
                                onAnalyzeWithAi({
                                  entityType: 'position',
                                  positionId: p0.id,
                                  titleHint: g.tokenSymbol,
                                })
                              }
                              className="py-2 px-2 rounded-xl text-[11px] font-black bg-emerald-500/15 hover:bg-emerald-600 hover:text-white border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 inline-flex items-center justify-center gap-1 transition cursor-pointer shadow-xs whitespace-nowrap"
                            >
                              <Sparkles className="w-3.5 h-3.5 shrink-0" />
                              {t(lang, 'تحلیل AI', 'AI')}
                            </button>
                          )}
                          {onEditPositionTpSl && (
                            <button
                              type="button"
                              onClick={() => onEditPositionTpSl(p0)}
                              className="py-2 px-2 rounded-xl text-[11px] font-extrabold surface-soft hover:bg-blue-600/12 border border-[var(--line-strong)] text-main inline-flex items-center justify-center gap-1 transition cursor-pointer shadow-xs whitespace-nowrap"
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                              {t(lang, 'SL/TP', 'SL/TP')}
                            </button>
                          )}
                          {onOpenPositionChart && (
                            <button
                              type="button"
                              onClick={() => onOpenPositionChart(p0)}
                              className="py-2 px-2 rounded-xl text-[11px] font-extrabold bg-indigo-500/14 hover:bg-indigo-600 hover:text-white border border-indigo-500/40 text-indigo-700 dark:text-indigo-300 inline-flex items-center justify-center gap-1 transition cursor-pointer shadow-xs whitespace-nowrap"
                            >
                              <LineChart className="w-3.5 h-3.5 shrink-0" />
                              {t(lang, 'چارت', 'Chart')}
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            disabled={isAnyBusy}
                            onClick={() => void handleCloseGroup(g, 50)}
                            className="py-2 px-2.5 rounded-xl text-[11px] font-black bg-amber-500/16 hover:bg-amber-500 hover:text-slate-950 border border-amber-500/45 text-amber-800 dark:text-amber-300 inline-flex items-center justify-center gap-1 transition cursor-pointer shadow-xs disabled:opacity-50 whitespace-nowrap"
                          >
                            {isBusy50 ? '...' : t(lang, 'فروش ۵۰٪', 'Sell 50%')}
                          </button>
                          <button
                            type="button"
                            disabled={isAnyBusy}
                            onClick={() => void handleCloseGroup(g, 100)}
                            className="py-2 px-3 rounded-xl text-[11px] font-black bg-rose-600/18 hover:bg-rose-600 hover:text-white border border-rose-500/55 text-rose-700 dark:text-rose-200 inline-flex items-center justify-center gap-1 transition cursor-pointer shadow-sm disabled:opacity-50 whitespace-nowrap"
                          >
                            <XCircle className="w-3.5 h-3.5 shrink-0" />
                            {isBusy100 ? '...' : t(lang, 'فروش و بستن', 'Close 100%')}
                          </button>
                        </div>
                      </div>

                      {/* Expandable Sub-Orders if multiple */}
                      {g.positions.length > 1 && (
                        <div>
                          <button
                            type="button"
                            onClick={() => setExpandedGroups((prev) => ({ ...prev, [g.key]: !prev[g.key] }))}
                            className="w-full py-1.5 text-[11px] font-bold text-dim hover:text-main inline-flex items-center justify-center gap-1"
                          >
                            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                            {isExpanded
                              ? t(lang, 'بستن جزئیات زیرپوزیشن‌ها', 'Hide sub-entries')
                              : t(lang, `مشاهده ${g.positions.length} ورود جداگانه`, `Show ${g.positions.length} sub-entries`)}
                          </button>
                          {isExpanded && (
                            <div className="mt-2 space-y-1.5 pt-2 border-t hairline">
                              {g.positions.map((sub) => (
                                <div
                                  key={sub.id}
                                  className="surface-soft rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
                                >
                                  <div className="min-w-0">
                                    <div className="font-bold text-main truncate">{sub.traderName}</div>
                                    <div className="num text-[10px] text-dim">
                                      {fmtUsd(sub.remainingAmountUsd, 2)} · {fmtTokenPrice(sub.entryPriceUsd)}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <span
                                      className={`num font-black ${
                                        sub.unrealizedPnlUsd >= 0 ? 'text-jade' : 'text-loss'
                                      }`}
                                    >
                                      {fmtSignedUsd(sub.unrealizedPnlUsd)}
                                    </span>
                                    <button
                                      type="button"
                                      disabled={sellingId === sub.id}
                                      onClick={async () => {
                                        setSellingId(sub.id);
                                        try {
                                          await onManualSell(sub.id, 100);
                                        } finally {
                                          setSellingId(null);
                                        }
                                      }}
                                      className="px-2.5 py-1 rounded-lg bg-rose-500/18 hover:bg-rose-600 hover:text-white border border-rose-500/45 text-rose-700 dark:text-rose-200 font-extrabold text-[10px] transition cursor-pointer"
                                    >
                                      {sellingId === sub.id ? '...' : t(lang, 'بستن', 'Close')}
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )
          ) : (
            /* CLOSED POSITIONS — Distinct Color for Compound Trades + Full Entry/Exit Date & Time! */
            <div className="space-y-2.5">
              {filteredClosedPositions.length === 0 ? (
                <div className="panel rounded-3xl p-8 text-center text-xs text-dim">
                  {t(lang, 'معامله بسته‌شده‌ای در این دسته ثبت نشده است.', 'No closed trades recorded in this category yet.')}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {filteredClosedPositions.slice(0, 40).map((p) => {
                    const isWin = p.realizedPnlUsd >= 0;
                    const isCompound = p.source === 'compound_hunter';
                    const isScalp = p.source === 'quick_scalp';
                    const roi = p.initialAmountUsd > 0 ? (p.realizedPnlUsd / p.initialAmountUsd) * 100 : 0;
                    const dur = fmtHoldDuration(p.openedAt, p.closedAt || p.updatedAt, !isFa);
                    return (
                      <article
                        key={p.id}
                        className={`rounded-2xl p-3.5 space-y-2 transition ${
                          isCompound
                            ? 'bg-gradient-to-br from-amber-500/15 via-amber-500/7 to-emerald-500/8 border-2 border-amber-500/50 shadow-[0_6px_22px_rgba(245,158,11,0.12)]'
                            : isScalp
                              ? 'panel border border-violet-500/35'
                              : 'panel'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <CoinIcon symbol={p.tokenSymbol} imageUrl={p.tokenImage} size={36} />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-black text-xs sm:text-sm text-main truncate">{p.tokenSymbol}</span>
                                <ChainLogo chain={p.chain} size={13} />
                                {isCompound ? (
                                  <span className="px-2 py-0.5 rounded-full text-[9.5px] font-black bg-amber-500 text-slate-950 shadow-xs inline-flex items-center gap-1">
                                    <TrendingUp className="w-2.5 h-2.5" />
                                    {t(lang, 'سود مرکب', 'Compound')}
                                  </span>
                                ) : isScalp ? (
                                  <span className="px-2 py-0.5 rounded-full text-[9.5px] font-black bg-violet-500/18 text-violet-700 dark:text-violet-300 inline-flex items-center gap-1">
                                    <Zap className="w-2.5 h-2.5" />
                                    {t(lang, 'اسکلپ', 'Scalp')}
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full text-[9.5px] font-black bg-blue-500/14 text-blue-700 dark:text-blue-300 inline-flex items-center gap-1">
                                    <Bot className="w-2.5 h-2.5" />
                                    {t(lang, 'کپی‌ترید', 'Copy')}
                                  </span>
                                )}
                              </div>
                              <div className="text-[10.5px] text-sub truncate mt-0.5">
                                {p.closeReason || 'CLOSED'} · {p.traderName || 'Scalp'}
                              </div>
                            </div>
                          </div>
                          <div className="text-end shrink-0">
                            <div dir="ltr" className={`num text-sm font-black ${isWin ? 'text-jade' : 'text-loss'}`}>
                              {fmtSignedUsd(p.realizedPnlUsd)}
                            </div>
                            <div dir="ltr" className={`num text-[10.5px] font-extrabold ${isWin ? 'text-jade' : 'text-loss'}`}>
                              {fmtSignedPct(roi)} · {fmtUsd(p.initialAmountUsd, 2)}
                            </div>
                            <TomanEq
                              usd={p.realizedPnlUsd}
                              signed
                              compact
                              hidden={hideBalances}
                              lang={lang}
                              className={`text-[10px] font-bold mt-0.5 ${isWin ? 'text-jade/90' : 'text-loss/90'}`}
                            />
                          </div>
                        </div>

                        {/* Complete Entry & Exit Date + Clock Timestamps */}
                        <div className="pt-2 border-t hairline flex flex-wrap items-center justify-between gap-1.5 text-[10px] text-dim num">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3 shrink-0" />
                            <span>{t(lang, 'ورود:', 'In:')} {fmtFullDateTime(p.openedAt, !isFa)}</span>
                          </span>
                          <span>
                            {t(lang, 'خروج:', 'Out:')} {fmtFullDateTime(p.closedAt || p.updatedAt, !isFa)}
                            {dur ? ` (${dur})` : ''}
                          </span>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* ==================== TAB 2: ACTIVE COPY BOTS ==================== */}
      {workspaceTab === 'bots' && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-black text-main inline-flex items-center gap-1.5">
              <Bot className="w-4 h-4 text-[var(--gold)]" />
              {t(lang, `ربات‌های کپی‌ترید فعال (${activeRulesCount}/${rules.length})`, `Copy Bots (${activeRulesCount}/${rules.length})`)}
            </h2>
            <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto">
              {onBulkSetRulesStatus && pausedRulesCount > 0 && (
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkRules('active')}
                  className="px-3 py-2 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {bulkBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PlayCircle className="w-3.5 h-3.5" />}
                  {t(lang, `روشن همه (${pausedRulesCount})`, `Enable (${pausedRulesCount})`)}
                </button>
              )}
              {onBulkSetRulesStatus && activeRulesCount > 0 && (
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkRules('paused')}
                  className="px-3 py-2 rounded-xl text-xs font-black bg-amber-500/16 hover:bg-amber-500/26 border border-amber-500/40 text-amber-800 dark:text-amber-300 inline-flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <PauseCircle className="w-3.5 h-3.5" />
                  {t(lang, 'توقف همه', 'Pause All')}
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('traders')}
                className="btn-gold px-3.5 py-2 rounded-xl text-xs inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                {t(lang, 'افزودن ربات', 'Add Bot')}
              </button>
            </div>
          </div>

          {rules.length === 0 ? (
            <div className="panel rounded-3xl p-8 text-center space-y-3">
              <Bot className="w-8 h-8 text-dim mx-auto" />
              <div className="text-sm font-black text-main">
                {t(lang, 'هنوز ربات کپی‌تریدی نساخته‌اید', 'No copy bots configured')}
              </div>
              <button
                type="button"
                onClick={() => onNavigate('traders')}
                className="btn-gold px-4 py-2 rounded-xl text-xs"
              >
                {t(lang, 'انتخاب تریدر برتر', 'Pick a Top Trader')}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {rules.map((rule) => {
                const isActive = rule.status === 'active';
                const u = rule.tpslUnit === 'usd' ? '$' : '%';
                return (
                  <article key={rule.id} className="panel rounded-3xl p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              isActive ? 'bg-emerald-500 live-dot' : 'bg-slate-400'
                            }`}
                          />
                          <span className="font-black text-sm text-main truncate">{rule.traderName}</span>
                          <ChainLogo chain={rule.chain} size={14} />
                        </div>
                        <div className="text-[11px] text-dim num mt-0.5">
                          {t(lang, 'بودجه:', 'Budget:')} {fmtUsd(rule.allocatedBudgetUsd, 0)} ·{' '}
                          {t(lang, 'هر معامله:', 'Per trade:')}{' '}
                          {rule.perTradeMode === 'fixed_usd' ? fmtUsd(rule.perTradeValue, 0) : `${rule.perTradeValue}%`}
                        </div>
                      </div>

                      <IosSwitch
                        checked={isActive}
                        accent="emerald"
                        size="sm"
                        ariaLabel={isActive ? t(lang, 'فعال', 'ON') : t(lang, 'متوقف', 'OFF')}
                        onChange={() => void onToggleRule(rule)}
                      />
                    </div>

                    <div className="flex flex-wrap gap-1.5 text-[10px] font-extrabold num">
                      <span className="px-2 py-0.5 rounded-lg bg-rose-500/12 text-rose-acc">
                        SL -{rule.slValue}
                        {u}
                      </span>
                      <span className="px-2 py-0.5 rounded-lg bg-emerald-500/12 text-jade">
                        TP1 +{rule.tp1Target}
                        {u} · TP2 +{rule.tp2Target}
                        {u} · TP3 +{rule.tp3Target}
                        {u}
                      </span>
                      {rule.trailingSlEnabled && (
                        <span className="px-2 py-0.5 rounded-lg surface-soft text-sub">Trailing SL</span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-1 border-t hairline">
                      <button
                        type="button"
                        onClick={() => onEditRule(rule)}
                        className="flex-1 btn-ghost py-2 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                      >
                        <Settings2 className="w-3.5 h-3.5" />
                        {t(lang, 'ویرایش استراتژی', 'Edit Strategy')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteRule(rule.id)}
                        aria-label="Delete rule"
                        className="h-9 w-9 rounded-xl bg-rose-500/12 text-rose-acc hover:bg-rose-500/20 grid place-items-center shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ==================== TAB 3: ANALYTICS ==================== */}
      {workspaceTab === 'analytics' && (
        <section className="space-y-4">
          {(onOpenProfitCardStudio || onOpenPublicVerify) && (
            <div className="panel rounded-[24px] p-4 border hairline flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-sm font-black text-main flex items-center gap-2">
                  <QrCode className="w-4 h-4 text-amber-500" />
                  {t(lang, 'کارت سود رسمی دلارینو + QR اختصاصی', 'Official Dollarino Profit Cards & Dedicated QR')}
                </div>
                <div className="text-[11px] text-sub">
                  {t(
                    lang,
                    'ساخت کارت ۶ مدله (کل حساب، تک معامله، کپی‌ترید، میم‌کوین، رادار) دوزبانه با صفحه استعلام عمومی',
                    'Generate bilingual PnL cards across 6 scopes & 7 timeframes with scannable public QR'
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onOpenPublicVerify && (
                  <button
                    type="button"
                    onClick={() => onOpenPublicVerify('')}
                    className="btn-ghost px-3.5 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5"
                  >
                    <ShieldCheck className="w-4 h-4 text-emerald-500" />
                    {t(lang, 'صفحه استعلام عمومی', 'Public Verify')}
                  </button>
                )}
                {onOpenProfitCardStudio && (
                  <button
                    type="button"
                    onClick={onOpenProfitCardStudio}
                    className="btn-gold px-4 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1.5"
                  >
                    <Sparkles className="w-4 h-4" />
                    {t(lang, 'ساخت کارت سود و QR', 'Open Card Studio')}
                  </button>
                )}
              </div>
            </div>
          )}
          <AnalyticsPanel lang={lang} openPositions={openPositions} closedPositions={closedPositions} traders={traders} />
        </section>
      )}

      {/* ==================== DEPOSIT / WITHDRAW MODAL ==================== */}
      {transferModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm grid place-items-center p-4"
          onClick={() => setTransferModal(null)}
        >
          <div
            className="panel-elevated rounded-[28px] w-full max-w-sm p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-black text-base text-main">
                {transferModal === 'deposit'
                  ? t(lang, 'شارژ خزانه کپی‌ترید', 'Deposit to Copy Vault')
                  : t(lang, 'برداشت به کیف‌پول اصلی', 'Withdraw to Main Wallet')}
              </h3>
              <button
                type="button"
                onClick={() => setTransferModal(null)}
                className="h-8 w-8 rounded-xl surface-soft grid place-items-center text-dim hover:text-main"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="surface-soft rounded-2xl p-3 flex items-center justify-between text-xs">
              <span className="text-dim">
                {transferModal === 'deposit'
                  ? t(lang, 'موجودی کیف‌پول اصلی:', 'Main Wallet Balance:')
                  : t(lang, 'نقد آزاد خزانه:', 'Vault Free Cash:')}
              </span>
              <span className="num font-black text-main">
                {fmtUsd(
                  transferModal === 'deposit' ? session.mainWalletBalanceUsd : session.vaultBalanceUsd,
                  2
                )}
              </span>
            </div>

            <div className="space-y-2">
              <input
                type="number"
                min="1"
                step="1"
                value={transferAmount}
                onChange={(e) => setTransferAmount(e.target.value)}
                dir="ltr"
                className="w-full dl-input rounded-2xl px-4 py-3 text-base font-black num text-center"
                placeholder="100"
              />
              <div className="grid grid-cols-4 gap-1.5">
                {[25, 50, 100, 250].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setTransferAmount(String(v))}
                    className="py-1.5 rounded-xl surface-soft hover:border-[var(--line-strong)] text-xs font-extrabold num text-main"
                  >
                    ${v}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              disabled={transferBusy}
              onClick={() => void handleTransferSubmit()}
              className="w-full btn-gold py-3 rounded-2xl text-sm font-black disabled:opacity-60"
            >
              {transferBusy
                ? '...'
                : transferModal === 'deposit'
                  ? t(lang, `انتقال $${transferAmount || 0} به خزانه`, `Deposit $${transferAmount || 0}`)
                  : t(lang, `برداشت $${transferAmount || 0} به ولت`, `Withdraw $${transferAmount || 0}`)}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
