import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  BarChart3,
  Bot,
  BookOpen,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Cpu,
  Database,
  Download,
  ExternalLink,
  FlaskConical,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  Moon,
  Network,
  Plus,
  Power,
  RefreshCw,
  Search,
  Server,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react';
import type {
  AiProviderId,
  BotEvent,
  CopyPosition,
  CopyRule,
  DuplicateTokenPolicy,
  WalletExecutionMode,
  UserAiModelConfig,
  WalletGuardrails,
  WalletSessionState,
} from '@dollarino/core';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import { api } from '../lib/api';
import { fmtFullDateTime, fmtSignedUsd, fmtUsd, shortAddr } from '../lib/format';
import { WalletLogo } from '../components/BrandLogos';
import { SmoothSlider } from '../components/SmoothSlider';
import { ProfitCardStudio } from '../components/ProfitCardStudio';
import { IosSwitch } from '../components/IosSwitch';
import { CustomSelect } from '../components/CustomSelect';

const SMART_VAULT_SNIPPET = `// packages/contracts/src/DollarinoCopyVault.sol (Non-Custodial Smart Vault)
contract DollarinoCopyVault {
    address public immutable owner;       // Only your Trust Wallet can withdraw
    address public sessionExecutor;       // Scoped 24/7 Cloud Bot key (swap-only)
    bool    public paused;

    mapping(bytes32 => TraderAllowance) public traderAllowances; // Isolated cap per trader
    mapping(address => bool)            public whitelistedRouters;

    modifier onlyOwner() { require(msg.sender == owner, "ONLY_OWNER"); _; }

    // 1-Click Emergency Kill Switch: revokes bot key & pauses vault immediately
    function emergencyKillSwitch() external onlyOwner {
        paused = true;
        sessionExecutor = address(0);
    }

    // Withdrawals are hardcoded to owner ONLY — bot can NEVER withdraw
    function withdrawToOwner(address token, uint256 amount) external onlyOwner {
        IERC20(token).transfer(owner, amount);
    }
}`;

type SettingsTab = 'risk' | 'profit_card' | 'reports' | 'ai_models' | 'vault';

export function VaultBotPage({
  lang,
  session,
  rules = [],
  positions = [],
  events,
  ticking,
  onUpdateMode,
  onBulkSetRulesStatus,
  onManualTick,
  onKillSwitch,
  onOpenConnect,
  onOpenVerifyCard,
  onExportBackup,
  onImportBackup,
  onNotify,
}: {
  lang: Lang;
  session: WalletSessionState;
  rules?: CopyRule[];
  positions?: CopyPosition[];
  events: BotEvent[];
  ticking: boolean;
  onUpdateMode: (
    patch: {
      executionMode?: WalletExecutionMode;
      autoLoopEnabled?: boolean;
      sessionKeyActive?: boolean;
    } & Partial<WalletGuardrails>
  ) => Promise<void>;
  onBulkSetRulesStatus?: (status: 'active' | 'paused') => Promise<void>;
  onManualTick: () => void;
  onKillSwitch: () => void;
  onOpenConnect: () => void;
  onOpenVerifyCard?: (code?: string) => void;
  onExportBackup?: () => void;
  onImportBackup?: (rawJson: string) => Promise<void>;
  onNotify?: (msg: string, level?: 'success' | 'warn' | 'danger' | 'info') => void;
}) {
  const isFa = lang === 'fa';
  const [activeTab, setActiveTab] = useState<SettingsTab>(() => {
    try {
      const saved = localStorage.getItem('dollarino_settings_subtab_v1') as SettingsTab | null;
      if (saved && ['risk', 'profit_card', 'reports', 'ai_models', 'vault'].includes(saved)) return saved;
    } catch {
      // ignore
    }
    return 'risk';
  });

  useEffect(() => {
    try {
      localStorage.setItem('dollarino_settings_subtab_v1', activeTab);
    } catch {
      // ignore
    }
  }, [activeTab]);

  const [showCode, setShowCode] = useState(false);
  const [showAllRiskSliders, setShowAllRiskSliders] = useState(false);
  const [copiedSol, setCopiedSol] = useState(false);
  const [catFilter, setCatFilter] = useState<'all' | 'trades' | 'shield' | 'vault'>('all');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Full Guardrails & Overlap Policy state
  const [guards, setGuards] = useState<WalletGuardrails>({
    dailyLossLimitUsd: session.dailyLossLimitUsd ?? 50,
    antiMevProtection: session.antiMevProtection ?? true,
    defaultSlippagePct: session.defaultSlippagePct ?? 1.5,
    duplicateTokenPolicy: session.duplicateTokenPolicy ?? 'merge_capped',
    maxPerTokenExposurePct: session.maxPerTokenExposurePct ?? 25,
    maxPerTokenExposureUsd: session.maxPerTokenExposureUsd ?? 60,
    maxTotalOpenPositions: session.maxTotalOpenPositions ?? 12,
    minFreeVaultReservePct: session.minFreeVaultReservePct ?? 10,
    postSlCooldownMinutes: session.postSlCooldownMinutes ?? 20,
    maxEntryChasePct1h: session.maxEntryChasePct1h ?? 45,
    autoJournalOnClose: session.autoJournalOnClose ?? true,
    sleepSafeMode: session.sleepSafeMode ?? false,
    profitSkimPct: session.profitSkimPct ?? 0,
    aiAutoGuardianEnabled: session.aiAutoGuardianEnabled ?? true,
    useExclusiveExternalAi: session.useExclusiveExternalAi ?? false,
    exclusiveExternalAiModelId: session.exclusiveExternalAiModelId ?? '',
  });

  const [savingGuards, setSavingGuards] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [autoRiskTier, setAutoRiskTier] = useState<'safe' | 'balanced' | 'growth'>('balanced');
  const [autoApplying, setAutoApplying] = useState(false);
  const [liveReadiness, setLiveReadiness] = useState<{
    isRealWallet: boolean;
    walletFamily: string;
    executionMode: 'paper' | 'live_vault';
    autoLoopEnabled: boolean;
    sessionKeyActive: boolean;
    killSwitchEngaged: boolean;
    approvedAssetsCount: number;
    totalLiveVaultFreeUsd: number;
    routers: {
      solanaJupiter: { ok: boolean; latencyMs: number; label: string };
      evmAggregator: { ok: boolean; latencyMs: number; label: string };
    };
    autoTradeReady: boolean;
    blockersFa: string[];
    blockersEn: string[];
  } | null>(null);
  const [checkingReadiness, setCheckingReadiness] = useState(false);
  const [systemDiag, setSystemDiag] = useState<Awaited<ReturnType<typeof api.getSystemDiagnostics>> | null>(null);
  const [logSearch, setLogSearch] = useState('');
  const [logLevelFilter, setLogLevelFilter] = useState<'all' | 'danger' | 'warn' | 'success' | 'info'>('all');
  const [copiedDiag, setCopiedDiag] = useState(false);

  const runLiveReadinessCheck = useCallback(async () => {
    setCheckingReadiness(true);
    try {
      const [res, diag] = await Promise.all([
        api.getLiveReadiness().catch(() => null),
        api.getSystemDiagnostics().catch(() => null),
      ]);
      if (res?.readiness) setLiveReadiness(res.readiness);
      if (diag) setSystemDiag(diag);
    } catch {
      // ignore transient error
    } finally {
      setCheckingReadiness(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'vault') {
      void runLiveReadinessCheck();
    }
  }, [activeTab, session.walletAddress, session.executionMode, session.autoLoopEnabled, runLiveReadinessCheck]);

  // Dynamic institutional money-management calculator based on real account equity & mode
  const totalAccountVaultEquity = useMemo(
    () => Math.max(20, Number((session.vaultBalanceUsd + session.inPositionsUsd).toFixed(2))),
    [session.vaultBalanceUsd, session.inPositionsUsd]
  );

  const recommendedAutoGuards = useMemo(() => {
    const isLive = session.executionMode === 'live_vault';
    const eq = totalAccountVaultEquity;
    const lossPct =
      autoRiskTier === 'safe'
        ? isLive ? 0.025 : 0.03
        : autoRiskTier === 'balanced'
          ? isLive ? 0.04 : 0.05
          : isLive ? 0.06 : 0.075;
    const dailyLossLimitUsd = Math.max(8, Math.min(900, Math.round(eq * lossPct)));

    // Smaller accounts need slightly wider per-token %, larger accounts stay tighter
    const baseTokenPct =
      autoRiskTier === 'safe' ? 14 : autoRiskTier === 'balanced' ? 18 : 24;
    const sizeAdj = eq < 150 ? 4 : eq > 1000 ? -4 : 0;
    const maxPerTokenExposurePct = Math.max(10, Math.min(30, baseTokenPct + sizeAdj - (isLive ? 2 : 0)));
    const maxPerTokenExposureUsd = Math.max(10, Math.round(eq * (maxPerTokenExposurePct / 100)));

    const minSlotUsd = eq < 120 ? 12 : eq < 400 ? 22 : 40;
    const activeRulesLen = rules.filter((r) => r.status === 'active').length;
    const maxTotalOpenPositions = Math.max(
      4,
      Math.min(
        autoRiskTier === 'safe' ? 6 : autoRiskTier === 'balanced' ? 10 : 14,
        Math.max(activeRulesLen + 2, Math.floor((eq * 0.85) / minSlotUsd))
      )
    );

    const minFreeVaultReservePct = autoRiskTier === 'safe' ? 25 : autoRiskTier === 'balanced' ? 15 : 10;
    const postSlCooldownMinutes = autoRiskTier === 'safe' ? 45 : autoRiskTier === 'balanced' ? 25 : 15;
    const maxEntryChasePct1h = autoRiskTier === 'safe' ? 30 : autoRiskTier === 'balanced' ? 45 : 65;
    const defaultSlippagePct = isLive
      ? autoRiskTier === 'safe' ? 1.2 : autoRiskTier === 'balanced' ? 1.5 : 2.2
      : autoRiskTier === 'safe' ? 1.5 : autoRiskTier === 'balanced' ? 2.0 : 2.8;
    const profitSkimPct = autoRiskTier === 'safe' ? 30 : autoRiskTier === 'balanced' ? 20 : 10;
    const duplicateTokenPolicy: DuplicateTokenPolicy =
      autoRiskTier === 'safe' ? 'no_duplicate' : 'merge_capped';

    return {
      dailyLossLimitUsd,
      maxPerTokenExposurePct,
      maxPerTokenExposureUsd,
      maxTotalOpenPositions,
      minFreeVaultReservePct,
      postSlCooldownMinutes,
      maxEntryChasePct1h,
      defaultSlippagePct,
      duplicateTokenPolicy,
      antiMevProtection: true,
      autoJournalOnClose: true,
      sleepSafeMode: true,
      profitSkimPct,
      aiAutoGuardianEnabled: true,
    } satisfies Partial<WalletGuardrails>;
  }, [totalAccountVaultEquity, session.executionMode, autoRiskTier, rules]);

  const handleApplyAutoAccountConfig = async () => {
    setAutoApplying(true);
    try {
      const next: WalletGuardrails = { ...guards, ...recommendedAutoGuards };
      setGuards(next);
      dirtyRef.current = false;
      await persistGuardrails(next);
      const tierLabel =
        autoRiskTier === 'safe'
          ? t(lang, 'محافظه‌کار', 'Conservative')
          : autoRiskTier === 'balanced'
            ? t(lang, 'متعادل استاندارد', 'Balanced Institutional')
            : t(lang, 'رشدی', 'Growth');
      onNotify?.(
        t(
          lang,
          `تنظیمات ریسک، همپوشانی و خواب آسوده (${tierLabel}) برای سرمایه ${fmtUsd(totalAccountVaultEquity, 0)} به‌صورت خودکار اعمال و ذخیره شد.`,
          `Auto-configured ${tierLabel} risk, overlap & sleep-safe caps for ${fmtUsd(totalAccountVaultEquity, 0)} equity.`
        ),
        'success'
      );
    } finally {
      setAutoApplying(false);
    }
  };
  const dirtyRef = useRef(false);
  const lastWalletRef = useRef(session.walletAddress);
  const autoSaveTimerRef = useRef<number | null>(null);
  const pendingPatchRef = useRef<WalletGuardrails | null>(null);
  const onUpdateModeRef = useRef(onUpdateMode);
  onUpdateModeRef.current = onUpdateMode;

  useEffect(() => {
    const walletSwitched = lastWalletRef.current !== session.walletAddress;
    if (walletSwitched) {
      lastWalletRef.current = session.walletAddress;
      dirtyRef.current = false;
      pendingPatchRef.current = null;
    }
    if (dirtyRef.current) return;
    setGuards({
      dailyLossLimitUsd: session.dailyLossLimitUsd ?? 50,
      antiMevProtection: session.antiMevProtection ?? true,
      defaultSlippagePct: session.defaultSlippagePct ?? 1.5,
      duplicateTokenPolicy: session.duplicateTokenPolicy ?? 'merge_capped',
      maxPerTokenExposurePct: session.maxPerTokenExposurePct ?? 25,
      maxPerTokenExposureUsd: session.maxPerTokenExposureUsd ?? 60,
      maxTotalOpenPositions: session.maxTotalOpenPositions ?? 12,
      minFreeVaultReservePct: session.minFreeVaultReservePct ?? 10,
      postSlCooldownMinutes: session.postSlCooldownMinutes ?? 20,
      maxEntryChasePct1h: session.maxEntryChasePct1h ?? 45,
      autoJournalOnClose: session.autoJournalOnClose ?? true,
      sleepSafeMode: session.sleepSafeMode ?? false,
      profitSkimPct: session.profitSkimPct ?? 0,
      aiAutoGuardianEnabled: session.aiAutoGuardianEnabled ?? true,
      useExclusiveExternalAi: session.useExclusiveExternalAi ?? false,
      exclusiveExternalAiModelId: session.exclusiveExternalAiModelId ?? '',
    });
  }, [session]);

  useEffect(() => {
    return () => {
      if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
      if (pendingPatchRef.current) {
        const flush = pendingPatchRef.current;
        pendingPatchRef.current = null;
        void onUpdateModeRef.current(flush);
      }
    };
  }, []);

  const persistGuardrails = async (next: WalletGuardrails) => {
    pendingPatchRef.current = null;
    setSavingGuards(true);
    try {
      await onUpdateMode(next);
      dirtyRef.current = false;
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2000);
    } finally {
      setSavingGuards(false);
    }
  };

  const patchGuardrails = (delta: Partial<WalletGuardrails>, immediate = false) => {
    const next: WalletGuardrails = { ...guards, ...delta };
    setGuards(next);
    dirtyRef.current = true;
    pendingPatchRef.current = next;
    if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    if (immediate) {
      void persistGuardrails(next);
      return;
    }
    autoSaveTimerRef.current = window.setTimeout(() => {
      void persistGuardrails(next);
    }, 450);
  };

  // BYOAI & Official Arena AI Platform state
  const [aiModels, setAiModels] = useState<UserAiModelConfig[]>([]);
  const [canManageAi, setCanManageAi] = useState(false);
  const [aiProvider, setAiProvider] = useState<AiProviderId>('arena_ai');
  const [aiModelName, setAiModelName] = useState('coding-router-preview');
  const [aiLabel, setAiLabel] = useState('Arena AI اختصاصی من');
  const [aiBaseUrl, setAiBaseUrl] = useState('https://api.arena.ai/v1');
  const [aiKey, setAiKey] = useState('');
  const [setAsExclusiveOnSave, setSetAsExclusiveOnSave] = useState(true);
  const [savingAi, setSavingAi] = useState(false);
  const [discoveringModels, setDiscoveringModels] = useState(false);
  const [discoveredModels, setDiscoveredModels] = useState<Array<{ id: string; ownedBy?: string }>>([]);

  const loadAiModels = useCallback(async () => {
    try {
      const res = await api.getAiModels();
      setAiModels(res.models || []);
      setCanManageAi(Boolean(res.canManageAi));
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadAiModels();
  }, [loadAiModels]);

  const externalAiModels = useMemo(() => aiModels.filter((m) => !m.isBuiltin), [aiModels]);
  const activeExclusiveModel = useMemo(
    () =>
      externalAiModels.find((m) => m.id === guards.exclusiveExternalAiModelId) ||
      externalAiModels[0] ||
      null,
    [externalAiModels, guards.exclusiveExternalAiModelId]
  );

  const handleDiscoverModels = async () => {
    if (!aiKey.trim()) {
      onNotify?.(t(lang, 'ابتدا کلید API خود را وارد کنید تا لیست مدل‌ها دریافت شود.', 'Enter your API key first to fetch live models.'), 'warn');
      return;
    }
    setDiscoveringModels(true);
    try {
      const res = await api.discoverAiModels({
        provider: aiProvider,
        baseUrl: aiBaseUrl.trim() || undefined,
        apiKey: aiKey.trim(),
      });
      setDiscoveredModels(res.models || []);
      if (res.models?.length) {
        onNotify?.(
          t(lang, `${res.models.length} مدل زنده از ${aiProvider === 'arena_ai' ? 'Arena AI' : 'سرور'} دریافت شد.`, `Fetched ${res.models.length} live models.`),
          'success'
        );
      } else {
        onNotify?.(t(lang, 'مدلی از endpoint برنگشت — نام مدل را دستی وارد کنید.', 'No models returned — enter model ID manually.'), 'info');
      }
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'دریافت لیست مدل‌ها ناموفق بود', 'danger');
    } finally {
      setDiscoveringModels(false);
    }
  };

  const handleSaveAiModel = async () => {
    if (!aiModelName.trim() || !aiKey.trim()) {
      onNotify?.(t(lang, 'نام مدل و کلید API الزامی است.', 'Model name and API Key are required.'), 'warn');
      return;
    }
    setSavingAi(true);
    try {
      const res = await api.saveAiModel({
        provider: aiProvider,
        label: aiLabel.trim() || undefined,
        model: aiModelName.trim(),
        baseUrl: aiBaseUrl.trim() || undefined,
        apiKey: aiKey.trim(),
        setAsExclusive: setAsExclusiveOnSave,
      });
      setAiModels(res.models || []);
      if (setAsExclusiveOnSave && res.model?.id) {
        patchGuardrails(
          { useExclusiveExternalAi: true, exclusiveExternalAiModelId: res.model.id },
          true
        );
      }
      setAiKey('');
      onNotify?.(
        setAsExclusiveOnSave
          ? t(
              lang,
              `مدل «${res.model.label}» ذخیره شد و به‌صورت انحصاری در ۱۰۰٪ بخش‌های AI کل سیستم فعال گردید.`,
              `"${res.model.label}" saved & activated exclusively across 100% of platform AI.`
            )
          : t(lang, 'مدل هوش مصنوعی شخصی با موفقیت متصل و ذخیره شد.', 'Personal AI model connected & saved.'),
        'success'
      );
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Save failed', 'danger');
    } finally {
      setSavingAi(false);
    }
  };

  const handleDeleteAiModel = async (id: string) => {
    try {
      const res = await api.deleteAiModel(id);
      setAiModels(res.models || []);
      if (guards.exclusiveExternalAiModelId === id) {
        const nextExt = (res.models || []).find((m) => !m.isBuiltin);
        patchGuardrails(
          {
            exclusiveExternalAiModelId: nextExt?.id || '',
            useExclusiveExternalAi: Boolean(nextExt && guards.useExclusiveExternalAi),
          },
          true
        );
      }
      onNotify?.(t(lang, 'مدل حذف شد.', 'Model removed.'), 'info');
    } catch {
      // ignore
    }
  };

  // Performance Report Calculations
  const reportStats = useMemo(() => {
    const closed = positions.filter((p) => p.status === 'closed');
    const open = positions.filter((p) => p.status === 'open');
    const totalRealized = positions.reduce((s, p) => s + p.realizedPnlUsd, 0);
    const totalUnrealized = open.reduce((s, p) => s + p.unrealizedPnlUsd, 0);
    const totalFees = positions.reduce((s, p) => s + (p.estimatedFeesUsd || 0), 0);
    const wins = closed.filter((p) => p.realizedPnlUsd > 0).length;
    const winRate = closed.length > 0 ? Math.round((wins / closed.length) * 100) : 0;

    const byTrader = new Map<string, { name: string; trades: number; pnl: number; wins: number }>();
    for (const p of positions) {
      const name = p.traderName || (p.source === 'quick_scalp' ? 'Quick Scalp' : 'Copy Bot');
      const cur = byTrader.get(name) || { name, trades: 0, pnl: 0, wins: 0 };
      const net = p.realizedPnlUsd + (p.status === 'open' ? p.unrealizedPnlUsd : 0);
      cur.trades += 1;
      cur.pnl = Number((cur.pnl + net).toFixed(2));
      if (net > 0) cur.wins += 1;
      byTrader.set(name, cur);
    }

    const byChain = new Map<string, { chain: string; trades: number; pnl: number }>();
    for (const p of positions) {
      const cur = byChain.get(p.chain) || { chain: p.chain, trades: 0, pnl: 0 };
      cur.trades += 1;
      cur.pnl = Number((cur.pnl + p.realizedPnlUsd + (p.status === 'open' ? p.unrealizedPnlUsd : 0)).toFixed(2));
      byChain.set(p.chain, cur);
    }

    return {
      totalPositions: positions.length,
      openCount: open.length,
      closedCount: closed.length,
      totalRealized: Number(totalRealized.toFixed(2)),
      totalUnrealized: Number(totalUnrealized.toFixed(2)),
      totalFees: Number(totalFees.toFixed(2)),
      winRate,
      traderRows: Array.from(byTrader.values()).sort((a, b) => b.pnl - a.pnl),
      chainRows: Array.from(byChain.values()).sort((a, b) => b.pnl - a.pnl),
    };
  }, [positions]);

  const exportCsvReport = () => {
    const headers = ['ID', 'Status', 'Chain', 'Symbol', 'Trader', 'Confluence', 'Entry', 'Current', 'InitialUSD', 'RealizedPnL', 'UnrealizedPnL', 'EstFeeUSD', 'OpenedAt'];
    const rows = positions.map((p) =>
      [
        p.id,
        p.status,
        p.chain,
        p.tokenSymbol,
        p.traderName || p.source,
        p.confluenceCount || 1,
        p.entryPriceUsd,
        p.currentPriceUsd,
        p.initialAmountUsd,
        p.realizedPnlUsd,
        p.unrealizedPnlUsd,
        p.estimatedFeesUsd || 0,
        p.openedAt,
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(',')
    );
    const blob = new Blob([[headers.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dollarino-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify?.(t(lang, 'گزارش CSV معاملات دانلود شد.', 'Trades CSV Report downloaded.'), 'success');
  };

  const filteredEvents = useMemo(() => {
    if (catFilter === 'all') return events;
    if (catFilter === 'trades') return events.filter((e) => ['buy', 'tp', 'sl'].includes(e.category));
    if (catFilter === 'shield') return events.filter((e) => e.category === 'shield');
    return events.filter((e) => ['vault', 'engine', 'kill_switch', 'ai', 'journal'].includes(e.category));
  }, [events, catFilter]);

  const copyContract = () => {
    void navigator.clipboard?.writeText(SMART_VAULT_SNIPPET);
    setCopiedSol(true);
    window.setTimeout(() => setCopiedSol(false), 1800);
  };

  const OVERLAP_POLICIES: Array<{
    id: DuplicateTokenPolicy;
    titleFa: string;
    titleEn: string;
    badgeFa: string;
    badgeEn: string;
    descFa: string;
    descEn: string;
  }> = [
    {
      id: 'merge_capped',
      titleFa: 'ادغام هوشمند با سقف هر توکن',
      titleEn: 'Smart Confluence Merge (Capped)',
      badgeFa: 'پیشنهادی',
      badgeEn: 'Recommended',
      descFa: 'خرید چند تریدر روی یک توکن در یک پوزیشن واحد با میانگین قیمت ورود و نشان «تأیید N تریدر» ادغام می‌شود و از سقف هر توکن عبور نمی‌کند.',
      descEn: 'Merges multi-trader buys into 1 unified position with weighted average entry, whale-agreement badge & strict per-token cap.',
    },
    {
      id: 'no_duplicate',
      titleFa: 'فقط اولین ورود (بدون تکرار)',
      titleEn: 'First Entry Only (No Duplicate)',
      badgeFa: 'بسیار امن',
      badgeEn: 'Ultra Safe',
      descFa: 'اگر روی یک توکن پوزیشن باز دارید، خرید تریدرهای بعدی انجام نمی‌شود و فقط به‌عنوان نشان «تأیید نهنگ» روی پوزیشن فعلی ثبت می‌گردد.',
      descEn: 'Skips duplicate buys if token is already open — only logs additional traders as whale confluence badges.',
    },
    {
      id: 'separate',
      titleFa: 'پوزیشن جداگانه + نمای تجمیعی',
      titleEn: 'Separate Positions + Grouped View',
      badgeFa: 'منعطف',
      badgeEn: 'Flexible',
      descFa: 'هر تریدر پوزیشن جداگانه (درون سقف کل هر توکن) باز می‌کند و در صفحه خانه می‌توانید بین نمای یکپارچه و تفکیکی سوییچ کنید.',
      descEn: 'Keeps separate positions per trader (still within token cap) with a grouped/individual toggle on Home.',
    },
  ];

  return (
    <div className="space-y-5">
      {/* CLEAN, ORGANIZED SETTINGS COMMAND CENTER HEADER */}
      <section className="hero-connect-card rounded-[24px] sm:rounded-[28px] p-4 sm:p-6 space-y-4">
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 max-w-2xl">
            <img
              src="/images/transparent/rocket-profit-3d.webp"
              alt="Settings Hub"
              className="w-12 h-12 sm:w-14 sm:h-14 object-contain shrink-0 drop-shadow-2xl"
            />
            <div>
              <h1 className="text-base sm:text-xl font-black tracking-tight">
                {t(lang, 'مرکز تنظیمات یکپارچه دلارینو', 'Dollarino Control & Settings Hub')}
              </h1>
              <p className="text-xs text-blue-100/85 mt-0.5 leading-relaxed">
                {t(
                  lang,
                  'مدیریت منظم سپر ریسک، اتصال انحصاری هوش مصنوعی Arena AI، کارت سود قابل استعلام، بکاپ و سلامت سیستم.',
                  'Clean control center for Risk Guardrails, Exclusive Arena AI routing, Verifiable Profit Cards, Reports & System Health.'
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <span className="ios-glass-stat text-[11px] font-black px-3 py-1.5 rounded-full text-emerald-200">
              {savingGuards
                ? t(lang, 'در حال ذخیره...', 'Saving...')
                : savedNotice
                  ? t(lang, 'ذخیره شد ✓', 'Saved ✓')
                  : t(lang, 'ذخیره خودکار ✓', 'Auto-Save ✓')}
            </span>
            <div className="ios-glass-stat px-3 py-1.5 rounded-2xl inline-flex items-center gap-2.5">
              <span className="text-xs font-extrabold text-white inline-flex items-center gap-1.5">
                <Power className="w-3.5 h-3.5 text-emerald-300" />
                {session.autoLoopEnabled ? t(lang, 'ربات ۲۴/۷ روشن', '24/7 ON') : t(lang, 'ربات خاموش', '24/7 OFF')}
              </span>
              <IosSwitch
                checked={session.autoLoopEnabled}
                accent="emerald"
                size="sm"
                ariaLabel={t(lang, 'ربات ۲۴/۷', '24/7 Bot')}
                onChange={(next) => void onUpdateMode({ autoLoopEnabled: next })}
              />
            </div>
          </div>
        </div>

        {/* 4 AT-A-GLANCE SETTINGS STATUS TILES */}
        <div className="relative z-10 grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <button
            type="button"
            onClick={onOpenConnect}
            className="ios-glass-stat rounded-2xl p-3 text-start hover:bg-white/15 transition cursor-pointer"
          >
            <div className="text-[10px] font-bold text-blue-100/75">{t(lang, 'حالت حساب و کیف‌پول', 'Account & Wallet')}</div>
            <div className="text-xs sm:text-sm font-black text-white mt-0.5 truncate inline-flex items-center gap-1.5">
              {session.executionMode === 'live_vault' ? (
                <>
                  <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                  <span>{t(lang, 'حساب واقعی (Live)', 'Real Live Vault')}</span>
                </>
              ) : (
                <>
                  <FlaskConical className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span>{t(lang, 'حساب دمو (Paper)', 'Demo Paper Mode')}</span>
                </>
              )}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('ai_models')}
            className="ios-glass-stat rounded-2xl p-3 text-start hover:bg-white/15 transition cursor-pointer"
          >
            <div className="text-[10px] font-bold text-blue-100/75">{t(lang, 'موتور هوش مصنوعی فعال', 'Active AI Engine')}</div>
            <div className="text-xs sm:text-sm font-black mt-0.5 truncate">
              {guards.useExclusiveExternalAi && activeExclusiveModel ? (
                <span className="text-amber-300 inline-flex items-center gap-1">
                  <Zap className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{activeExclusiveModel.label}</span>
                </span>
              ) : (
                <span className="text-emerald-200 inline-flex items-center gap-1">
                  <Bot className="w-3.5 h-3.5 shrink-0" />
                  <span>{t(lang, 'داخلی کوانت دلارینو', 'Built-in Quant AI')}</span>
                </span>
              )}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('risk')}
            className="ios-glass-stat rounded-2xl p-3 text-start hover:bg-white/15 transition cursor-pointer"
          >
            <div className="text-[10px] font-bold text-blue-100/75">{t(lang, 'سپر همپوشانی و ضرر', 'Overlap & Risk Cap')}</div>
            <div className="text-xs sm:text-sm font-black text-white mt-0.5 truncate num">
              {guards.maxPerTokenExposurePct}% · {guards.postSlCooldownMinutes}m SL
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('profit_card')}
            className="ios-glass-stat rounded-2xl p-3 text-start hover:bg-white/15 transition cursor-pointer"
          >
            <div className="text-[10px] font-bold text-blue-100/75">{t(lang, 'کارت سود قابل استعلام', 'Verifiable Profit Card')}</div>
            <div className="text-xs sm:text-sm font-black text-white mt-0.5 truncate inline-flex items-center gap-1.5">
              <Award className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span>{t(lang, 'صدور و استعلام اصالت', 'Issue & Verify')}</span>
            </div>
          </button>
        </div>
      </section>

      {/* CLEAN 5-SECTION SETTINGS TAB BAR */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {[
          {
            id: 'risk' as const,
            label: t(lang, 'ریسک و همپوشانی', 'Risk & Overlap'),
            sub: t(lang, 'خواب آسوده و سقف‌ها', 'Caps & Sleep Safe'),
            icon: SlidersHorizontal,
          },
          {
            id: 'ai_models' as const,
            label: t(lang, 'هوش مصنوعی AI', 'AI & Arena'),
            sub: guards.useExclusiveExternalAi
              ? t(lang, 'حالت انحصاری روشن', 'Exclusive ON')
              : t(lang, 'کلید API اختصاصی', 'Custom API Key'),
            icon: Cpu,
          },
          {
            id: 'profit_card' as const,
            label: t(lang, 'کارت سود اصیل', 'Profit Card'),
            sub: t(lang, 'مهر واقعی/دمو + QR', 'Real/Demo + Verify'),
            icon: Award,
          },
          {
            id: 'reports' as const,
            label: t(lang, 'گزارش و بکاپ', 'Reports & Backup'),
            sub: t(lang, 'خروجی CSV و JSON', 'CSV & Full JSON'),
            icon: BarChart3,
          },
          {
            id: 'vault' as const,
            label: t(lang, 'سلامت سیستم و لاگ', 'System Health & Logs'),
            sub: t(lang, 'سرور، دیتابیس، روتر و خطاها', 'Server, DB, Routers & Logs'),
            icon: Server,
          },
        ].map((tabItem) => {
          const Icon = tabItem.icon;
          const active = activeTab === tabItem.id;
          return (
            <button
              key={tabItem.id}
              type="button"
              onClick={() => setActiveTab(tabItem.id)}
              className={`p-3 rounded-2xl text-start transition cursor-pointer border ${
                tabItem.id === 'vault' ? 'col-span-2 sm:col-span-1' : ''
              } ${
                active
                  ? 'btn-gold border-transparent shadow-md'
                  : 'panel border-[var(--line)] hover:border-[var(--line-strong)] text-main'
              }`}
            >
              <div className="flex items-center gap-2">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="text-xs font-black truncate">{tabItem.label}</span>
              </div>
              <div className={`text-[10px] mt-1 truncate ${active ? 'opacity-85 font-bold' : 'text-dim'}`}>
                {tabItem.sub}
              </div>
            </button>
          );
        })}
      </div>

      {/* ==================== TAB 1: OVERLAP POLICY & TRADING RISK ENGINE ==================== */}
      {activeTab === 'risk' && (
        <div className="space-y-4">
          {/* ONE-CLICK SMART AUTO-CONFIGURE BY ACCOUNT EQUITY & CAPITAL MANAGEMENT */}
          <section className="panel-elevated rounded-[26px] p-4 sm:p-5 border border-emerald-500/35 bg-gradient-to-l from-emerald-500/10 via-blue-500/8 to-transparent space-y-3.5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-emerald-500/18 border border-emerald-500/35 text-emerald-500 dark:text-emerald-300 grid place-items-center shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-black text-sm sm:text-base text-main">
                      {t(lang, 'تنظیم هوشمند خودکار بر اساس موجودی حساب و مدیریت سرمایه', 'Smart Auto-Configure by Account & Money Management')}
                    </h2>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-500/15 text-blue-700 dark:text-sky-300 num">
                      {t(lang, `کل خزانه‌ها: ${fmtUsd(totalAccountVaultEquity, 0)}`, `Vault Equity: ${fmtUsd(totalAccountVaultEquity, 0)}`)}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                        session.executionMode === 'live_vault'
                          ? 'bg-emerald-500/18 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-500/18 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {session.executionMode === 'live_vault'
                        ? t(lang, 'کالیبره حساب واقعی', 'Real-Account Strict')
                        : t(lang, 'کالیبره حساب دمو', 'Demo Calibrated')}
                    </span>
                  </div>
                  <p className="text-[11px] text-sub mt-0.5">
                    {t(
                      lang,
                      'حد ضرر روزانه، سقف هر توکن، تعداد پوزیشن، قفل سود خواب آسوده، کول‌داون و اسلیپیج را دقیقاً متناسب با موجودی حساب شما می‌چیند.',
                      'Automatically calibrates daily loss cap, per-token exposure, max open slots, profit skim, cooldown & slippage to your live equity.'
                    )}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-xl surface-soft p-1 border hairline gap-1">
                  {(
                    [
                      { id: 'safe', fa: 'محافظه‌کار', en: 'Safe' },
                      { id: 'balanced', fa: 'متعادل (پیشنهادی)', en: 'Balanced' },
                      { id: 'growth', fa: 'رشدی', en: 'Growth' },
                    ] as const
                  ).map((tier) => (
                    <button
                      key={tier.id}
                      type="button"
                      onClick={() => setAutoRiskTier(tier.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-[10.5px] font-black transition cursor-pointer ${
                        autoRiskTier === tier.id ? 'bg-blue-600 text-white shadow-sm' : 'text-sub hover:text-main'
                      }`}
                    >
                      {isFa ? tier.fa : tier.en}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={autoApplying || savingGuards}
                  onClick={() => void handleApplyAutoAccountConfig()}
                  className="btn-emerald px-4 py-2.5 rounded-2xl text-xs font-black inline-flex items-center gap-1.5 shadow-md disabled:opacity-60 cursor-pointer"
                >
                  {autoApplying ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  <span>{t(lang, 'تنظیم خودکار بر اساس حساب', 'Auto-Configure Account')}</span>
                </button>
              </div>
            </div>

            {/* Live Transparent Preview of Calculated Capital Management Rules */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              {[
                { k: t(lang, 'حد ضرر روزانه', 'Daily Loss'), v: fmtUsd(recommendedAutoGuards.dailyLossLimitUsd, 0) },
                { k: t(lang, 'سقف هر توکن', 'Max/Token'), v: `${recommendedAutoGuards.maxPerTokenExposurePct}% (${fmtUsd(recommendedAutoGuards.maxPerTokenExposureUsd, 0)})` },
                { k: t(lang, 'پوزیشن هم‌زمان', 'Max Slots'), v: `${recommendedAutoGuards.maxTotalOpenPositions}` },
                { k: t(lang, 'ذخیره آزاد خزانه', 'Free Reserve'), v: `${recommendedAutoGuards.minFreeVaultReservePct}%` },
                { k: t(lang, 'قفل سود خواب آسوده', 'Profit Skim'), v: `${recommendedAutoGuards.profitSkimPct}%` },
                { k: t(lang, 'اسلیپیج / کول‌داون', 'Slip / Cool'), v: `${recommendedAutoGuards.defaultSlippagePct}% · ${recommendedAutoGuards.postSlCooldownMinutes}m` },
              ].map((cell) => (
                <div key={cell.k} className="surface-soft rounded-xl px-2.5 py-2 border hairline">
                  <div className="text-[9.5px] font-bold text-dim truncate">{cell.k}</div>
                  <div className="num text-xs font-black text-main mt-0.5 truncate">{cell.v}</div>
                </div>
              ))}
            </div>
          </section>

          {/* Sleep Safe Autopilot + Auto Profit Skim + 24/7 AI Watchdog Card */}
          <section className="panel rounded-[26px] p-4 sm:p-5 border border-indigo-500/30 bg-gradient-to-l from-indigo-500/8 via-emerald-500/6 to-transparent space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-500/18 text-indigo-500 dark:text-indigo-300 grid place-items-center shrink-0">
                  <Moon className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-black text-sm sm:text-base text-main">
                    {t(lang, 'حالت خواب آسوده ۲۴/۷ + قفل سود خودکار + نگهبان AI', '24/7 Sleep Safe Mode + Auto Profit Skim + AI Watchdog')}
                  </h2>
                  <p className="text-[11px] text-dim mt-0.5">
                    {t(
                      lang,
                      'درصدی از سود هر معامله موفق را خودکار به کیف‌پول اصلی امن منتقل کنید و نگهبان کشف تریدرهای مشکوک را ۲۴/۷ روشن نگه دارید.',
                      'Automatically sweep a % of realized profits to your safe Main Wallet while 24/7 AI Watchdog pauses scam/degrading traders.'
                    )}
                  </p>
                </div>
              </div>
              <div className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-2xl surface-soft border border-indigo-500/35">
                <span className="text-xs font-black text-main inline-flex items-center gap-1.5">
                  <Moon className="w-4 h-4 text-indigo-500" />
                  {guards.sleepSafeMode
                    ? t(lang, 'خواب آسوده روشن', 'Sleep Safe ON')
                    : t(lang, 'حالت خواب آسوده', 'Sleep Safe')}
                </span>
                <IosSwitch
                  checked={Boolean(guards.sleepSafeMode)}
                  accent="indigo"
                  size="md"
                  ariaLabel={t(lang, 'حالت خواب آسوده', 'Sleep Safe Mode')}
                  onChange={async (next) => {
                    try {
                      await api.setSleepSafeMode(next);
                      patchGuardrails(
                        next
                          ? {
                              sleepSafeMode: true,
                              profitSkimPct: 25,
                              aiAutoGuardianEnabled: true,
                              duplicateTokenPolicy: 'merge_capped',
                              maxPerTokenExposurePct: 15,
                              minFreeVaultReservePct: 20,
                              postSlCooldownMinutes: 30,
                            }
                          : { sleepSafeMode: false },
                        true
                      );
                      onNotify?.(
                        next
                          ? t(lang, 'حالت خواب آسوده ۲۴/۷ فعال شد.', '24/7 Sleep Safe Activated.')
                          : t(lang, 'حالت خواب آسوده خاموش شد', 'Sleep Safe disabled'),
                        'success'
                      );
                    } catch {
                      patchGuardrails({ sleepSafeMode: next }, true);
                    }
                  }}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="surface-soft rounded-2xl p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="text-main">{t(lang, 'قفل سود خودکار به کیف‌پول اصلی (Profit Skim)', 'Auto Profit Skim → Main Wallet')}</span>
                  <span className="num font-black text-amber-600 dark:text-amber-300">{guards.profitSkimPct ?? 0}%</span>
                </div>
                <SmoothSlider
                  min={0}
                  max={50}
                  step={5}
                  value={guards.profitSkimPct ?? 0}
                  onChange={(v) => patchGuardrails({ profitSkimPct: v })}
                  accent="amber"
                />
                <p className="text-[10px] text-dim">
                  {t(lang, 'مثلاً با ۲۵٪، هر بار معامله‌ای با سود بسته شود، یک‌چهارم سود مستقیم به کیف‌پول شخصی امن شما می‌رود.', 'e.g., at 25%, one quarter of every profitable close sweeps straight into your safe Main Wallet.')}
                </p>
              </div>

              <div className="surface-soft rounded-2xl p-3.5 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-black text-main flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-500" />
                    {t(lang, 'نگهبان خودکار کشف تریدرهای مشکوک ۲۴/۷', '24/7 AI Scam/Suspicious Trader Watchdog')}
                  </div>
                  <p className="text-[10px] text-dim mt-1 leading-relaxed">
                    {t(lang, 'در صورت افت شدید، ضرر پیاپی، MEV یا خرید توکن اسکم، ربات آن تریدر را فوراً متوقف و قرنطینه می‌کند.', 'Auto-pauses & quarantines followed traders on rug entries, MEV abuse, or severe drawdowns.')}
                  </p>
                </div>
                <IosSwitch
                  checked={guards.aiAutoGuardianEnabled !== false}
                  accent="emerald"
                  size="md"
                  ariaLabel={t(lang, 'نگهبان خودکار کشف تریدرهای مشکوک ۲۴/۷', '24/7 AI Watchdog')}
                  onChange={(next) => patchGuardrails({ aiAutoGuardianEnabled: next }, true)}
                />
              </div>
            </div>
          </section>

          {/* Multi-Trader Same-Token Overlap Policy Selector */}
          <section className="panel rounded-[26px] p-4 sm:p-5 space-y-4">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-blue-600/15 text-[var(--gold)] grid place-items-center shrink-0">
                <Layers className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-black text-sm sm:text-base text-main">
                  {t(lang, 'سیاست خرید هم‌زمان چند تریدر روی یک توکن مشابه', 'Multi-Trader Same-Token Overlap Policy')}
                </h2>
                <p className="text-[11px] text-dim mt-0.5">
                  {t(
                    lang,
                    'اگر مثلاً ۱۰ تریدر دنبال‌شده هم‌زمان یک توکن واحد را بخرند، ربات دقیقاً طبق انتخاب شما رفتار می‌کند (هر لحظه قابل تغییر):',
                    'Controls exactly what happens when multiple followed traders buy the same token simultaneously:'
                  )}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {OVERLAP_POLICIES.map((pol) => {
                const selected = guards.duplicateTokenPolicy === pol.id;
                return (
                  <button
                    key={pol.id}
                    type="button"
                    onClick={() => patchGuardrails({ duplicateTokenPolicy: pol.id }, true)}
                    className={`rounded-2xl p-4 text-start space-y-2 border-2 transition ${
                      selected
                        ? 'border-[var(--gold)] bg-blue-500/12 shadow-sm'
                        : 'border-transparent surface-soft hover:border-[var(--line-strong)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-black text-xs sm:text-[13px] text-main">
                        {isFa ? pol.titleFa : pol.titleEn}
                      </span>
                      <span
                        className={`text-[10px] font-black px-2 py-0.5 rounded-full shrink-0 ${
                          selected ? 'bg-[#1d4ed8] text-white' : 'panel text-dim'
                        }`}
                      >
                        {isFa ? pol.badgeFa : pol.badgeEn}
                      </span>
                    </div>
                    <p className="text-[11px] text-sub leading-relaxed">{isFa ? pol.descFa : pol.descEn}</p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Advanced Execution & Capital Protection Controls */}
          <section className="panel rounded-[26px] p-4 sm:p-5 space-y-4">
            <h2 className="font-black text-sm sm:text-base text-main flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-jade" />
              {t(lang, 'گاردریل‌های پیشرفته سرمایه، تنفس SL و ضد-فومو', 'Capital Caps, Post-SL Cooldown & Anti-FOMO Guardrails')}
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {/* Max Per-Token Exposure % */}
              <div className="surface-soft rounded-2xl p-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-extrabold text-main">{t(lang, 'سقف تمرکز روی هر توکن (%)', 'Max Exposure Per Token (%)')}</span>
                  <span className="font-black text-[var(--gold)] num">{guards.maxPerTokenExposurePct}%</span>
                </div>
                <SmoothSlider
                  min={5}
                  max={60}
                  step={5}
                  value={guards.maxPerTokenExposurePct}
                  onChange={(v) => patchGuardrails({ maxPerTokenExposurePct: v })}
                  accent="cobalt"
                />
                <p className="text-[10px] text-dim">
                  {t(lang, 'حداکثر درصد کل خزانه که مجاز است روی یک توکن واحد قفل شود.', 'Max % of total Vault equity allowed in any single token.')}
                </p>
              </div>

              {/* Max Per-Token Exposure USD */}
              <div className="surface-soft rounded-2xl p-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-extrabold text-main">{t(lang, 'سقف دلاری هر توکن ($)', 'Hard Cap Per Token ($)')}</span>
                  <span className="font-black text-[var(--gold)] num">${guards.maxPerTokenExposureUsd}</span>
                </div>
                <SmoothSlider
                  min={10}
                  max={500}
                  step={10}
                  value={guards.maxPerTokenExposureUsd}
                  onChange={(v) => patchGuardrails({ maxPerTokenExposureUsd: v })}
                  accent="cobalt"
                />
                <p className="text-[10px] text-dim">
                  {t(lang, 'حتی اگر ۱۰ تریدر بخرند، مجموع خرید روی یک توکن از این عدد بیشتر نمی‌شود.', 'Hard dollar ceiling per token across all followed traders.')}
                </p>
              </div>

              {/* Global Max Open Positions */}
              <div className="surface-soft rounded-2xl p-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-extrabold text-main">{t(lang, 'سقف کل پوزیشن‌های باز', 'Max Total Open Positions')}</span>
                  <span className="font-black text-main num">{guards.maxTotalOpenPositions}</span>
                </div>
                <SmoothSlider
                  min={2}
                  max={30}
                  step={1}
                  value={guards.maxTotalOpenPositions}
                  onChange={(v) => patchGuardrails({ maxTotalOpenPositions: v })}
                  accent="jade"
                />
                <p className="text-[10px] text-dim">
                  {t(lang, 'جلوگیری از شلوغی پورتفولیو و خالی شدن خزانه بین چند تریدر.', 'Prevents over-fragmentation across dozens of positions.')}
                </p>
              </div>

              {/* Post-SL Cooldown Minutes */}
              <div className={`${showAllRiskSliders ? 'block' : 'hidden sm:block'} surface-soft rounded-2xl p-4 space-y-2`}>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-extrabold text-main">{t(lang, 'دوره تنفس پس از استاپ‌لاس', 'Post-SL Re-Entry Cooldown')}</span>
                  <span className="font-black text-amber-acc num">{guards.postSlCooldownMinutes} min</span>
                </div>
                <SmoothSlider
                  min={0}
                  max={120}
                  step={5}
                  value={guards.postSlCooldownMinutes}
                  onChange={(v) => patchGuardrails({ postSlCooldownMinutes: v })}
                  accent="amber"
                />
                <p className="text-[10px] text-dim">
                  {t(lang, 'ضد ترید انتقامی: بعد از خوردن SL روی یک توکن، تا پایان این زمان مجدد وارد آن نمی‌شود.', 'Blocks re-entering a token immediately after getting stopped out.')}
                </p>
              </div>

              {/* Minimum Free Vault Reserve % */}
              <div className={`${showAllRiskSliders ? 'block' : 'hidden sm:block'} surface-soft rounded-2xl p-4 space-y-2`}>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-extrabold text-main">{t(lang, 'حداقل نقدینگی آزاد خزانه (%)', 'Min Free Vault Reserve (%)')}</span>
                  <span className="font-black text-jade num">{guards.minFreeVaultReservePct}%</span>
                </div>
                <SmoothSlider
                  min={0}
                  max={50}
                  step={5}
                  value={guards.minFreeVaultReservePct}
                  onChange={(v) => patchGuardrails({ minFreeVaultReservePct: v })}
                  accent="jade"
                />
                <p className="text-[10px] text-dim">
                  {t(lang, 'همیشه این درصد از خزانه را نقد نگه می‌دارد تا فرصت‌های طلایی از دست نرود.', 'Always preserves liquid cash reserve for high-conviction entries.')}
                </p>
              </div>

              {/* Anti-FOMO Entry Chase 1h % */}
              <div className={`${showAllRiskSliders ? 'block' : 'hidden sm:block'} surface-soft rounded-2xl p-4 space-y-2`}>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-extrabold text-main">{t(lang, 'محافظ ضد-فومو (سقف رشد ۱ ساعته)', 'Anti-FOMO 1h Pump Cap (%)')}</span>
                  <span className="font-black text-rose-acc num">+{guards.maxEntryChasePct1h}%</span>
                </div>
                <SmoothSlider
                  min={15}
                  max={150}
                  step={5}
                  value={guards.maxEntryChasePct1h}
                  onChange={(v) => patchGuardrails({ maxEntryChasePct1h: v })}
                  accent="rose"
                />
                <p className="text-[10px] text-dim">
                  {t(lang, 'اگر توکنی در ۱ ساعت اخیر بیشتر از این مقدار پامپ شده باشد، ربات روی قله خرید نمی‌زند.', 'Skips chasing parabolic green candles already pumped past this limit.')}
                </p>
              </div>

              {/* Daily Loss Limit */}
              <div className={`${showAllRiskSliders ? 'block' : 'hidden sm:block'} surface-soft rounded-2xl p-4 space-y-2`}>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-extrabold text-main">{t(lang, 'مدارشکن ضرر روزانه ($)', 'Daily Max Loss Guard ($)')}</span>
                  <span className={`font-black num ${guards.dailyLossLimitUsd > 0 ? 'text-loss' : 'text-dim'}`}>
                    {guards.dailyLossLimitUsd > 0 ? `-$${guards.dailyLossLimitUsd}` : 'OFF'}
                  </span>
                </div>
                <SmoothSlider
                  min={0}
                  max={250}
                  step={5}
                  value={guards.dailyLossLimitUsd}
                  onChange={(v) => patchGuardrails({ dailyLossLimitUsd: v })}
                  accent="rose"
                />
              </div>

              {/* Default Slippage */}
              <div className={`${showAllRiskSliders ? 'block' : 'hidden sm:block'} surface-soft rounded-2xl p-4 space-y-2`}>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-extrabold text-main">{t(lang, 'اسلیپیج مجاز پیش‌فرض (%)', 'Default Slippage Cap (%)')}</span>
                  <span className="font-black text-[var(--gold)] num">{guards.defaultSlippagePct}%</span>
                </div>
                <SmoothSlider
                  min={0.5}
                  max={10}
                  step={0.5}
                  value={guards.defaultSlippagePct}
                  onChange={(v) => patchGuardrails({ defaultSlippagePct: v })}
                  accent="cobalt"
                />
              </div>

              {/* Toggles: Anti-MEV & Auto-Journal */}
              <div className="surface-soft rounded-2xl p-4 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-main">{t(lang, 'محافظت Anti-MEV (ضد ساندویچ)', 'Anti-MEV Protection')}</span>
                  <IosSwitch
                    checked={Boolean(guards.antiMevProtection)}
                    accent="emerald"
                    size="sm"
                    ariaLabel="Anti-MEV Protection"
                    onChange={(next) => patchGuardrails({ antiMevProtection: next }, true)}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t hairline">
                  <span className="text-xs font-extrabold text-main inline-flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-[var(--gold)]" />
                    {t(lang, 'ژورنال‌نویس خودکار پس از هر معامله', 'Auto-Journal on Trade Close')}
                  </span>
                  <IosSwitch
                    checked={Boolean(guards.autoJournalOnClose)}
                    accent="blue"
                    size="sm"
                    ariaLabel="Auto-Journal on Trade Close"
                    onChange={(next) => patchGuardrails({ autoJournalOnClose: next }, true)}
                  />
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowAllRiskSliders((v) => !v)}
              className="sm:hidden w-full btn-ghost py-2.5 rounded-xl text-xs font-extrabold"
            >
              {showAllRiskSliders
                ? t(lang, 'بستن تنظیمات پیشرفته', 'Hide Advanced Risk Controls')
                : t(lang, 'تنظیمات پیشرفته ریسک (۵ مورد دیگر)', 'Show 5 More Advanced Risk Controls')}
            </button>
          </section>
        </div>
      )}

      {/* ==================== TAB 2: SHAREABLE PROFIT CARD STUDIO ==================== */}
      {activeTab === 'profit_card' && (
        <ProfitCardStudio
          lang={lang}
          session={session}
          positions={positions}
          onNotify={onNotify}
          onOpenVerifyModal={onOpenVerifyCard}
        />
      )}

      {/* ==================== TAB 3: REPORTS, CSV & FULL JSON BACKUP/RESTORE ==================== */}
      {activeTab === 'reports' && (
        <div className="space-y-4">
          <section className="panel rounded-[26px] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-black text-sm sm:text-base text-main flex items-center gap-2">
                  <BarChart3 className="w-5 h-5 text-[var(--gold)]" />
                  {t(lang, 'گزارش جامع عملکرد، کارمزد و تفکیک تریدرها', 'Full Performance Report & Trader Attribution')}
                </h2>
                <p className="text-[11px] text-dim mt-0.5">
                  {t(lang, 'گزارش دقیق معاملات باز و بسته، نرخ برد، کارمزد تخمینی DEX و عملکرد هر تریدر و شبکه.', 'Detailed realized/unrealized PnL, Win Rate, estimated DEX fees, per-trader & per-chain breakdown.')}
                </p>
              </div>
              <button
                type="button"
                onClick={exportCsvReport}
                className="btn-emerald px-4 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                {t(lang, 'دانلود گزارش اکسل (CSV)', 'Export Trades CSV')}
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <div className="surface-soft rounded-2xl p-3">
                <div className="text-[11px] text-dim font-bold">{t(lang, 'کل معاملات', 'Total Trades')}</div>
                <div className="text-lg font-black text-main num mt-0.5">{reportStats.totalPositions}</div>
              </div>
              <div className="surface-soft rounded-2xl p-3">
                <div className="text-[11px] text-dim font-bold">{t(lang, 'نرخ برد (بسته)', 'Win Rate')}</div>
                <div className="text-lg font-black text-jade num mt-0.5">{reportStats.winRate}%</div>
              </div>
              <div className="surface-soft rounded-2xl p-3">
                <div className="text-[11px] text-dim font-bold">{t(lang, 'سود محقق‌شده', 'Realized PnL')}</div>
                <div className={`text-lg font-black num mt-0.5 ${reportStats.totalRealized >= 0 ? 'text-jade' : 'text-loss'}`}>
                  {fmtSignedUsd(reportStats.totalRealized)}
                </div>
              </div>
              <div className="surface-soft rounded-2xl p-3">
                <div className="text-[11px] text-dim font-bold">{t(lang, 'سود شناور', 'Unrealized')}</div>
                <div className={`text-lg font-black num mt-0.5 ${reportStats.totalUnrealized >= 0 ? 'text-jade' : 'text-loss'}`}>
                  {fmtSignedUsd(reportStats.totalUnrealized)}
                </div>
              </div>
              <div className="surface-soft rounded-2xl p-3">
                <div className="text-[11px] text-dim font-bold">{t(lang, 'کارمزد تخمینی DEX', 'Est. DEX Fees')}</div>
                <div className="text-lg font-black text-amber-acc num mt-0.5">{fmtUsd(reportStats.totalFees)}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="surface-soft rounded-2xl p-4 space-y-2.5">
                <div className="text-xs font-black text-main">{t(lang, 'تفکیک سود/زیان بر اساس تریدر', 'PnL by Trader / Source')}</div>
                {reportStats.traderRows.length === 0 ? (
                  <div className="text-xs text-dim py-4 text-center">{t(lang, 'هنوز معامله‌ای ثبت نشده است.', 'No trades recorded yet.')}</div>
                ) : (
                  <div className="space-y-1.5">
                    {reportStats.traderRows.map((row) => (
                      <div key={row.name} className="panel rounded-xl px-3 py-2 flex items-center justify-between text-xs">
                        <span className="font-extrabold text-main truncate">{row.name}</span>
                        <div className="flex items-center gap-3 shrink-0 num">
                          <span className="text-dim">{row.trades} {t(lang, 'معامله', 'tr')}</span>
                          <span className={`font-black ${row.pnl >= 0 ? 'text-jade' : 'text-loss'}`}>
                            {fmtSignedUsd(row.pnl)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="surface-soft rounded-2xl p-4 space-y-2.5">
                <div className="text-xs font-black text-main">{t(lang, 'تفکیک بر اساس شبکه (Chain)', 'PnL by Blockchain')}</div>
                {reportStats.chainRows.length === 0 ? (
                  <div className="text-xs text-dim py-4 text-center">{t(lang, 'هنوز معامله‌ای ثبت نشده است.', 'No trades recorded yet.')}</div>
                ) : (
                  <div className="space-y-1.5">
                    {reportStats.chainRows.map((row) => (
                      <div key={row.chain} className="panel rounded-xl px-3 py-2 flex items-center justify-between text-xs">
                        <span className="font-extrabold text-main uppercase">{row.chain}</span>
                        <div className="flex items-center gap-3 shrink-0 num">
                          <span className="text-dim">{row.trades} {t(lang, 'معامله', 'tr')}</span>
                          <span className={`font-black ${row.pnl >= 0 ? 'text-jade' : 'text-loss'}`}>
                            {fmtSignedUsd(row.pnl)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Full Server + Local JSON Backup & Restore */}
          <section className="panel rounded-[26px] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 max-w-2xl">
              <h2 className="font-black text-sm sm:text-base text-main">
                {t(lang, 'بکاپ کامل و بازیابی سیستم (Full Backup & Restore JSON)', 'Full System Backup & Restore (JSON)')}
              </h2>
              <p className="text-[11px] text-sub leading-relaxed">
                {t(
                  lang,
                  `شامل تمام قوانین کپی‌ترید (${rules.length})، پوزیشن‌ها (${positions.length})، گاردریل‌های ریسک، لیست سیاه/سفید، دفترچه ژورنال معاملات و کیف‌پول‌های شخصی. کلیدهای خصوصی و API Keyها هرگز در بکاپ ذخیره نمی‌شوند.`,
                  `Includes copy rules (${rules.length}), positions (${positions.length}), risk guardrails, whitelist/blacklist, Trading Journal & wallets. Private keys & API secrets are never exported.`
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onExportBackup && (
                <button
                  type="button"
                  onClick={onExportBackup}
                  className="btn-gold px-4 py-2.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  {t(lang, 'دانلود بکاپ کامل JSON', 'Download Full Backup JSON')}
                </button>
              )}
              {onImportBackup && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const text = await file.text();
                      await onImportBackup(text);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="btn-ghost px-4 py-2.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {t(lang, 'بازیابی بکاپ از فایل', 'Restore Backup File')}
                  </button>
                </>
              )}
            </div>
          </section>
        </div>
      )}

      {/* ==================== TAB 4: ARENA AI PLATFORM & EXCLUSIVE GLOBAL AI ROUTING ==================== */}
      {activeTab === 'ai_models' && (
        <div className="space-y-4">
          {/* 1. MASTER GLOBAL EXCLUSIVE AI SWITCH CARD */}
          <section
            className={`panel rounded-[26px] p-4 sm:p-5 border-2 transition space-y-3.5 ${
              guards.useExclusiveExternalAi
                ? 'border-amber-500/60 bg-gradient-to-l from-amber-500/10 via-violet-500/8 to-transparent'
                : 'border-[var(--line)]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3 max-w-2xl">
                <div
                  className={`w-11 h-11 rounded-2xl grid place-items-center shrink-0 border ${
                    guards.useExclusiveExternalAi
                      ? 'bg-amber-500/20 border-amber-500/50 text-amber-500'
                      : 'surface-soft hairline text-sub'
                  }`}
                >
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-black text-sm sm:text-base text-main">
                      {t(
                        lang,
                        'مسیریابی انحصاری هوش مصنوعی کل سیستم (جایگزینی کامل هوش مصنوعی مرکزی)',
                        'Global Exclusive Custom AI Mode (100% Platform-Wide Routing)'
                      )}
                    </h2>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-black inline-flex items-center gap-1 ${
                        guards.useExclusiveExternalAi
                          ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                          : 'surface-soft text-dim'
                      }`}
                    >
                      {guards.useExclusiveExternalAi && <Lock className="w-2.5 h-2.5" />}
                      {guards.useExclusiveExternalAi
                        ? t(lang, 'انحصاری روشن', 'EXCLUSIVE ON')
                        : t(lang, 'داخلی + خارجی', 'Built-in Default')}
                    </span>
                  </div>
                  <p className="text-[11px] text-sub mt-1 leading-relaxed">
                    {t(
                      lang,
                      'وقتی این کلید روشن باشد، ۱۰۰٪ بخش‌های هوش مصنوعی کل پلتفرم (چت همکار، گوی شناور، پلن سود مرکب، تحلیل و تاییدیه چارت، آنالیز تریدر و توکن، بریفینگ و ژورنال) فقط به مدل Arena AI یا کلید شخصی شما وصل می‌شوند و هرگز از هوش مصنوعی آماده مرکزی استفاده نمی‌شود.',
                      'When ON, 100% of platform AI features (Chat, Floating Orb, Compound Advisor, Chart AI & Confirm, Audits, Briefing, Journal) route exclusively to your Arena AI / custom model with ZERO fallback to built-in AI.'
                    )}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <IosSwitch
                  checked={Boolean(guards.useExclusiveExternalAi)}
                  accent="amber"
                  size="md"
                  ariaLabel={t(lang, 'استفاده انحصاری از هوش مصنوعی اختصاصی', 'Exclusive Custom AI Mode')}
                  onChange={(next) => {
                    if (next && externalAiModels.length === 0) {
                      onNotify?.(
                        t(
                          lang,
                          'ابتدا در فرم زیر کلید API خود (مثلاً Arena AI) را ذخیره کنید تا حالت انحصاری فعال شود.',
                          'Save your Arena AI or custom API key below first before enabling Exclusive Mode.'
                        ),
                        'warn'
                      );
                      return;
                    }
                    patchGuardrails(
                      {
                        useExclusiveExternalAi: next,
                        exclusiveExternalAiModelId:
                          guards.exclusiveExternalAiModelId || externalAiModels[0]?.id || '',
                      },
                      true
                    );
                    onNotify?.(
                      next
                        ? t(
                            lang,
                            'حالت انحصاری فعال شد. از این لحظه تمام بخش‌های AI فقط از مدل شخصی شما استفاده می‌کنند.',
                            'Exclusive External AI Mode ON — Built-in central AI disabled everywhere.'
                          )
                        : t(lang, 'هوش مصنوعی داخلی دلارینو مجدداً فعال شد.', 'Built-in Quant AI re-enabled.'),
                      next ? 'success' : 'info'
                    );
                  }}
                />
              </div>
            </div>

            {externalAiModels.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t hairline">
                <span className="text-xs font-bold text-sub">
                  {t(lang, 'مدل انتخاب‌شده برای کل سیستم:', 'Active Exclusive Platform Model:')}
                </span>
                <div className="w-full sm:w-80">
                  <CustomSelect
                    fullWidth
                    size="sm"
                    value={guards.exclusiveExternalAiModelId || externalAiModels[0]?.id || ''}
                    onChange={(nextId) =>
                      patchGuardrails({ exclusiveExternalAiModelId: nextId }, true)
                    }
                    ariaLabel="Active Exclusive External AI Model"
                    options={externalAiModels.map((m) => ({
                      value: m.id,
                      label: `${m.label} (${m.model})`,
                    }))}
                  />
                </div>
              </div>
            )}
          </section>

          {/* 2. OFFICIAL ARENA AI PLATFORM + BYOAI CONNECTION FORM */}
          <section className="panel rounded-[26px] p-4 sm:p-5 space-y-4 border hairline">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-blue-600/15 text-[var(--gold)] grid place-items-center shrink-0">
                  <Cpu className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-black text-sm sm:text-base text-main">
                    {t(lang, 'اتصال رسمی Arena AI Platform و مدل‌های API شخصی', 'Official Arena AI Platform & Custom BYOAI Setup')}
                  </h2>
                  <p className="text-[11px] text-sub mt-0.5 leading-relaxed">
                    {t(
                      lang,
                      'پشتیبانی کامل از API رسمی Arena AI (سازگار با OpenAI در https://api.arena.ai/v1 و Anthropic در /v1/messages) + دریافت زنده لیست مدل‌ها از /v1/models.',
                      'Full support for Arena AI Platform (OpenAI-compatible https://api.arena.ai/v1 & Anthropic /messages) + live /v1/models discovery.'
                    )}
                  </p>
                </div>
              </div>
              <a
                href="https://platform.arena.ai/docs/quickstart"
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 rounded-xl surface-soft border hairline text-[11px] font-extrabold text-blue-600 dark:text-sky-300 inline-flex items-center gap-1.5 hover:border-blue-500 transition shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {t(lang, 'مستندات Arena AI Docs', 'Arena AI Docs')}
              </a>
            </div>

            {/* Quick Provider Form (Admin Only) */}
            {canManageAi ? (
              <div className="surface-soft rounded-2xl p-4 space-y-3 border border-[var(--line-strong)]">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[10.5px] font-bold text-dim mb-1">
                    {t(lang, 'سرویس‌دهنده AI', 'AI Provider')}
                  </label>
                  <CustomSelect
                    fullWidth
                    size="sm"
                    value={aiProvider}
                    onChange={(next) => {
                      const p = next as AiProviderId;
                      setAiProvider(p);
                      setDiscoveredModels([]);
                      if (p === 'arena_ai') {
                        setAiModelName('coding-router-preview');
                        setAiBaseUrl('https://api.arena.ai/v1');
                        setAiLabel('Arena AI اختصاصی من');
                      } else if (p === 'openai') {
                        setAiModelName('gpt-4o-mini');
                        setAiBaseUrl('https://api.openai.com/v1');
                        setAiLabel('OpenAI شخصی');
                      } else if (p === 'anthropic') {
                        setAiModelName('claude-3-5-sonnet-20241022');
                        setAiBaseUrl('https://api.anthropic.com/v1');
                        setAiLabel('Claude شخصی');
                      } else if (p === 'gemini') {
                        setAiModelName('gemini-2.0-flash');
                        setAiBaseUrl('');
                        setAiLabel('Gemini شخصی');
                      } else if (p === 'deepseek') {
                        setAiModelName('deepseek-chat');
                        setAiBaseUrl('https://api.deepseek.com/v1');
                        setAiLabel('DeepSeek شخصی');
                      } else {
                        setAiModelName('openai/gpt-4o-mini');
                        setAiBaseUrl('https://openrouter.ai/api/v1');
                        setAiLabel('Custom Gateway');
                      }
                    }}
                    ariaLabel="AI Provider"
                    options={[
                      { value: 'arena_ai', label: 'Arena AI Platform (api.arena.ai)' },
                      { value: 'openai', label: 'OpenAI (GPT-4o / GPT-4.1)' },
                      { value: 'anthropic', label: 'Anthropic (Claude Sonnet)' },
                      { value: 'gemini', label: 'Google Gemini (2.0 Flash / Pro)' },
                      { value: 'deepseek', label: 'DeepSeek (V3 / Reasoner)' },
                      { value: 'openai_compatible', label: 'OpenRouter / Custom OpenAI-Compatible' },
                    ]}
                  />
                </div>

                <div>
                  <label className="block text-[10.5px] font-bold text-dim mb-1">
                    {t(lang, 'کلید API شما (API Key)', 'Your API Key')}
                  </label>
                  <input
                    dir="ltr"
                    type="password"
                    value={aiKey}
                    onChange={(e) => setAiKey(e.target.value)}
                    placeholder={aiProvider === 'arena_ai' ? 'Arena API Key...' : 'sk-...'}
                    className="w-full dl-input rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[10.5px] font-bold text-dim mb-1">
                    {t(lang, 'شناسه مدل (Model ID)', 'Model ID')}
                  </label>
                  <input
                    dir="ltr"
                    value={aiModelName}
                    onChange={(e) => setAiModelName(e.target.value)}
                    placeholder="coding-router-preview / model-id"
                    className="w-full dl-input rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[10.5px] font-bold text-dim mb-1">
                    {t(lang, 'نام نمایشی', 'Display Label')}
                  </label>
                  <input
                    value={aiLabel}
                    onChange={(e) => setAiLabel(e.target.value)}
                    placeholder={t(lang, 'مثلاً: Arena AI من', 'e.g. My Arena AI')}
                    className="w-full dl-input rounded-xl px-3 py-2 text-xs"
                  />
                </div>
              </div>

              {/* Base URL + Live /v1/models Discovery */}
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex-1 min-w-[230px]">
                  <label className="block text-[10.5px] font-bold text-dim mb-1">
                    {t(
                      lang,
                      'آدرس Base URL / Endpoint (پیش‌فرض رسمی Arena AI: https://api.arena.ai/v1)',
                      'Base URL / Endpoint (Official Arena AI default: https://api.arena.ai/v1)'
                    )}
                  </label>
                  <input
                    dir="ltr"
                    value={aiBaseUrl}
                    onChange={(e) => setAiBaseUrl(e.target.value)}
                    placeholder="https://api.arena.ai/v1"
                    className="w-full dl-input rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <button
                  type="button"
                  disabled={discoveringModels || !aiKey.trim()}
                  onClick={() => void handleDiscoverModels()}
                  className="btn-ghost px-3.5 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-45"
                >
                  {discoveringModels ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 text-blue-500" />
                  )}
                  {t(lang, 'دریافت مدل‌های زنده (/v1/models)', 'Fetch Live Models')}
                </button>
              </div>

              {/* Live Discovered Models Picker Chips */}
              {discoveredModels.length > 0 && (
                <div className="panel rounded-xl p-3 border hairline space-y-1.5">
                  <div className="text-[11px] font-black text-main">
                    {t(
                      lang,
                      `مدل‌های زنده یافت‌شده (${discoveredModels.length}) — برای انتخاب کلیک کنید:`,
                      `Discovered Live Models (${discoveredModels.length}) — click to select:`
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                    {discoveredModels.map((dm) => (
                      <button
                        key={dm.id}
                        type="button"
                        onClick={() => setAiModelName(dm.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold border transition cursor-pointer ${
                          aiModelName === dm.id
                            ? 'bg-blue-600 text-white border-blue-500'
                            : 'surface-soft border-[var(--line)] text-main hover:border-blue-500/45'
                        }`}
                      >
                        {dm.id}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Exclusive Activation Toggle + Save CTA */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t hairline">
                <div className="flex items-center gap-2.5">
                  <IosSwitch
                    checked={setAsExclusiveOnSave}
                    onChange={setSetAsExclusiveOnSave}
                    accent="amber"
                    size="sm"
                    ariaLabel="Activate exclusively across entire platform on save"
                  />
                  <span className="text-xs font-extrabold text-main">
                    {t(
                      lang,
                      'پس از ذخیره، فوراً در ۱۰۰٪ بخش‌های هوش مصنوعی کل سیستم به‌صورت انحصاری فعال شود',
                      'Immediately activate exclusively across 100% of platform AI on save'
                    )}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={savingAi}
                  onClick={() => void handleSaveAiModel()}
                  className="btn-gold px-5 py-2.5 rounded-xl text-xs font-black inline-flex items-center gap-1.5 disabled:opacity-60 shadow-sm"
                >
                  {savingAi ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  {t(lang, 'ذخیره و اتصال مدل AI', 'Save & Connect AI Model')}
                </button>
              </div>
              </div>
            ) : (
              <div className="surface-soft rounded-2xl p-4 border border-blue-500/25 text-xs text-sub leading-relaxed">
                {t(
                  lang,
                  '🔒 افزودن یا ویرایش مدل‌های هوش مصنوعی و کلیدهای API منحصراً توسط مدیر پلتفرم انجام می‌شود. شما بدون نیاز به API Key به مدل‌های فعال متصل هستید و هوش مصنوعی با حافظه اختصاصی ایزوله برای حساب شما یادگیری می‌کند.',
                  '🔒 Adding or editing AI providers & API keys is restricted to the Platform Admin. You automatically use active Admin-managed AI models with isolated per-user memory.'
                )}
              </div>
            )}

            {/* Connected Models List */}
            <div className="space-y-2">
              <div className="text-xs font-black text-main">
                {t(lang, 'مدل‌های ثبت‌شده در سیستم', 'Configured AI Engines')}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {aiModels.map((m) => {
                  const isActiveExclusive =
                    !m.isBuiltin &&
                    guards.useExclusiveExternalAi &&
                    (guards.exclusiveExternalAiModelId === m.id ||
                      (!guards.exclusiveExternalAiModelId && activeExclusiveModel?.id === m.id));
                  return (
                    <div
                      key={m.id}
                      className={`rounded-2xl p-3.5 border flex items-center justify-between gap-3 ${
                        isActiveExclusive
                          ? 'border-amber-500/60 bg-amber-500/10'
                          : 'surface-soft border-[var(--line)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-black text-xs text-main truncate">{m.label}</span>
                          <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-500/15 text-jade">
                            {m.isBuiltin
                              ? guards.useExclusiveExternalAi
                                ? t(lang, 'غیرفعال (حالت انحصاری)', 'Bypassed (Exclusive ON)')
                                : t(lang, 'داخلی رایگان', 'Built-in Free')
                              : m.provider.toUpperCase()}
                          </span>
                          {isActiveExclusive && (
                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300 inline-flex items-center gap-1">
                              <Lock className="w-2.5 h-2.5" />
                              {t(lang, 'مدل انحصاری فعال', 'Active Exclusive')}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-dim mt-0.5 truncate" dir="ltr">
                          {m.model} {m.baseUrl ? `· ${m.baseUrl}` : ''} {m.apiKeyMasked ? `· ${m.apiKeyMasked}` : ''}
                        </div>
                      </div>
                      {!m.isBuiltin && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          {!isActiveExclusive && (
                            <button
                              type="button"
                              onClick={() =>
                                patchGuardrails(
                                  { useExclusiveExternalAi: true, exclusiveExternalAiModelId: m.id },
                                  true
                                )
                              }
                              className="px-2.5 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500 hover:text-slate-950 text-amber-700 dark:text-amber-300 text-[10.5px] font-black transition"
                            >
                              {t(lang, 'فعال انحصاری', 'Use Exclusive')}
                            </button>
                          )}
                          {canManageAi && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteAiModel(m.id)}
                              className="h-8 w-8 rounded-xl btn-ghost grid place-items-center text-rose-acc shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        </div>
      )}

      {/* ==================== TAB 5: SYSTEM HEALTH, SERVER, DATABASE, ROUTERS & LIVE LOGS ==================== */}
      {activeTab === 'vault' && (
        <div className="space-y-5">
          {/* System Health & Operations Top Banner */}
          <section className="panel rounded-[26px] p-4 sm:p-6 border border-blue-500/30 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={`w-11 h-11 rounded-2xl grid place-items-center shrink-0 border ${
                    systemDiag?.overallStatus === 'degraded'
                      ? 'bg-rose-500/15 border-rose-500/35 text-rose-500'
                      : systemDiag?.overallStatus === 'warning'
                        ? 'bg-amber-500/15 border-amber-500/35 text-amber-500'
                        : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-500'
                  }`}
                >
                  <Server className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-base sm:text-lg font-black text-main">
                      {t(lang, 'مرکز سلامت سیستم، سرور، دیتابیس و روترها', 'System Health, Server, Database & Router Diagnostics')}
                    </h2>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-black inline-flex items-center gap-1.5 ${
                        systemDiag?.overallStatus === 'degraded'
                          ? 'bg-rose-500/18 text-rose-600 dark:text-rose-300'
                          : systemDiag?.overallStatus === 'warning'
                            ? 'bg-amber-500/18 text-amber-700 dark:text-amber-300'
                            : 'bg-emerald-500/18 text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          systemDiag?.overallStatus === 'degraded'
                            ? 'bg-rose-500'
                            : systemDiag?.overallStatus === 'warning'
                              ? 'bg-amber-500'
                              : 'bg-emerald-500 live-dot'
                        }`}
                      />
                      {systemDiag?.overallStatus === 'degraded'
                        ? t(lang, 'اختلال در برخی سرویس‌ها', 'Degraded')
                        : systemDiag?.overallStatus === 'warning'
                          ? t(lang, 'عملیاتی با هشدار', 'Warning')
                          : t(lang, 'همه سرویس‌ها سالم و آنلاین', 'All Systems Operational')}
                    </span>
                  </div>
                  <p className="text-[11px] text-sub mt-0.5 leading-relaxed">
                    {t(
                      lang,
                      'پایش زنده وضعیت سرور ابری، حافظه، دیتابیس، اتصال روترهای DEX، خطاهای سیستم و گزارش‌های اجرایی لحظه‌ای.',
                      'Live telemetry of cloud server runtime, memory, database storage, DEX routers, error alerts & execution logs.'
                    )}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  disabled={checkingReadiness}
                  onClick={() => void runLiveReadinessCheck()}
                  className="bg-blue-600 hover:bg-blue-700 text-white shadow-sm px-3.5 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer transition"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingReadiness ? 'animate-spin' : ''}`} />
                  {t(lang, 'بررسی زنده سیستم', 'Run Live Probe')}
                </button>
                <button
                  type="button"
                  onClick={onManualTick}
                  disabled={ticking}
                  className="btn-ghost px-3 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                >
                  <Activity className={`w-3.5 h-3.5 ${ticking ? 'animate-spin' : ''}`} />
                  {t(lang, 'تیک دستی موتور', 'Manual Tick')}
                </button>
                {systemDiag && (
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(JSON.stringify(systemDiag, null, 2));
                      setCopiedDiag(true);
                      window.setTimeout(() => setCopiedDiag(false), 1800);
                    }}
                    className="btn-ghost px-3 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedDiag ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedDiag ? t(lang, 'کپی شد', 'Copied') : t(lang, 'کپی گزارش JSON', 'Copy JSON')}
                  </button>
                )}
              </div>
            </div>

            {/* 4-CARD LIVE INFRASTRUCTURE TELEMETRY GRID */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {/* 1. Server & 24/7 Cloud Runtime */}
              <div className="surface-soft rounded-2xl p-3.5 border hairline space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-main inline-flex items-center gap-1.5">
                    <Server className="w-4 h-4 text-blue-500" />
                    {t(lang, 'سرور و موتور ابری', 'Server & Runtime')}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[9.5px] font-black bg-emerald-500/18 text-emerald-600 dark:text-emerald-300">
                    ONLINE
                  </span>
                </div>
                <div className="space-y-1.5 text-[11px] text-sub">
                  <div className="flex items-center justify-between gap-2">
                    <span>{t(lang, 'زمان روشن‌بودن:', 'Uptime:')}</span>
                    <strong className="num text-main">
                      {systemDiag
                        ? `${Math.floor(systemDiag.server.uptimeSec / 3600)}h ${Math.floor((systemDiag.server.uptimeSec % 3600) / 60)}m`
                        : '—'}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>{t(lang, 'مصرف رم (RSS/Heap):', 'RAM (RSS/Heap):')}</span>
                    <strong className="num text-main">
                      {systemDiag ? `${systemDiag.server.memoryRssMb} / ${systemDiag.server.memoryHeapMb} MB` : '—'}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>{t(lang, 'محیط اجرا:', 'Runtime:')}</span>
                    <strong className="num text-main">{systemDiag?.server.runtime || 'Node'}</strong>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>{t(lang, 'موتور ۲۴/۷:', '24/7 Loop:')}</span>
                    <strong className={session.autoLoopEnabled ? 'text-jade' : 'text-amber-500'}>
                      {session.autoLoopEnabled ? t(lang, 'فعال', 'Running') : t(lang, 'متوقف', 'Paused')}
                    </strong>
                  </div>
                </div>
              </div>

              {/* 2. Database & State Storage */}
              <div className="surface-soft rounded-2xl p-3.5 border hairline space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-main inline-flex items-center gap-1.5">
                    <Database className="w-4 h-4 text-emerald-500" />
                    {t(lang, 'دیتابیس و ذخیره‌سازی', 'Database & Storage')}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[9.5px] font-black bg-emerald-500/18 text-emerald-600 dark:text-emerald-300">
                    HEALTHY
                  </span>
                </div>
                <div className="space-y-1.5 text-[11px] text-sub">
                  <div className="flex items-center justify-between gap-2">
                    <span>{t(lang, 'پوزیشن‌ها (باز/کل):', 'Positions (Open/All):')}</span>
                    <strong className="num text-main">
                      {systemDiag ? `${systemDiag.database.openPositionsCount} / ${systemDiag.database.totalPositionsCount}` : `${positions.length}`}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>{t(lang, 'قوانین کپی (فعال/کل):', 'Rules (Active/All):')}</span>
                    <strong className="num text-main">
                      {systemDiag ? `${systemDiag.database.activeRulesCount} / ${systemDiag.database.totalRulesCount}` : `${rules.length}`}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>{t(lang, 'رکوردهای لاگ:', 'Audit Logs:')}</span>
                    <strong className="num text-main">{systemDiag?.database.eventsStoredCount ?? events.length}</strong>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>{t(lang, 'حجم اسنپ‌شات:', 'State Size:')}</span>
                    <strong className="num text-main">{systemDiag ? `${systemDiag.database.estimatedPayloadKb} KB` : '—'}</strong>
                  </div>
                </div>
              </div>

              {/* 3. DEX Routers & Market Feeds */}
              <div className="surface-soft rounded-2xl p-3.5 border hairline space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-main inline-flex items-center gap-1.5">
                    <Network className="w-4 h-4 text-violet-500" />
                    {t(lang, 'روترهای DEX و فید', 'DEX Routers & Feeds')}
                  </span>
                  <span className="text-[10px] font-mono text-dim num">
                    {systemDiag ? `${systemDiag.diagnosticLatencyMs}ms` : '—'}
                  </span>
                </div>
                <div className="space-y-1.5 text-[11px]">
                  {(systemDiag?.routers || []).length > 0 ? (
                    systemDiag!.routers.map((r) => (
                      <div key={r.id} className="flex items-center justify-between gap-2">
                        <span className="text-sub truncate">{r.name.split(' ')[0]}</span>
                        <span
                          className={`num text-[10px] font-black px-2 py-0.5 rounded-md ${
                            r.status === 'online'
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                              : r.status === 'degraded'
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                          }`}
                        >
                          {r.status === 'offline' ? 'OFFLINE' : `${r.latencyMs}ms`}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="text-[11px] text-dim py-2">
                      {t(lang, 'در حال سنجش پینگ روترها...', 'Probing DEX routers...')}
                    </div>
                  )}
                </div>
              </div>

              {/* 4. AI Engine & Incident Counters */}
              <div className="surface-soft rounded-2xl p-3.5 border hairline space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-main inline-flex items-center gap-1.5">
                    <Cpu className="w-4 h-4 text-amber-500" />
                    {t(lang, 'موتور AI و خطاها', 'AI & Incidents')}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[9.5px] font-black bg-violet-500/18 text-violet-600 dark:text-violet-300">
                    DUAL AI
                  </span>
                </div>
                <div className="space-y-1 text-[11px] text-sub">
                  <div className="truncate font-bold text-main">
                    {systemDiag?.ai.activeModelLabel || 'Dollarino Dual Technical + Quant AI'}
                  </div>
                  <div className="flex items-center justify-between num pt-1">
                    <span>{t(lang, 'خطاهای ثبت‌شده:', 'Errors:')}</span>
                    <strong className={(systemDiag?.incidents.errorCount ?? 0) > 0 ? 'text-rose-500' : 'text-jade'}>
                      {systemDiag?.incidents.errorCount ?? events.filter((e) => e.level === 'danger').length}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between num">
                    <span>{t(lang, 'هشدارها:', 'Warnings:')}</span>
                    <strong className="text-amber-500">
                      {systemDiag?.incidents.warnCount ?? events.filter((e) => e.level === 'warn').length}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between num">
                    <span>{t(lang, 'تهدیدات مسدودشده:', 'Blocked Threats:')}</span>
                    <strong className="text-main">{systemDiag?.database.threatsStoredCount ?? 0}</strong>
                  </div>
                </div>
              </div>
            </div>

            {/* Detailed Router Probe Table + Emergency Kill Switch Strip */}
            {systemDiag && systemDiag.routers.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-1">
                {systemDiag.routers.map((r) => (
                  <div
                    key={r.id}
                    className={`rounded-2xl p-3 border flex items-center justify-between gap-2 ${
                      r.status === 'online'
                        ? 'bg-emerald-500/6 border-emerald-500/25'
                        : r.status === 'degraded'
                          ? 'bg-amber-500/8 border-amber-500/30'
                          : 'bg-rose-500/8 border-rose-500/30'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-black text-main truncate">{r.name}</div>
                      <div className="text-[10px] text-dim truncate">{r.chainScope} · {r.detail}</div>
                    </div>
                    <span
                      className={`text-[10px] font-black px-2 py-0.5 rounded-full shrink-0 ${
                        r.status === 'online'
                          ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                          : r.status === 'degraded'
                            ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                            : 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {r.status === 'online' ? t(lang, 'سالم', 'OK') : r.status === 'degraded' ? t(lang, 'کند', 'SLOW') : t(lang, 'قطع', 'DOWN')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* REAL LIVE ACCOUNT AUTO-TRADING READINESS & DEX ROUTER DIAGNOSTICS */}
          <section className="panel rounded-[26px] p-4 sm:p-5 border border-emerald-500/35 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className={`w-10 h-10 rounded-2xl grid place-items-center shrink-0 border ${
                    liveReadiness?.autoTradeReady
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500'
                      : 'bg-amber-500/15 border-amber-500/40 text-amber-500'
                  }`}
                >
                  <Activity className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-black text-sm sm:text-base text-main">
                      {t(lang, 'وضعیت اجرای واقعی (Live Execution Gates & Signer)', 'Live Execution Gates & Signer Readiness')}
                    </h2>
                    {liveReadiness && (
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                          liveReadiness.autoTradeReady
                            ? 'bg-emerald-500/18 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/18 text-amber-800 dark:text-amber-300'
                        }`}
                      >
                        {liveReadiness.autoTradeReady
                          ? t(lang, 'آماده اتوترید واقعی ۲۴/۷', 'LIVE AUTO-TRADE READY')
                          : t(lang, `${liveReadiness.blockersFa.length} مورد نیاز به تکمیل`, `${liveReadiness.blockersEn.length} check(s) pending`)}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-dim mt-0.5">
                    {t(
                      lang,
                      'بررسی ۵ گیت امنیتی اتصال کیف‌پول واقعی، کلید نشست، روترهای سولانا/EVM و وضعیت کلید اضطراری.',
                      '5-gate verification of real wallet, session key, Solana/EVM routers & kill-switch state.'
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onKillSwitch}
                className="btn-danger px-3.5 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                {t(lang, 'توقف اضطراری سیستم', 'Kill Switch')}
              </button>
            </div>

            {liveReadiness && (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                  {[
                    {
                      k: t(lang, 'کیف‌پول واقعی', 'Real Wallet'),
                      ok: liveReadiness.isRealWallet,
                      v: liveReadiness.isRealWallet ? liveReadiness.walletFamily.toUpperCase() : t(lang, 'دمو', 'Demo'),
                    },
                    {
                      k: t(lang, 'حالت اجرا', 'Mode'),
                      ok: liveReadiness.executionMode === 'live_vault',
                      v: liveReadiness.executionMode === 'live_vault' ? 'LIVE VAULT' : 'PAPER',
                    },
                    {
                      k: t(lang, 'ربات و Session Key', 'Bot & Key'),
                      ok: liveReadiness.autoLoopEnabled && liveReadiness.sessionKeyActive && !liveReadiness.killSwitchEngaged,
                      v: liveReadiness.autoLoopEnabled && liveReadiness.sessionKeyActive ? t(lang, 'فعال ۲۴/۷', 'Active 24/7') : t(lang, 'متوقف', 'Paused'),
                    },
                    {
                      k: 'Solana DEX',
                      ok: liveReadiness.routers.solanaJupiter.ok,
                      v: liveReadiness.routers.solanaJupiter.ok ? `${liveReadiness.routers.solanaJupiter.latencyMs}ms` : 'Offline',
                    },
                    {
                      k: 'EVM DEX',
                      ok: liveReadiness.routers.evmAggregator.ok,
                      v: liveReadiness.routers.evmAggregator.ok ? `${liveReadiness.routers.evmAggregator.latencyMs}ms` : 'Offline',
                    },
                  ].map((item) => (
                    <div
                      key={item.k}
                      className={`rounded-xl p-2.5 border ${
                        item.ok
                          ? 'bg-emerald-500/8 border-emerald-500/30'
                          : 'bg-amber-500/8 border-amber-500/30'
                      }`}
                    >
                      <div className="text-[10px] font-bold text-dim">{item.k}</div>
                      <div
                        className={`text-xs font-black mt-0.5 num inline-flex items-center gap-1 ${
                          item.ok ? 'text-emerald-600 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {item.ok ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                        <span>{item.v}</span>
                      </div>
                    </div>
                  ))}
                </div>

                {liveReadiness.blockersFa.length > 0 && (
                  <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-3 space-y-1 text-[11px] text-amber-800 dark:text-amber-200">
                    {(isFa ? liveReadiness.blockersFa : liveReadiness.blockersEn).map((b, i) => (
                      <div key={i} className="font-bold">
                        • {b}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </section>

          {/* Live System Logs, Errors & Execution Telemetry Console */}
          <section className="console-lab console-grid rounded-[28px] p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-500/20 text-sky-300 grid place-items-center border border-sky-400/30">
                  <Terminal className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-black text-sm sm:text-base text-white flex items-center gap-2">
                    <span>{t(lang, 'لاگ‌ها، خطاها و گزارشات زنده سیستم', 'System Logs, Errors & Live Telemetry')}</span>
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 num">
                      {
                        filteredEvents.filter((ev) => {
                          if (logLevelFilter !== 'all' && ev.level !== logLevelFilter) return false;
                          if (logSearch.trim()) {
                            const q = logSearch.trim().toLowerCase();
                            return ev.title.toLowerCase().includes(q) || ev.detail.toLowerCase().includes(q);
                          }
                          return true;
                        }).length
                      }
                    </span>
                  </h2>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'all' as const, label: t(lang, 'همه', 'All') },
                  { id: 'trades' as const, label: t(lang, 'معاملات', 'Trades') },
                  { id: 'shield' as const, label: t(lang, 'سپر ضداسکم', 'Shield') },
                  { id: 'vault' as const, label: t(lang, 'سرور و AI', 'Server & AI') },
                ].map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCatFilter(c.id)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold transition cursor-pointer ${
                      catFilter === c.id ? 'bg-blue-600 text-white shadow' : 'bg-white/10 text-blue-200 hover:bg-white/15'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Search & Severity Level Filter Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-blue-200/70 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                <input
                  type="text"
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder={t(lang, 'جستجو در عنوان یا جزئیات خطا و لاگ...', 'Filter logs, errors, router messages...')}
                  className="w-full h-9 ps-9 pe-3 rounded-xl bg-white/8 border border-white/15 text-xs text-white placeholder:text-blue-200/50 outline-none focus:border-sky-400/60"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'all', label: t(lang, 'همه سطوح', 'All Levels') },
                    { id: 'danger', label: t(lang, 'خطاها', 'Errors') },
                    { id: 'warn', label: t(lang, 'هشدارها', 'Warnings') },
                    { id: 'success', label: t(lang, 'موفق', 'Success') },
                    { id: 'info', label: t(lang, 'اطلاع', 'Info') },
                  ] as const
                ).map((lv) => (
                  <button
                    key={lv.id}
                    type="button"
                    onClick={() => setLogLevelFilter(lv.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-[10.5px] font-black transition cursor-pointer ${
                      logLevelFilter === lv.id
                        ? lv.id === 'danger'
                          ? 'bg-rose-600 text-white'
                          : lv.id === 'warn'
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-sky-500 text-slate-950'
                        : 'bg-white/8 text-blue-200/80 hover:bg-white/15'
                    }`}
                  >
                    {lv.label}
                  </button>
                ))}
              </div>
            </div>

            {(() => {
              const displayedLogs = filteredEvents.filter((ev) => {
                if (logLevelFilter !== 'all' && ev.level !== logLevelFilter) return false;
                if (logSearch.trim()) {
                  const q = logSearch.trim().toLowerCase();
                  return ev.title.toLowerCase().includes(q) || ev.detail.toLowerCase().includes(q);
                }
                return true;
              });
              if (displayedLogs.length === 0) {
                return (
                  <div className="text-center py-8 ios-glass-stat rounded-2xl text-xs text-blue-200/75">
                    <Terminal className="w-8 h-8 mx-auto mb-2 opacity-60" />
                    {t(lang, 'هیچ لاگ یا خطایی مطابق فیلتر انتخابی یافت نشد.', 'No system logs or errors match your current filter.')}
                  </div>
                );
              }
              return (
                <div className="space-y-2 max-h-[420px] overflow-y-auto pe-1">
                  {displayedLogs.map((ev) => (
                    <div
                      key={ev.id}
                      className={`rounded-2xl border p-3 flex flex-wrap items-start justify-between gap-2 ${
                        ev.level === 'success'
                          ? 'border-emerald-400/30 bg-emerald-500/10'
                          : ev.level === 'warn'
                            ? 'border-amber-400/30 bg-amber-500/10'
                            : ev.level === 'danger'
                              ? 'border-rose-400/40 bg-rose-500/14'
                              : 'border-white/10 bg-white/5'
                      }`}
                    >
                      <div className="space-y-0.5 min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-[9px] font-mono font-black uppercase px-1.5 py-0.5 rounded ${
                              ev.level === 'danger'
                                ? 'bg-rose-500 text-white'
                                : ev.level === 'warn'
                                  ? 'bg-amber-400 text-slate-950'
                                  : ev.level === 'success'
                                    ? 'bg-emerald-400 text-slate-950'
                                    : 'bg-sky-400/30 text-sky-200'
                            }`}
                          >
                            {ev.level === 'danger' ? 'ERROR' : ev.level.toUpperCase()}
                          </span>
                          <span className="font-extrabold text-xs text-white">{ev.title}</span>
                        </div>
                        <p className="text-[11px] text-blue-100/80 leading-relaxed">{ev.detail}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 text-[10px] num">
                        {ev.pnlUsd !== undefined && (
                          <span
                            className={`font-black px-2 py-0.5 rounded-md ${
                              ev.pnlUsd >= 0 ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                            }`}
                          >
                            {fmtSignedUsd(ev.pnlUsd)}
                          </span>
                        )}
                        <span className="text-blue-200/75 whitespace-nowrap">
                          {fmtFullDateTime(ev.createdAt, !isFa)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}
          </section>
        </div>
      )}
    </div>
  );
}
