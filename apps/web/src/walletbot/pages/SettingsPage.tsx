import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Award,
  Bell,
  BellRing,
  Bot,
  Check,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Download,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Loader2,
  Moon,
  PauseCircle,
  PlayCircle,
  Power,
  QrCode,
  Radar,
  RotateCcw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  TrendingUp,
  Upload,
  Users,
  Wallet,
  Zap,
} from 'lucide-react';
import type {
  AiCompoundRiskProfile,
  AiCouncilDecision,
  BotEvent,
  ChainId,
  CompoundEngineConfig,
  CompoundStrategyState,
  CopyPosition,
  CopyRule,
  WalletExecutionMode,
  ExitMode,
  RadarBotSettings,
  SmartTrader,
  WalletGuardrails,
  WalletSessionState,
} from '@dollarino/core';
import { createDefaultCompoundStrategy } from '@dollarino/core';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import { api, isDemoWalletAddress, type StatsResetScope } from '../lib/api';
import { fmtFullDateTime, fmtSignedUsd, fmtUsd, shortAddr } from '../lib/format';
import { usePwaInstall } from '../lib/usePwaInstall';
import {
  getWebNotificationPermission,
  isSiteNotificationsEnabled,
  requestSiteNotificationPermission,
  sendSiteNotification,
  setSiteNotificationsEnabled,
} from '../lib/notifications';
import { ChainLogo, WalletLogo } from '../components/BrandLogos';
import { IosSwitch } from '../components/IosSwitch';
import { SmoothSlider } from '../components/SmoothSlider';
import { useToman } from '../components/TomanContext';
import { MultiAiCouncilPanel } from '../components/MultiAiCouncilPanel';
import { AiCouncilVerdictCard } from '../components/AiCouncilVerdictCard';
import { ProfitCardStudio } from '../components/ProfitCardStudio';

export type SettingsSectionId =
  | 'root'
  | 'accounts'
  | 'ai_council'
  | 'copy_trade'
  | 'dex_radar'
  | 'compound_ai'
  | 'profit_card'
  | 'risk_security'
  | 'appearance_pwa';

const ALL_RADAR_CHAINS: Array<{ id: ChainId; labelFa: string; labelEn: string }> = [
  { id: 'solana', labelFa: 'سولانا', labelEn: 'Solana' },
  { id: 'ethereum', labelFa: 'اتریوم', labelEn: 'Ethereum' },
  { id: 'tron', labelFa: 'ترون', labelEn: 'Tron' },
  { id: 'bsc', labelFa: 'بایننس (BNB)', labelEn: 'BNB Chain' },
  { id: 'base', labelFa: 'Base', labelEn: 'Base' },
  { id: 'arbitrum', labelFa: 'Arbitrum', labelEn: 'Arbitrum' },
];

export function SettingsPage({
  lang,
  dark,
  hideBalances,
  canManageAi = false,
  session,
  rules,
  positions,
  traders = [],
  events,
  initialSection = 'root',
  onConsumeInitialSection,
  onToggleTheme,
  onToggleLang,
  onToggleHideBalances,
  onUpdateMode,
  onBulkSetRulesStatus,
  onEditCopyRule,
  onNavigateToTraders,
  onKillSwitch,
  onOpenConnect,
  onOpenVerifyCard,
  onOpenPublicVerify,
  onExportBackup,
  onImportBackup,
  onSessionPatched,
  onRefreshState,
  onNotify,
  onOpenBotConsent,
  aiEngineLabel,
  authSlot,
}: {
  lang: Lang;
  dark: boolean;
  hideBalances: boolean;
  canManageAi?: boolean;
  session: WalletSessionState;
  rules: CopyRule[];
  positions: CopyPosition[];
  traders?: SmartTrader[];
  events: BotEvent[];
  initialSection?: SettingsSectionId;
  onConsumeInitialSection?: () => void;
  onToggleTheme: () => void;
  onToggleLang: () => void;
  onToggleHideBalances: () => void;
  onUpdateMode: (
    patch: {
      executionMode?: WalletExecutionMode;
      autoLoopEnabled?: boolean;
      sessionKeyActive?: boolean;
    } & Partial<WalletGuardrails>
  ) => Promise<void>;
  onBulkSetRulesStatus?: (status: 'active' | 'paused') => Promise<void>;
  onEditCopyRule?: (rule: CopyRule) => void;
  onNavigateToTraders?: () => void;
  onKillSwitch: () => void;
  onOpenConnect: () => void;
  onOpenVerifyCard?: () => void;
  onOpenPublicVerify?: (code?: string) => void;
  onExportBackup?: () => void;
  onImportBackup?: (rawJson: string) => Promise<void>;
  onSessionPatched?: (patch: WalletSessionState | Partial<WalletSessionState>) => void;
  onRefreshState: () => Promise<void>;
  onNotify: (msg: string, level?: 'success' | 'warn' | 'danger' | 'info') => void;
  onOpenBotConsent?: () => void;
  aiEngineLabel?: string;
  authSlot?: ReactNode;
}) {
  const isFa = lang === 'fa';
  const { showToman, toggleToman } = useToman();
  const { canPrompt, isInstalled, isIos, promptInstall } = usePwaInstall();

  const [section, setSection] = useState<SettingsSectionId>(initialSection);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Active Multi-AI Council count badge for Settings Root
  const [activeAiAgentsCount, setActiveAiAgentsCount] = useState<number>(0);
  useEffect(() => {
    void api
      .getAiAgents()
      .then((res) => setActiveAiAgentsCount(res.activeRealAgentsCount || 0))
      .catch(() => {});
  }, [section]);

  // Dirty-state & serialized content-hash guards — PERMANENTLY prevents 12s background polls from resetting user drafts/toggles!
  const demoDirtyRef = useRef(false);
  const copyDirtyRef = useRef(false);
  const radarDirtyRef = useRef(false);
  const csDirtyRef = useRef(false);
  const lastDemoHashRef = useRef('');
  const lastCopyHashRef = useRef('');
  const lastRadarHashRef = useRef('');
  const lastCsHashRef = useRef('');

  useEffect(() => {
    if (initialSection && initialSection !== 'root') {
      setSection(initialSection);
      onConsumeInitialSection?.();
    }
  }, [initialSection, onConsumeInitialSection]);

  // 1) Custom Demo Balance State (poll-safe!)
  const [demoMain, setDemoMain] = useState(String(session.mainWalletBalanceUsd));
  const [demoCopy, setDemoCopy] = useState(String(session.copyVaultBalanceUsd));
  const [demoRadar, setDemoRadar] = useState(String(session.radarVaultBalanceUsd));
  const [savingDemo, setSavingDemo] = useState(false);

  useEffect(() => {
    const hash = `${session.mainWalletBalanceUsd}|${session.copyVaultBalanceUsd}|${session.radarVaultBalanceUsd}`;
    if (!demoDirtyRef.current && hash !== lastDemoHashRef.current) {
      lastDemoHashRef.current = hash;
      setDemoMain(String(session.mainWalletBalanceUsd));
      setDemoCopy(String(session.copyVaultBalanceUsd));
      setDemoRadar(String(session.radarVaultBalanceUsd));
    }
  }, [session.mainWalletBalanceUsd, session.copyVaultBalanceUsd, session.radarVaultBalanceUsd]);

  // 2) Copy-Trade & Guardrails State (poll-safe!)
  const [exitMode, setExitMode] = useState<ExitMode>(session.defaultExitMode || 'hybrid');
  const [aiConsensus, setAiConsensus] = useState<boolean>(session.aiConsensusScaleInEnabled !== false);
  const [maxMult, setMaxMult] = useState<number>(session.maxConsensusMultiplier ?? 1.8);
  const [slippage, setSlippage] = useState<number>(session.defaultSlippagePct ?? 1.5);
  const [maxChase, setMaxChase] = useState<number>(session.maxEntryChasePct1h ?? 45);
  const [cooldownMin, setCooldownMin] = useState<number>(session.postSlCooldownMinutes ?? 20);
  const [dailyLoss, setDailyLoss] = useState<number>(session.dailyLossLimitUsd ?? 50);
  const [savingCopy, setSavingCopy] = useState(false);

  useEffect(() => {
    const hash = JSON.stringify([
      session.defaultExitMode,
      session.aiConsensusScaleInEnabled,
      session.maxConsensusMultiplier,
      session.defaultSlippagePct,
      session.maxEntryChasePct1h,
      session.postSlCooldownMinutes,
      session.dailyLossLimitUsd,
    ]);
    if (!copyDirtyRef.current && hash !== lastCopyHashRef.current) {
      lastCopyHashRef.current = hash;
      if (session.defaultExitMode) setExitMode(session.defaultExitMode);
      setAiConsensus(session.aiConsensusScaleInEnabled !== false);
      if (session.maxConsensusMultiplier !== undefined) setMaxMult(session.maxConsensusMultiplier);
      if (session.defaultSlippagePct !== undefined) setSlippage(session.defaultSlippagePct);
      if (session.maxEntryChasePct1h !== undefined) setMaxChase(session.maxEntryChasePct1h);
      if (session.postSlCooldownMinutes !== undefined) setCooldownMin(session.postSlCooldownMinutes);
      if (session.dailyLossLimitUsd !== undefined) setDailyLoss(session.dailyLossLimitUsd);
    }
  }, [
    session.defaultExitMode,
    session.aiConsensusScaleInEnabled,
    session.maxConsensusMultiplier,
    session.defaultSlippagePct,
    session.maxEntryChasePct1h,
    session.postSlCooldownMinutes,
    session.dailyLossLimitUsd,
  ]);

  // 3) DEX Radar State (poll-safe!)
  const [radarCfg, setRadarCfg] = useState<RadarBotSettings>(
    session.radarSettings || {
      enabled: true,
      chains: ['solana', 'ethereum', 'tron', 'bsc'],
      minLiquidityUsd: 15_000,
      minSafetyScore: 60,
      autoRefreshEnabled: false,
      quickScalpDefaultUsd: 10,
      hideHighRisk: true,
    }
  );
  const [savingRadar, setSavingRadar] = useState(false);

  // 4) Inline Compound Strategy + Balance-Aware Real AI Optimizer State (poll-safe!)
  const [cs, setCs] = useState<CompoundStrategyState>(
    () => session.compoundStrategy || createDefaultCompoundStrategy(50)
  );
  const [compoundEngineTab, setCompoundEngineTab] = useState<'copy' | 'radar'>('copy');
  const [savingCs, setSavingCs] = useState(false);
  const [aiOptBusy, setAiOptBusy] = useState(false);
  const [useBalanceManagement, setUseBalanceManagement] = useState(true);
  const [compoundAiDecision, setCompoundAiDecision] = useState<AiCouncilDecision | null>(null);
  const [pwaNotice, setPwaNotice] = useState<string | null>(null);
  const [resettingDemo, setResettingDemo] = useState(false);
  const [confirmResetDemo, setConfirmResetDemo] = useState(false);
  const [resettingScope, setResettingScope] = useState<StatsResetScope | null>(null);
  const [confirmResetScope, setConfirmResetScope] = useState<StatsResetScope | null>(null);

  // Web Notifications state
  const [siteNotifOn, setSiteNotifOn] = useState(() => isSiteNotificationsEnabled());
  const [notifPerm, setNotifPerm] = useState(() => getWebNotificationPermission());

  useEffect(() => {
    if (!session.compoundStrategy) return;
    const hash = JSON.stringify(session.compoundStrategy);
    if (!csDirtyRef.current && hash !== lastCsHashRef.current) {
      lastCsHashRef.current = hash;
      setCs(session.compoundStrategy);
    }
  }, [session.compoundStrategy]);

  useEffect(() => {
    if (!session.radarSettings) return;
    const hash = JSON.stringify(session.radarSettings);
    if (!radarDirtyRef.current && hash !== lastRadarHashRef.current) {
      lastRadarHashRef.current = hash;
      setRadarCfg(session.radarSettings);
    }
  }, [session.radarSettings]);

  const activeRulesCount = rules.filter((r) => r.status === 'active').length;
  const openPosCount = positions.filter((p) => p.status === 'open').length;
  const ChevronDir = isFa ? ChevronLeft : ChevronRight;
  const totalPortfolioUsd =
    (session.mainWalletBalanceUsd || 0) + (session.copyVaultBalanceUsd || 0) + (session.radarVaultBalanceUsd || 0);

  // Handlers
  const handleSaveDemoBalance = async () => {
    setSavingDemo(true);
    try {
      const res = await api.setDemoBalance({
        mainWalletBalanceUsd: Math.max(0, Number(demoMain) || 0),
        copyVaultBalanceUsd: Math.max(0, Number(demoCopy) || 0),
        radarVaultBalanceUsd: Math.max(0, Number(demoRadar) || 0),
      });
      demoDirtyRef.current = false;
      if (res.session) {
        lastDemoHashRef.current = `${res.session.mainWalletBalanceUsd}|${res.session.copyVaultBalanceUsd}|${res.session.radarVaultBalanceUsd}`;
        onSessionPatched?.(res.session);
      }
      await onRefreshState();
      onNotify(t(lang, 'موجودی کیف‌پول دمو دقیقاً طبق مبلغ شما تنظیم شد ✓', 'Demo Wallet balance updated ✓'), 'success');
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Failed', 'danger');
    } finally {
      setSavingDemo(false);
    }
  };

  const handleResetDemoWallet = async () => {
    setResettingDemo(true);
    try {
      const res = await api.resetDemoWallet(1000);
      demoDirtyRef.current = false;
      setConfirmResetDemo(false);
      if (res.session) {
        setDemoMain(String(res.session.mainWalletBalanceUsd ?? 1000));
        setDemoCopy(String(res.session.copyVaultBalanceUsd ?? 100));
        setDemoRadar(String(res.session.radarVaultBalanceUsd ?? 50));
        lastDemoHashRef.current = `${res.session.mainWalletBalanceUsd}|${res.session.copyVaultBalanceUsd}|${res.session.radarVaultBalanceUsd}`;
        onSessionPatched?.(res.session);
      }
      await onRefreshState();
      onNotify(
        t(
          lang,
          'کیف‌پول دمو کاملاً به حالت روز اول ($1,000 + $200 خزانه، بدون تاریخچه) بازنشانی شد ✓',
          'Demo Wallet factory-reset to Day-1 ($1,000 + $200 vaults, zero history) ✓'
        ),
        'success'
      );
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Reset failed', 'danger');
    } finally {
      setResettingDemo(false);
    }
  };

  const handleResetWalletStats = async (scope: StatsResetScope) => {
    setResettingScope(scope);
    try {
      const res = await api.resetWalletStats(scope);
      setConfirmResetScope(null);
      if (res.session) {
        onSessionPatched?.(res.session);
      }
      await onRefreshState();
      const scopeLabels: Record<StatsResetScope, { fa: string; en: string }> = {
        all: { fa: 'همه آمار معاملات و بخش‌ها', en: 'All trading stats & logs' },
        positions: { fa: 'آمار معاملات و پوزیشن‌ها', en: 'Positions & PnL stats' },
        events: { fa: 'گزارش‌ها و لاگ ربات‌ها', en: 'Bot activity logs' },
        compound: { fa: 'آمار سود مرکب', en: 'Compound engine stats' },
        journal: { fa: 'ژورنال معاملاتی', en: 'Trading journal' },
        profit_cards: { fa: 'کارت‌های سود و گواهینامه‌ها', en: 'Profit cards' },
        security_logs: { fa: 'گزارش‌های ضداسکم و امنیت', en: 'Anti-scam & security logs' },
      };
      const lbl = scopeLabels[scope];
      onNotify(
        t(lang, `آمار ${lbl.fa} با موفقیت صفر شد ✓`, `${lbl.en} cleared ✓`),
        'success'
      );
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Stats reset failed', 'danger');
    } finally {
      setResettingScope(null);
    }
  };

  const handleSaveCopySettings = async (patchOverride?: Partial<WalletGuardrails>, silentToast = false) => {
    setSavingCopy(true);
    try {
      const payload: Partial<WalletGuardrails> = patchOverride || {
        defaultExitMode: exitMode,
        aiConsensusScaleInEnabled: aiConsensus,
        maxConsensusMultiplier: maxMult,
        duplicateTokenPolicy: 'merge_capped',
        defaultSlippagePct: slippage,
        maxEntryChasePct1h: maxChase,
        postSlCooldownMinutes: cooldownMin,
        dailyLossLimitUsd: dailyLoss,
      };
      await onUpdateMode(payload);
      if (!patchOverride) copyDirtyRef.current = false;
      if (!silentToast) {
        onNotify(t(lang, 'تنظیمات استراتژی کپی‌ترید ذخیره شد ✓', 'Copy-Trade strategy saved ✓'), 'success');
      }
    } finally {
      setSavingCopy(false);
    }
  };

  const handleSaveRadar = async (patch?: Partial<RadarBotSettings>, silentToast = false) => {
    const next = patch ? { ...radarCfg, ...patch } : radarCfg;
    setRadarCfg(next);
    lastRadarHashRef.current = JSON.stringify(next);
    onSessionPatched?.({ radarSettings: next });
    setSavingRadar(true);
    try {
      const res = await api.updateRadarSettings(next);
      radarDirtyRef.current = false;
      if (res.radarSettings) {
        setRadarCfg(res.radarSettings);
        lastRadarHashRef.current = JSON.stringify(res.radarSettings);
      }
      if (res.session) onSessionPatched?.(res.session);
      if (!silentToast) {
        onNotify(t(lang, 'تنظیمات رادار دکس ذخیره شد ✓', 'DEX Radar settings saved ✓'), 'success');
      }
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Failed', 'danger');
    } finally {
      setSavingRadar(false);
    }
  };

  const normalizeEngineCfg = (cfg: Partial<CompoundEngineConfig> | undefined, isRadar: boolean): CompoundEngineConfig => {
    const allocated = Math.max(1, Number(cfg?.allocatedCapitalUsd ?? 50));
    const active = Math.max(1, Math.min(allocated, Number(cfg?.activeTradeStakeUsd ?? (isRadar ? 8 : 10))));
    const reserve = Math.max(0, Number((allocated - active).toFixed(2)));
    const reinvest = Math.max(0, Math.min(100, Number(cfg?.reinvestToTradePct ?? (isRadar ? 25 : 30))));
    const reservePct = Number((100 - reinvest).toFixed(2));
    return {
      allocatedCapitalUsd: Number((active + reserve).toFixed(2)),
      activeTradeStakeUsd: active,
      reserveBackingUsd: reserve,
      profitLockTriggerPct: Math.max(1, Math.min(100, Number(cfg?.profitLockTriggerPct ?? (isRadar ? 18 : 12)))),
      trailingRetracePct: Math.max(1, Math.min(25, Number(cfg?.trailingRetracePct ?? (isRadar ? 7 : 5)))),
      reinvestToTradePct: reinvest,
      reserveSharePct: reservePct,
    };
  };

  const handleSaveCompound = async (patch?: Partial<CompoundStrategyState>, silentToast = false) => {
    const merged = patch ? { ...cs, ...patch } : cs;
    const nextCopy = normalizeEngineCfg(
      merged.copyTradeConfig ?? {
        allocatedCapitalUsd: merged.allocatedCapitalUsd,
        activeTradeStakeUsd: merged.activeTradeStakeUsd,
        reserveBackingUsd: merged.reserveBackingUsd,
        profitLockTriggerPct: merged.profitLockTriggerPct,
        trailingRetracePct: merged.trailingRetracePct,
        reinvestToTradePct: merged.reinvestToTradePct,
        reserveSharePct: merged.reserveSharePct,
      },
      false
    );
    const nextRadar = normalizeEngineCfg(merged.dexRadarConfig, true);
    const nextLocal: CompoundStrategyState = {
      ...merged,
      copyTradeConfig: nextCopy,
      dexRadarConfig: nextRadar,
      allocatedCapitalUsd: nextCopy.allocatedCapitalUsd,
      activeTradeStakeUsd: nextCopy.activeTradeStakeUsd,
      reserveBackingUsd: nextCopy.reserveBackingUsd,
      profitLockTriggerPct: nextCopy.profitLockTriggerPct,
      trailingRetracePct: nextCopy.trailingRetracePct,
      reinvestToTradePct: nextCopy.reinvestToTradePct,
      reserveSharePct: nextCopy.reserveSharePct,
    };
    setCs(nextLocal);
    lastCsHashRef.current = JSON.stringify(nextLocal);
    onSessionPatched?.({ compoundStrategy: nextLocal });
    setSavingCs(true);
    try {
      const res = await api.updateCompoundStrategy(nextLocal);
      csDirtyRef.current = false;
      setCs(res.strategy);
      lastCsHashRef.current = JSON.stringify(res.strategy);
      if (res.session) onSessionPatched?.(res.session);
      if (!silentToast) {
        onNotify(t(lang, 'تنظیمات سود مرکب ذخیره شد ✓', 'Compound strategy saved ✓'), 'success');
      }
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Failed', 'danger');
    } finally {
      setSavingCs(false);
    }
  };

  const handleAiOptimizeCompound = async (profile?: AiCompoundRiskProfile) => {
    setAiOptBusy(true);
    try {
      const res = await api.aiOptimizeCompoundStrategy({
        riskProfile: profile || cs.aiRiskProfile,
        apply: true,
        useBalanceManagement,
      });
      csDirtyRef.current = false;
      setCs(res.strategy);
      lastCsHashRef.current = JSON.stringify(res.strategy);
      if (res.session) onSessionPatched?.(res.session);
      if (res.councilDecision) setCompoundAiDecision(res.councilDecision);
      onNotify(
        res.executionSource === 'algorithmic_fallback'
          ? t(
              lang,
              'موتور الگوریتمی تنظیمات استراتژی سود مرکب را بر اساس موجودی تنظیم کرد (برای شورای AI واقعی، از پنل ادمین مدل متصل کنید)',
              'Algorithmic optimizer applied balance-aware Compound settings (Admin can connect real AI Council models)'
            )
          : t(
              lang,
              'شورای هوش مصنوعی واقعی تنظیمات سود مرکب را بر اساس موجودی بهینه و اعمال کرد ✓',
              'Real Multi-AI Council optimized & applied balance-aware Compound settings ✓'
            ),
        res.executionSource === 'algorithmic_fallback' ? 'info' : 'success'
      );
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Failed', 'danger');
    } finally {
      setAiOptBusy(false);
    }
  };

  const handleToggleWebNotifications = async (next: boolean) => {
    if (next) {
      const res = await requestSiteNotificationPermission();
      setNotifPerm(res.permission);
      if (res.permission === 'granted') {
        setSiteNotificationsEnabled(true);
        setSiteNotifOn(true);
        await sendSiteNotification({
          title: t(lang, 'نوتفیکیشن دلارینو ولت فعال شد ✓', 'Dollarino Wallet Notifications Enabled ✓'),
          body: t(
            lang,
            'از این پس هشدارهای معاملات، سود مرکب و سپر ضداسکم مستقیماً ارسال می‌شوند.',
            'Live trade, compound profit-lock & anti-scam alerts are now active.'
          ),
        });
        onNotify(t(lang, 'نوتفیکیشن سایت و مرورگر فعال شد ✓', 'Browser & Site Notifications enabled ✓'), 'success');
      } else {
        setSiteNotificationsEnabled(false);
        setSiteNotifOn(false);
        onNotify(
          t(lang, 'مرورگر مجوز نوتفیکیشن را مسدود کرده است — از تنظیمات سایت مرورگر اجازه دهید.', 'Browser blocked notifications — enable permission in browser site settings.'),
          'warn'
        );
      }
    } else {
      setSiteNotificationsEnabled(false);
      setSiteNotifOn(false);
      onNotify(t(lang, 'نوتفیکیشن مرورگر خاموش شد.', 'Browser notifications turned off.'), 'info');
    }
  };

  const handleInstallPwa = async () => {
    const res = await promptInstall();
    if (res === 'accepted') {
      setPwaNotice(t(lang, 'دلارینو ولت با موفقیت به عنوان اپلیکیشن نصب شد ✓', 'Dollarino Wallet installed as PWA ✓'));
    } else if (res === 'manual_ios') {
      setPwaNotice(
        t(
          lang,
          'در آیفون (Safari): دکمه Share پایین صفحه را بزنید و گزینه «Add to Home Screen» (افزودن به صفحه اصلی) را انتخاب کنید.',
          'On iOS Safari: Tap the Share button below and choose "Add to Home Screen".'
        )
      );
    } else if (res === 'unavailable') {
      setPwaNotice(
        t(
          lang,
          'از منوی سه‌نقطه مرورگر کروم یا اج، گزینه «Install App / افزودن به صفحه اصلی» را بزنید تا آیکون اپلیکیشن روی صفحه گوشی شما نصب شود.',
          'Open your browser menu and choose "Install App" / "Add to Home Screen".'
        )
      );
    }
  };

  // Sub-page Back Header (Telegram-style!)
  const SubHeader = ({ title, subtitle }: { title: string; subtitle?: string }) => (
    <div className="flex items-center justify-between gap-2 pb-1">
      <button
        type="button"
        onClick={() => setSection('root')}
        className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl surface-soft border hairline text-xs font-black text-main hover:border-[var(--line-strong)] transition"
      >
        <ArrowRight className={`w-4 h-4 ${isFa ? '' : 'rotate-180'}`} />
        <span>{t(lang, 'تنظیمات', 'Settings')}</span>
      </button>
      <div className="text-end min-w-0">
        <h2 className="text-sm sm:text-base font-black text-main truncate">{title}</h2>
        {subtitle && <div className="text-[10.5px] text-dim truncate">{subtitle}</div>}
      </div>
    </div>
  );

  // ==================== ROOT TELEGRAM-STYLE SETTINGS MENU ====================
  if (section === 'root') {
    const compoundActiveCount = (cs.enabledOnCopyTrade ? 1 : 0) + (cs.enabledOnDexRadar ? 1 : 0);
    return (
      <div className="max-w-4xl mx-auto space-y-4">
        {/* Telegram-Style Account Profile Banner */}
        <div className="tg-group p-4 sm:p-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative shrink-0">
              <WalletLogo wallet="universal" size={50} className="rounded-2xl shadow-md" />
              <span
                className={`absolute -bottom-0.5 -end-0.5 w-3.5 h-3.5 rounded-full border-2 border-[var(--panel)] ${
                  session.executionMode === 'live_vault' ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-sm sm:text-base font-black text-main">
                  {session.executionMode === 'live_vault'
                    ? t(lang, 'حساب واقعی متصل', 'Connected Real Account')
                    : t(lang, 'حساب دمو (قابل تنظیم)', 'Demo Account (Custom)')}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[9.5px] font-black ${
                    session.executionMode === 'live_vault'
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {session.executionMode === 'live_vault' ? 'LIVE' : 'DEMO'}
                </span>
              </div>
              <div className="text-[11px] font-mono text-dim mt-0.5 truncate">{shortAddr(session.walletAddress)}</div>
              <div className="text-xs font-black num text-main mt-0.5">
                {hideBalances ? '•••••' : fmtUsd(session.mainWalletBalanceUsd + session.vaultBalanceUsd, 2)}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenConnect}
            className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-black whitespace-nowrap shrink-0"
          >
            {t(lang, 'مدیریت ولت', 'Wallets')}
          </button>
        </div>

        {authSlot}

        {/* GROUP 1: ACCOUNTS & WALLET */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-extrabold text-dim px-2">
            {t(lang, 'حساب‌ها و کیف‌پول', 'Accounts & Wallet')}
          </div>
          <div className="tg-group">
            <button type="button" data-testid="settings-row-accounts" onClick={() => setSection('accounts')} className="tg-row">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-blue-600 text-white grid place-items-center shrink-0">
                  <Wallet className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs sm:text-[13px] font-black text-main">
                    {t(lang, 'حساب‌ها، موجودی دمو و بازنشانی کیف‌پول', 'Accounts, Demo Balance & Reset')}
                  </div>
                  <div className="text-[11px] text-dim truncate">
                    {t(
                      lang,
                      `موجودی دمو: ${fmtUsd(session.mainWalletBalanceUsd, 0)} · دسترسی خودکار: ${session.autoTradePermission?.authorized ? 'فعال' : 'غیرفعال'}`,
                      `Demo: ${fmtUsd(session.mainWalletBalanceUsd, 0)} · Auto-Trade: ${session.autoTradePermission?.authorized ? 'ON' : 'OFF'}`
                    )}
                  </div>
                </div>
              </div>
              <ChevronDir className="w-4 h-4 text-dim shrink-0" />
            </button>
          </div>
        </div>

        {/* GROUP 2: TRADING BOTS & STRATEGIES (WITH INLINE MASTER SWITCHES!) */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-extrabold text-dim px-2">
            {t(lang, 'بخش‌های ربات، هوش مصنوعی و استراتژی‌ها', 'Multi-AI Council, Bot Engines & Strategies')}
          </div>
          <div className="tg-group">
            {/* Active Bot Engine & Rules Status Row */}
            <div className="tg-row">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <span
                  className={`w-9 h-9 rounded-xl text-white grid place-items-center shrink-0 ${
                    session.autoLoopEnabled ? 'bg-emerald-600' : 'bg-amber-600'
                  }`}
                >
                  <Cpu className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs sm:text-[13px] font-black text-main">
                      {t(lang, 'موتور فعال ربات و تایید قوانین', 'Active Bot Engine & Rules Consent')}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[9px] font-black ${
                        session.botTermsAccepted
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {session.botTermsAccepted
                        ? t(lang, 'قوانین تایید شده ✓', 'Rules Accepted ✓')
                        : t(lang, 'نیازمند تایید قوانین', 'Consent Required')}
                    </span>
                  </div>
                  <div className="text-[11px] text-dim truncate">
                    {t(
                      lang,
                      `موتورها: ${[
                        (session.activeTradingEngines?.copyTrade ?? true) ? 'کپی‌ترید' : null,
                        (session.activeTradingEngines?.dexRadar ?? radarCfg.enabled) ? 'رادار دکس' : null,
                        (session.activeTradingEngines?.compound ?? compoundActiveCount > 0) ? 'سود مرکب' : null,
                      ].filter(Boolean).join(' + ') || 'هیچ'} · AI: ${aiEngineLabel || 'کوانت داخلی'}`,
                      `Engines: ${[
                        (session.activeTradingEngines?.copyTrade ?? true) ? 'Copy-Trade' : null,
                        (session.activeTradingEngines?.dexRadar ?? radarCfg.enabled) ? 'DEX Radar' : null,
                        (session.activeTradingEngines?.compound ?? compoundActiveCount > 0) ? 'Compound' : null,
                      ].filter(Boolean).join(' + ') || 'None'} · AI: ${aiEngineLabel || 'Built-in Quant'}`
                    )}
                  </div>
                </div>
              </div>
              {onOpenBotConsent && (
                <button
                  type="button"
                  onClick={onOpenBotConsent}
                  className="px-2.5 py-1.5 rounded-xl bg-blue-600/15 hover:bg-blue-600/25 border border-blue-500/35 text-blue-600 dark:text-sky-300 text-[10.5px] font-black inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <Scale className="w-3.5 h-3.5" />
                  {t(lang, 'انتخاب موتور / قوانین', 'Engine & Rules')}
                </button>
              )}
            </div>

            {/* Multi-AI Parallel Council Row (NEW v3.0.0!) */}
            <button
              type="button"
              data-testid="settings-row-ai-council"
              onClick={() => setSection('ai_council')}
              className="tg-row"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1 text-start">
                <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-600 to-fuchsia-600 text-white grid place-items-center shrink-0">
                  <Users className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs sm:text-[13px] font-black text-main">
                      {t(lang, 'شورای چند هوش مصنوعی موازی (Multi-AI Council)', 'Multi-AI Parallel Council')}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[9px] font-black ${
                        activeAiAgentsCount > 0 || !canManageAi
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {activeAiAgentsCount > 0
                        ? t(lang, `${activeAiAgentsCount} AI فعال`, `${activeAiAgentsCount} Live AI`)
                        : canManageAi
                        ? t(lang, 'افزودن API', 'Add API')
                        : t(lang, 'مدیریت مرکزی', 'Central AI')}
                    </span>
                  </div>
                  <div className="text-[11px] text-dim truncate">
                    {canManageAi
                      ? t(
                          lang,
                          'اتصال همزمان GPT، کلود، جمینی، دیپ‌سیک + تعریف نقش و پرامپت اختصاصی برای هر مدل',
                          'Connect GPT, Claude, Gemini, DeepSeek in parallel with custom Role & Strategy prompts'
                        )
                      : t(
                          lang,
                          'موتور هوش مصنوعی چندلایه تحت نظارت مدیریت پلتفرم + حافظه اختصاصی حساب شما',
                          'Platform-managed multi-AI council with isolated memory for your account'
                        )}
                  </div>
                </div>
              </div>
              <ChevronDir className="w-4 h-4 text-dim shrink-0" />
            </button>

            {/* Copy-Trade Row */}
            <div className="tg-row">
              <button
                type="button"
                data-testid="settings-row-copy-trade"
                onClick={() => setSection('copy_trade')}
                className="flex items-center gap-3 min-w-0 flex-1 text-start"
              >
                <span className="w-9 h-9 rounded-xl bg-indigo-600 text-white grid place-items-center shrink-0">
                  <Bot className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs sm:text-[13px] font-black text-main">
                    {t(lang, 'ربات کپی‌ترید هوشمند', 'Smart Copy-Trade Bot')}
                  </div>
                  <div className="text-[11px] text-dim truncate">
                    {t(
                      lang,
                      `${activeRulesCount} تریدر فعال · ${exitMode === 'mirror_sell' ? 'تقلید لحظه‌ای' : exitMode === 'custom_tpsl' ? 'TP/SL و تریلینگ' : 'ترکیبی هوشمند'} · اجماع AI`,
                      `${activeRulesCount} active rules · AI Consensus`
                    )}
                  </div>
                </div>
              </button>
              <div className="flex items-center gap-2 shrink-0">
                <IosSwitch
                  checked={session.autoLoopEnabled}
                  accent="emerald"
                  size="sm"
                  ariaLabel="Toggle Copy Bot"
                  onChange={(v) => void onUpdateMode({ autoLoopEnabled: v })}
                />
                <button type="button" onClick={() => setSection('copy_trade')} className="p-1 text-dim">
                  <ChevronDir className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* DEX Radar Row */}
            <div className="tg-row">
              <button
                type="button"
                data-testid="settings-row-dex-radar"
                onClick={() => setSection('dex_radar')}
                className="flex items-center gap-3 min-w-0 flex-1 text-start"
              >
                <span className="w-9 h-9 rounded-xl bg-violet-600 text-white grid place-items-center shrink-0">
                  <Radar className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs sm:text-[13px] font-black text-main">
                    {t(lang, 'رادار دکس (DEX Radar)', 'DEX Radar Engine')}
                  </div>
                  <div className="text-[11px] text-dim truncate">
                    {t(
                      lang,
                      `${radarCfg.chains.length} شبکه · حداقل امنیت ${radarCfg.minSafetyScore} · اسکلپ $${radarCfg.quickScalpDefaultUsd}`,
                      `${radarCfg.chains.length} chains · Min safety ${radarCfg.minSafetyScore}`
                    )}
                  </div>
                </div>
              </button>
              <div className="flex items-center gap-2 shrink-0">
                <IosSwitch
                  checked={radarCfg.enabled}
                  accent="emerald"
                  size="sm"
                  ariaLabel="Toggle DEX Radar"
                  onChange={(v) => void handleSaveRadar({ enabled: v })}
                />
                <button type="button" onClick={() => setSection('dex_radar')} className="p-1 text-dim">
                  <ChevronDir className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Compound Strategy + AI Row */}
            <div className="tg-row">
              <button
                type="button"
                data-testid="settings-row-compound-ai"
                onClick={() => setSection('compound_ai')}
                className="flex items-center gap-3 min-w-0 flex-1 text-start"
              >
                <span className="w-9 h-9 rounded-xl bg-emerald-600 text-white grid place-items-center shrink-0">
                  <TrendingUp className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs sm:text-[13px] font-black text-main">
                      {t(lang, 'سود مرکب و بهینه‌ساز هوش مصنوعی', 'Compound Strategy + AI')}
                    </span>
                    {cs.aiEnabled && (
                      <span className="px-1.5 py-0.5 rounded-full text-[9px] font-black bg-violet-500/15 text-violet-600 dark:text-violet-300">
                        AI
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-dim truncate">
                    {t(
                      lang,
                      `$${cs.activeTradeStakeUsd} ترید / $${cs.reserveBackingUsd} پشتوانه · قفل +${cs.profitLockTriggerPct}% · ${cs.reinvestToTradePct}/${cs.reserveSharePct}%`,
                      `$${cs.activeTradeStakeUsd} trade / $${cs.reserveBackingUsd} reserve · +${cs.profitLockTriggerPct}% lock`
                    )}
                  </div>
                </div>
              </button>
              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                    compoundActiveCount > 0
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                      : 'surface-soft text-dim'
                  }`}
                >
                  {compoundActiveCount > 0 ? t(lang, 'روشن', 'ON') : t(lang, 'خاموش', 'OFF')}
                </span>
                <button type="button" onClick={() => setSection('compound_ai')} className="p-1 text-dim">
                  <ChevronDir className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* GROUP 3: PROFIT CARD STUDIO, SECURITY, APPEARANCE & PWA INSTALL */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-extrabold text-dim px-2">
            {t(lang, 'کارت سود، امنیت، ظاهر و اپلیکیشن', 'Profit Card, Security, Display & App')}
          </div>
          <div className="tg-group">
            <button
              type="button"
              data-testid="settings-row-profit-card"
              onClick={() => setSection('profit_card')}
              className="tg-row"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white grid place-items-center shrink-0">
                  <QrCode className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs sm:text-[13px] font-black text-main">
                      {t(lang, 'استودیو کارت سود، QR اختصاصی و استعلام عمومی', 'Profit Card Studio, QR & Public Verify')}
                    </span>
                    <span className="px-1.5 py-0.5 rounded-full text-[9px] font-black bg-amber-500/15 text-amber-700 dark:text-amber-300">
                      FA/EN
                    </span>
                  </div>
                  <div className="text-[11px] text-dim truncate">
                    {t(
                      lang,
                      'ساخت کارت ۶ مدله (کل حساب، تک معامله، کپی‌ترید، میم‌کوین، رادار) با QR واقعی',
                      'Create bilingual PnL cards across 6 scopes & 7 timeframes with real QR'
                    )}
                  </div>
                </div>
              </div>
              <ChevronDir className="w-4 h-4 text-dim shrink-0" />
            </button>

            <button type="button" data-testid="settings-row-risk-security" onClick={() => setSection('risk_security')} className="tg-row">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-rose-600 text-white grid place-items-center shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs sm:text-[13px] font-black text-main">
                    {t(lang, 'مدیریت ریسک، امنیت و ریست آمار معاملات', 'Risk Guard, Security & Stats Reset')}
                  </div>
                  <div className="text-[11px] text-dim truncate">
                    {t(
                      lang,
                      `سقف ضرر روزانه: $${session.dailyLossLimitUsd} · ${openPosCount} پوزیشن باز · پاک‌سازی آمار`,
                      `Daily max loss: $${session.dailyLossLimitUsd} · Backup, Logs & Stats Reset`
                    )}
                  </div>
                </div>
              </div>
              <ChevronDir className="w-4 h-4 text-dim shrink-0" />
            </button>

            <button type="button" onClick={() => setSection('appearance_pwa')} className="tg-row">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-sky-600 text-white grid place-items-center shrink-0">
                  <Smartphone className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs sm:text-[13px] font-black text-main">
                    {t(lang, 'ظاهر، زبان، سرعت و نصب اپلیکیشن (PWA)', 'Appearance, Language & Install PWA')}
                  </div>
                  <div className="text-[11px] text-dim truncate">
                    {isInstalled
                      ? t(lang, 'نصب‌شده روی دستگاه ✓ · تم و زبان', 'Installed as App ✓ · Theme & Language')
                      : t(lang, 'نصب نسخه اپلیکیشن موبایل · تم تیره/روشن', 'Install Mobile App (PWA) · Theme & Toman')}
                  </div>
                </div>
              </div>
              <ChevronDir className="w-4 h-4 text-dim shrink-0" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ==================== SUB-PAGE 0B: PROFIT CARD STUDIO ====================
  if (section === 'profit_card') {
    return (
      <div className="max-w-4xl mx-auto space-y-4">
        <SubHeader
          title={t(lang, 'استودیو کارت سود و QR رسمی دلارینو', 'Official Profit Card & QR Studio')}
          subtitle={t(lang, 'کارت دوزبانه قابل استعلام عمومی با QR اختصاصی', 'Bilingual verifiable cards with scannable QR')}
        />
        <ProfitCardStudio
          lang={lang}
          session={session}
          positions={positions}
          traders={traders}
          onNotify={onNotify}
          onOpenVerifyModal={onOpenVerifyCard}
          onOpenPublicVerify={onOpenPublicVerify}
        />
      </div>
    );
  }

  // ==================== SUB-PAGE 0: MULTI-AI PARALLEL COUNCIL ====================
  if (section === 'ai_council') {
    return (
      <div className="max-w-3xl mx-auto space-y-4">
        <SubHeader
          title={t(lang, 'شورای چند هوش مصنوعی موازی', 'Multi-AI Parallel Council')}
          subtitle={
            canManageAi
              ? t(lang, 'اتصال واقعی چند مدل با نقش، وزن رأی و پرامپت اختصاصی', 'Real multi-model parallel orchestration with custom roles & prompts')
              : t(lang, 'وضعیت موتور هوشمند مرکزی و حافظه اختصاصی شما', 'Central AI engine status & isolated account memory')
          }
        />
        {canManageAi ? (
          <MultiAiCouncilPanel
            lang={lang}
            onToast={(msg, type) => onNotify(msg, type === 'error' ? 'danger' : type)}
          />
        ) : (
          <div className="panel p-5 rounded-2xl space-y-3">
            <div className="flex items-center gap-2 text-sm font-black text-main">
              <Sparkles className="w-4 h-4 text-violet-500" />
              {t(lang, 'شورای هوش مصنوعی پلتفرم فعال است', 'Platform Multi-AI Council Active')}
            </div>
            <p className="text-xs text-muted leading-relaxed">
              {t(
                lang,
                'مدل‌ها و کلیدهای API هوش مصنوعی به‌صورت متمرکز توسط تیم مدیریت دلارینو پیکربندی و پایش می‌شوند. تمامی تحلیل‌ها، اسکن‌های ضداسکم و یادگیری چت شما در حافظه اختصاصی و ایزوله حساب خودتان ذخیره می‌گردد.',
                'AI models and API keys are centrally managed and monitored by the Dollarino team. All analyses, anti-scam scans, and chat context remain strictly isolated to your own account.'
              )}
            </p>
            <div className="text-xs font-bold text-emerald-600 dark:text-emerald-300">
              {activeAiAgentsCount > 0
                ? t(lang, `✓ ${activeAiAgentsCount} مدل هوشمند در حال سرویس‌دهی`, `✓ ${activeAiAgentsCount} AI agents serving requests`)
                : t(lang, '✓ موتور هوش مصنوعی مرکزی و الگوریتم خودیادگیر فعال است', '✓ Central AI & self-learning engine active')}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ==================== SUB-PAGE 1: ACCOUNTS & CUSTOM DEMO BALANCE ====================
  if (section === 'accounts') {
    return (
      <div className="max-w-2xl mx-auto space-y-4">
        <SubHeader
          title={t(lang, 'حساب‌ها، موجودی دمو و کیف‌پول', 'Accounts & Demo Balance')}
          subtitle={t(lang, 'کنترل کامل موجودی دمو و مجوز ترید خودکار', 'Full Demo Balance control & Auto-Trade Auth')}
        />

        {/* Custom Demo Wallet Balance Controller */}
        <div className="tg-group p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-sm font-black text-main">
                {t(lang, 'تنظیم دلخواه موجودی کیف‌پول دمو', 'Custom Demo Wallet Balance')}
              </div>
              <div className="text-[11px] text-dim mt-0.5">
                {t(lang, 'هر مبلغی می‌خواهید برای تمرین و تست وارد کنید — کاملاً دست خودتان است.', 'Enter any USD balance you want for your Demo Wallet & Vaults.')}
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full text-[10px] font-black bg-amber-500/15 text-amber-700 dark:text-amber-300 shrink-0">
              DEMO
            </span>
          </div>

          <div className="grid grid-cols-5 gap-1.5">
            {[50, 100, 500, 1000, 5000].map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => {
                  demoDirtyRef.current = true;
                  setDemoMain(String(amt));
                }}
                className={`py-1.5 rounded-xl text-[11px] font-black num border transition ${
                  Number(demoMain) === amt
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'surface-soft border-[var(--line)] text-sub hover:text-main'
                }`}
              >
                ${amt.toLocaleString('en-US')}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="text-[11px] font-bold text-dim block mb-1">
                {t(lang, 'موجودی کیف‌پول اصلی دمو ($)', 'Main Demo Wallet ($)')}
              </label>
              <input
                type="number"
                min="0"
                step="1"
                dir="ltr"
                value={demoMain}
                onChange={(e) => {
                  demoDirtyRef.current = true;
                  setDemoMain(e.target.value);
                }}
                className="w-full px-3 py-2 rounded-xl surface-soft border border-[var(--line)] text-sm font-black num text-main"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-dim block mb-1">
                {t(lang, 'خزانه کپی‌ترید ($)', 'Copy Vault ($)')}
              </label>
              <input
                type="number"
                min="0"
                step="1"
                dir="ltr"
                value={demoCopy}
                onChange={(e) => {
                  demoDirtyRef.current = true;
                  setDemoCopy(e.target.value);
                }}
                className="w-full px-3 py-2 rounded-xl surface-soft border border-[var(--line)] text-sm font-black num text-main"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-dim block mb-1">
                {t(lang, 'خزانه رادار دکس ($)', 'Radar Vault ($)')}
              </label>
              <input
                type="number"
                min="0"
                step="1"
                dir="ltr"
                value={demoRadar}
                onChange={(e) => {
                  demoDirtyRef.current = true;
                  setDemoRadar(e.target.value);
                }}
                className="w-full px-3 py-2 rounded-xl surface-soft border border-[var(--line)] text-sm font-black num text-main"
              />
            </div>
          </div>

          <button
            type="button"
            disabled={savingDemo}
            onClick={() => void handleSaveDemoBalance()}
            className="w-full py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black inline-flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {savingDemo ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            {t(lang, 'ذخیره موجودی دلخواه دمو', 'Apply Custom Demo Balance')}
          </button>
        </div>

        {/* Factory Reset Demo Wallet to Brand-New Day-1 State */}
        <div className="tg-group p-4 space-y-3 border border-amber-500/30">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-sm font-black text-main flex items-center gap-1.5">
                <RotateCcw className="w-4 h-4 text-amber-500" />
                <span>{t(lang, 'بازنشانی کامل کیف‌پول دمو (شروع از صفر)', 'Factory Reset Demo Wallet (Day 1)')}</span>
              </div>
              <div className="text-[11px] text-dim mt-1 leading-relaxed">
                {isDemoWalletAddress(session.walletAddress)
                  ? t(
                      lang,
                      'کیف‌پول دمو را دقیقاً به حالت روز اول برمی‌گرداند: $1,000 موجودی اصلی + $200 خزانه‌ها ($100 کپی‌ترید، $50 رادار، $50 سود مرکب) و حذف کامل تمام قوانین، معاملات، آمار و تاریخچه‌های قبلی.',
                      'Resets Demo Wallet to fresh Day-1 defaults ($1,000 main + $200 sub-vaults) and wipes all rules, trades, journal, profit cards, and logs.'
                    )
                  : t(
                      lang,
                      'در حالت ولت واقعی، فقط تاریخچه و قوانین شبیه‌سازی ریست می‌شوند و موجودی واقعی آنچین تغییر نمی‌کند.',
                      'On real wallets, resets local simulation rules & telemetry while keeping live on-chain balances untouched.'
                    )}
              </div>
            </div>
          </div>

          {!confirmResetDemo ? (
            <button
              type="button"
              data-testid="reset-demo-wallet-btn"
              onClick={() => setConfirmResetDemo(true)}
              className="w-full py-2.5 px-3 rounded-2xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-700 dark:text-amber-300 text-xs font-black inline-flex items-center justify-center gap-2 transition"
            >
              <RotateCcw className="w-4 h-4" />
              {t(lang, 'بازنشانی کیف پول دمو به روز اول ($1,000)', 'Reset Demo Wallet to Day 1 ($1,000)')}
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="confirm-reset-demo-wallet-btn"
                disabled={resettingDemo}
                onClick={() => void handleResetDemoWallet()}
                className="flex-1 py-2.5 px-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {resettingDemo ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
                {t(lang, 'تایید بازنشانی کامل (شروع تازه)', 'Confirm Full Demo Reset')}
              </button>
              <button
                type="button"
                disabled={resettingDemo}
                onClick={() => setConfirmResetDemo(false)}
                className="px-4 py-2.5 rounded-2xl surface-soft border hairline text-xs font-black text-main"
              >
                {t(lang, 'انصراف', 'Cancel')}
              </button>
            </div>
          )}
        </div>

        {/* Real Wallet Connection & Auto-Trade Permission */}
        <div className="tg-group">
          <div className="tg-row">
            <div className="min-w-0">
              <div className="text-xs font-black text-main flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-emerald-500" />
                <span>{t(lang, 'دسترسی ترید خودکار (SOL · ETH · TRX · BNB)', 'Auto-Trade Permission (4 Chains)')}</span>
              </div>
              <div className="text-[11px] text-dim mt-0.5">
                {t(lang, 'فقط مجوز سواپ خودکار — برداشت دارایی کاملاً مسدود است.', 'Swap-only auto-trade scope — withdrawals strictly blocked.')}
              </div>
            </div>
            <IosSwitch
              checked={Boolean(session.autoTradePermission?.authorized)}
              accent="emerald"
              size="sm"
              ariaLabel="Toggle Auto Trade Permission"
              onChange={async (v) => {
                if (v) {
                  await api.authorizeAutoTrade({ authorized: true, chains: ['solana', 'ethereum', 'tron', 'bsc'] });
                } else {
                  await api.revokeAutoTrade();
                }
                await onRefreshState();
                onNotify(
                  v
                    ? t(lang, 'دسترسی ترید خودکار فعال شد ✓', 'Auto-Trade permission enabled ✓')
                    : t(lang, 'دسترسی ترید خودکار لغو شد', 'Auto-Trade permission revoked'),
                  v ? 'success' : 'info'
                );
              }}
            />
          </div>

          <button type="button" onClick={onOpenConnect} className="tg-row">
            <div className="flex items-center gap-2.5 min-w-0">
              <WalletLogo wallet="universal" size={32} />
              <div className="min-w-0">
                <div className="text-xs font-black text-main">{t(lang, 'اتصال یا تغییر کیف‌پول واقعی', 'Connect or Switch Wallet')}</div>
                <div className="text-[11px] text-dim truncate">
                  {t(lang, 'مشاهده همه ولت‌های سازگار + دارایی‌های ≥ $0.10', 'All compatible wallets + Assets ≥ $0.10')}
                </div>
              </div>
            </div>
            <ChevronDir className="w-4 h-4 text-dim shrink-0" />
          </button>
        </div>
      </div>
    );
  }

  // ==================== SUB-PAGE 2: COPY-TRADE BOT & OPTIMIZED STRATEGIES ====================
  if (section === 'copy_trade') {
    const activeCopyRules = rules.filter((r) => r.status === 'active');
    const copyVaultUsd = session.copyVaultBalanceUsd ?? session.vaultBalanceUsd ?? 0;

    return (
      <div className="max-w-4xl mx-auto space-y-4 pb-6">
        <SubHeader
          title={t(lang, 'تنظیمات ربات کپی‌ترید', 'Copy-Trade Strategy Settings')}
          subtitle={t(lang, 'کنترل متمرکز ربات‌ها، نحوه خروج، محافظت قیمت و مدیریت تریدرهای فعال', 'Centralized copy-bot controls, exit rules, price guards & active bots')}
        />

        {/* Liquid Glass Cosmic Hero Banner */}
        <div
          className="rounded-3xl p-4 sm:p-5 text-white border border-white/15 shadow-xl space-y-4"
          style={{
            background:
              'linear-gradient(135deg, rgba(11, 59, 184, 0.96) 0%, rgba(16, 40, 125, 0.96) 55%, rgba(11, 18, 32, 0.98) 100%)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-white/15 border border-white/25 grid place-items-center shrink-0">
                <Bot className="w-6 h-6 text-emerald-300" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm sm:text-base font-black text-white">
                    {t(lang, 'موتور کپی‌ترید خودکار ۲۴/۷', '24/7 Automated Copy-Trade Engine')}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-black border ${
                      session.autoLoopEnabled
                        ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                        : 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                    }`}
                  >
                    {session.autoLoopEnabled ? t(lang, 'فعال و آنلاین', 'Active 24/7') : t(lang, 'متوقف', 'Paused')}
                  </span>
                </div>
                <p className="text-[11px] text-blue-100/80 mt-0.5 leading-relaxed">
                  {t(
                    lang,
                    'فقط از لحظه دنبال کردن هر تریدر به بعد، خریدهای او را با تنظیمات ایمنی شما رصد و اجرا می‌کند.',
                    'Monitors followed traders strictly from follow time forward using your safety guardrails.'
                  )}
                </p>
              </div>
            </div>
            <IosSwitch
              checked={session.autoLoopEnabled}
              accent="emerald"
              ariaLabel="Copy Bot Master"
              onChange={(v) => void onUpdateMode({ autoLoopEnabled: v })}
            />
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="ios-glass-stat rounded-2xl py-2.5 px-2">
              <div className="text-[10px] text-blue-200/80">{t(lang, 'موجودی خزانه کپی‌ترید', 'Copy Vault Balance')}</div>
              <div className="text-sm sm:text-base font-black text-white num mt-0.5">{fmtUsd(copyVaultUsd)}</div>
            </div>
            <div className="ios-glass-stat rounded-2xl py-2.5 px-2">
              <div className="text-[10px] text-blue-200/80">{t(lang, 'تریدرهای فعال / کل', 'Active / Total Bots')}</div>
              <div className="text-sm sm:text-base font-black text-emerald-300 num mt-0.5">
                {activeCopyRules.length} / {rules.length}
              </div>
            </div>
            <div className="ios-glass-stat rounded-2xl py-2.5 px-2">
              <div className="text-[10px] text-blue-200/80">{t(lang, 'قانون خروج پیش‌فرض', 'Default Exit Mode')}</div>
              <div className="text-xs sm:text-sm font-black text-amber-300 mt-0.5 truncate">
                {exitMode === 'hybrid'
                  ? t(lang, 'ترکیبی هوشمند', 'Smart Hybrid')
                  : exitMode === 'custom_tpsl'
                    ? t(lang, '۳ پله سود + SL', '3-Step TP/SL')
                    : t(lang, 'تقلید مستقیم', 'Mirror Exit')}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onBulkSetRulesStatus && rules.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => void onBulkSetRulesStatus('active')}
                  className="flex-1 min-w-[120px] py-2 px-3 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-100 border border-emerald-400/35 text-xs font-black inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition cursor-pointer"
                >
                  <PlayCircle className="w-4 h-4 shrink-0" />
                  {t(lang, 'روشن کردن همه', 'Resume All')}
                </button>
                <button
                  type="button"
                  onClick={() => void onBulkSetRulesStatus('paused')}
                  className="flex-1 min-w-[120px] py-2 px-3 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 border border-amber-400/35 text-xs font-black inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition cursor-pointer"
                >
                  <PauseCircle className="w-4 h-4 shrink-0" />
                  {t(lang, 'توقف همه', 'Pause All')}
                </button>
              </>
            )}
            {onNavigateToTraders && (
              <button
                type="button"
                onClick={onNavigateToTraders}
                className="py-2 px-3.5 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/20 text-xs font-black inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition cursor-pointer"
              >
                <Users className="w-4 h-4 shrink-0" />
                {t(lang, 'انتخاب تریدر', 'Traders')}
              </button>
            )}
          </div>
        </div>

        {/* Exit Strategy Mode Selection (Crystal Clear Liquid Glass Cards) */}
        <div className="panel rounded-3xl border hairline p-4 sm:p-5 space-y-3">
          <div>
            <div className="text-xs sm:text-sm font-black text-main flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-blue-500" />
              {t(lang, 'ربات چطور سود بگیرد و از معامله خارج شود؟ (حالت پیش‌فرض)', 'How Should the Bot Take Profit & Exit? (Default Mode)')}
            </div>
            <p className="text-[11px] text-dim mt-0.5">
              {t(
                lang,
                'این قانون تعیین می‌کند بعد از خرید، ربات منتظر فروش تریدر بماند یا بر اساس درصد سود/ضرر خودتان بفروشد.',
                'Choose whether the bot waits for the trader to sell or exits automatically on your own TP/SL steps.'
              )}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-2.5">
            {(
              [
                {
                  id: 'hybrid',
                  badgeFa: 'پیشنهادی (هوشمند)',
                  badgeEn: 'Recommended',
                  titleFa: 'ترکیبی هوشمند: هر کدام زودتر رسید (سود پله‌ای یا فروش تریدر)',
                  titleEn: 'Smart Hybrid: Whichever Triggers First (3-Step TP/SL or Trader Sell)',
                  descFa: 'با تریدر می‌خرد، ولی اگر ارز زودتر به پله‌های سود (TP1/TP2/TP3) یا حد ضرر رسید نقد می‌کند؛ و اگر تریدر زودتر بفروشد، همزمان خارج می‌شود.',
                  descEn: 'Buys with trader, takes profit automatically on TP1/TP2/TP3 or SL, and also exits immediately if trader sells earlier.',
                },
                {
                  id: 'custom_tpsl',
                  badgeFa: 'مستقل و دقیق',
                  badgeEn: 'Strict TP/SL',
                  titleFa: 'فقط طبق حد ضرر و ۳ پله سود خودم (بدون تقلید فروش تریدر)',
                  titleEn: 'Strictly My Own 3-Step TP & Stop-Loss',
                  descFa: 'فقط هنگام خرید از تریدر الگو می‌گیرد؛ فروش کاملاً دست ربات شماست تا اگر تریدر زود فروخت هم تا سقف هدف سودتان صبر کند.',
                  descEn: 'Copies entries only; exits strictly via your own 3-step Take-Profits, Breakeven & Trailing Stop-Loss.',
                },
                {
                  id: 'mirror_sell',
                  badgeFa: 'آینه‌ای کامل',
                  badgeEn: 'Full Mirror',
                  titleFa: 'تقلید کامل لحظه‌ای (هر وقت تریدر خرید بخر، هر وقت فروخت بفروش)',
                  titleEn: 'Real-Time Mirror Buy & Mirror Sell',
                  descFa: 'دقیقاً همگام با حرکات کیف‌پول تریدر خرید و فروش می‌کند.',
                  descEn: 'Mirrors both entries and exits at the exact moment the tracked wallet executes.',
                },
              ] as Array<{
                id: ExitMode;
                badgeFa: string;
                badgeEn: string;
                titleFa: string;
                titleEn: string;
                descFa: string;
                descEn: string;
              }>
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                data-testid={`copy-exit-mode-${m.id}`}
                onClick={() => {
                  setExitMode(m.id);
                  void handleSaveCopySettings({ defaultExitMode: m.id }, true);
                }}
                className={`w-full text-start p-3.5 rounded-2xl border transition cursor-pointer ${
                  exitMode === m.id
                    ? 'bg-blue-600/12 border-blue-500 ring-1 ring-blue-500/35 shadow-sm'
                    : 'surface-soft border-[var(--line)] hover:border-[var(--line-strong)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-black text-main">{isFa ? m.titleFa : m.titleEn}</span>
                    <span className="rounded-full px-2 py-0.5 text-[10px] font-extrabold bg-blue-500/15 text-blue-600 dark:text-sky-300 border border-blue-500/25">
                      {isFa ? m.badgeFa : m.badgeEn}
                    </span>
                  </div>
                  <span
                    className={`w-4 h-4 rounded-full border-2 grid place-items-center shrink-0 ${
                      exitMode === m.id ? 'border-blue-600 bg-blue-600' : 'border-[var(--line-strong)]'
                    }`}
                  >
                    {exitMode === m.id && <Check className="w-2.5 h-2.5 text-white" />}
                  </span>
                </div>
                <p className="text-[11px] text-dim mt-1.5 leading-relaxed">{isFa ? m.descFa : m.descEn}</p>
              </button>
            ))}
          </div>
        </div>

        {/* Multi-Wallet Consensus & Safety Guardrails */}
        <div className="panel rounded-3xl border hairline p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-black text-main flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-violet-500 shrink-0" />
                <span>{t(lang, 'جلوگیری از خرید تکراری و اجماع چند تریدر (AI)', 'Anti-Duplicate Multi-Wallet AI Consensus')}</span>
              </div>
              <p className="text-[11px] text-dim mt-1 leading-relaxed">
                {t(
                  lang,
                  'اگر مثلاً ۵ تریدر دنبال‌شده همگی یک توکن را بخرند، ربات ۵ بار خرید تکراری نمی‌زند؛ فقط ضریب اطمینان بالا می‌رود و در صورت نیاز مقدار کنترل‌شده‌ای اضافه می‌کند.',
                  'If 5 followed wallets buy the same token, the bot NEVER buys 5x — it raises confidence and applies only a capped scale-in.'
                )}
              </p>
            </div>
            <IosSwitch
              checked={aiConsensus}
              accent="blue"
              size="sm"
              ariaLabel="AI Consensus Scale In"
              onChange={(v) => {
                setAiConsensus(v);
                void handleSaveCopySettings({ aiConsensusScaleInEnabled: v }, true);
              }}
            />
          </div>

          {aiConsensus && (
            <div className="rounded-2xl surface-soft border hairline p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs font-extrabold">
                <span className="text-sub">{t(lang, 'حداکثر ضریب تقویت حجم در اجماع چند تریدر:', 'Max Consensus Exposure Multiplier:')}</span>
                <span className="num text-blue-600 dark:text-sky-300 font-black">{maxMult.toFixed(1)}x</span>
              </div>
              <SmoothSlider
                min={1.2}
                max={2.5}
                step={0.1}
                value={maxMult}
                accent="cobalt"
                onChange={(v) => {
                  copyDirtyRef.current = true;
                  setMaxMult(Number(v.toFixed(1)));
                }}
              />
              <p className="text-[10.5px] text-dim">
                {t(
                  lang,
                  `مثلاً اگر حجم پایه $10 باشد، حتی با اجماع چند نهنگ حداکثر تا $${(10 * maxMult).toFixed(0)} وارد آن توکن می‌شود.`,
                  `Example: on a $10 base trade, multi-whale consensus caps total entry at $${(10 * maxMult).toFixed(0)}.`
                )}
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div className="rounded-2xl surface-soft border hairline p-3 space-y-1.5">
              <label className="text-[11px] font-black text-main block">
                {t(lang, 'اسلیپیج مجاز خرید (%)', 'Max Slippage (%)')}
              </label>
              <input
                type="number"
                step="0.1"
                dir="ltr"
                value={slippage}
                onChange={(e) => {
                  copyDirtyRef.current = true;
                  setSlippage(Number(e.target.value));
                }}
                className="field w-full px-3 py-2 rounded-xl text-xs font-black num"
              />
              <p className="text-[10px] text-dim leading-snug">
                {t(lang, 'اختلاف مجاز قیمت لحظه خرید؛ بیشتر از این نخر.', 'Skips fill if price shifts more than this %.')}
              </p>
            </div>

            <div className="rounded-2xl surface-soft border hairline p-3 space-y-1.5">
              <label className="text-[11px] font-black text-main block">
                {t(lang, 'سقف ضدپامپ ورود (%)', 'Anti-Chase Cap (%)')}
              </label>
              <input
                type="number"
                dir="ltr"
                value={maxChase}
                onChange={(e) => {
                  copyDirtyRef.current = true;
                  setMaxChase(Number(e.target.value));
                }}
                className="field w-full px-3 py-2 rounded-xl text-xs font-black num"
              />
              <p className="text-[10px] text-dim leading-snug">
                {t(lang, 'اگر توکن قبل خرید بیشتر از این٪ جهش کرده بود نخر.', 'Avoids buying late if token already pumped this %.')}
              </p>
            </div>

            <div className="rounded-2xl surface-soft border hairline p-3 space-y-1.5">
              <label className="text-[11px] font-black text-main block">
                {t(lang, 'استراحت بعد ضرر (دقیقه)', 'Loss Cooldown (min)')}
              </label>
              <input
                type="number"
                dir="ltr"
                value={cooldownMin}
                onChange={(e) => {
                  copyDirtyRef.current = true;
                  setCooldownMin(Number(e.target.value));
                }}
                className="field w-full px-3 py-2 rounded-xl text-xs font-black num"
              />
              <p className="text-[10px] text-dim leading-snug">
                {t(lang, 'مدت صبر ربات روی یک ارز پس از خوردن حد ضرر.', 'Wait minutes on the same token after hitting SL.')}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={savingCopy}
            onClick={() => void handleSaveCopySettings()}
            className="btn-gold w-full py-3 rounded-2xl text-xs font-black inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
          >
            {savingCopy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            {t(lang, 'ذخیره تنظیمات عمومی کپی‌ترید', 'Save Global Copy-Trade Settings')}
          </button>
        </div>

        {/* Active Followed Trader Bots — Direct Edit */}
        <div className="panel rounded-3xl border hairline p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs sm:text-sm font-black text-main">
                {t(lang, 'ربات‌های فعال و تنظیمات پله‌ای هر تریدر', 'Active Trader Bots & Individual 3-TP Rules')}
              </h3>
              <p className="text-[11px] text-dim mt-0.5">
                {t(lang, 'می‌توانید تنظیمات بودجه، حد ضرر و ۳ پله سود هر تریدر را جداگانه ببینید و تغییر دهید.', 'Inspect or fine-tune budget, SL & 3-TP steps for each followed trader.')}
              </p>
            </div>
            <span className="num rounded-full surface-soft border hairline px-2.5 py-1 text-[11px] font-black text-sub">
              {rules.length}
            </span>
          </div>

          {rules.length === 0 ? (
            <div className="rounded-2xl surface-soft border hairline p-4 text-center space-y-2">
              <p className="text-xs text-sub font-bold">
                {t(lang, 'هنوز هیچ تریدری را دنبال نکرده‌اید.', 'You have not followed any trader yet.')}
              </p>
              {onNavigateToTraders && (
                <button
                  type="button"
                  onClick={onNavigateToTraders}
                  className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-black inline-flex items-center gap-1.5"
                >
                  <Users className="w-3.5 h-3.5" />
                  {t(lang, 'مشاهده تریدرهای برتر', 'Explore Top Traders')}
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {rules.map((rule) => (
                <div
                  key={rule.id}
                  className="rounded-2xl surface-soft border hairline p-3.5 flex flex-col justify-between gap-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <ChainLogo chain={rule.chain} size={20} />
                      <div className="min-w-0">
                        <div className="text-xs font-black text-main truncate">{rule.traderName}</div>
                        <div className="text-[10px] text-dim num">{shortAddr(rule.traderAddress)}</div>
                      </div>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-black border shrink-0 ${
                        rule.status === 'active'
                          ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-600 dark:text-emerald-300'
                          : 'bg-amber-500/15 border-amber-500/35 text-amber-600 dark:text-amber-300'
                      }`}
                    >
                      {rule.status === 'active' ? t(lang, 'فعال', 'Active') : t(lang, 'متوقف', 'Paused')}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 text-center text-[10.5px]">
                    <div className="rounded-xl panel border hairline py-1.5 px-1">
                      <div className="text-dim text-[9.5px]">{t(lang, 'بودجه / ترید', 'Cap / Trade')}</div>
                      <div className="num font-black text-main">
                        ${rule.allocatedBudgetUsd} / ${rule.perTradeValue}
                      </div>
                    </div>
                    <div className="rounded-xl panel border hairline py-1.5 px-1">
                      <div className="text-dim text-[9.5px]">{t(lang, 'حد ضرر', 'Stop-Loss')}</div>
                      <div className="num font-black text-loss">
                        -{rule.slValue}
                        {rule.tpslUnit === 'percent' ? '%' : '$'}
                      </div>
                    </div>
                    <div className="rounded-xl panel border hairline py-1.5 px-1">
                      <div className="text-dim text-[9.5px]">{t(lang, '۳ پله سود', '3 TPs')}</div>
                      <div className="num font-black text-jade">
                        +{rule.tp1Target}/{rule.tp2Target}/{rule.tp3Target}
                        {rule.tpslUnit === 'percent' ? '%' : '$'}
                      </div>
                    </div>
                  </div>

                  {onEditCopyRule && (
                    <button
                      type="button"
                      onClick={() => onEditCopyRule(rule)}
                      className="w-full py-2 rounded-xl panel border hairline hover:border-blue-500/50 text-xs font-black text-blue-600 dark:text-sky-300 inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      {t(lang, 'تنظیمات و پله‌های سود', 'Edit Strategy & 3-TPs')}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ==================== SUB-PAGE 3: DEX RADAR SETTINGS ====================
  if (section === 'dex_radar') {
    const toggleChain = (cid: ChainId) => {
      const exists = radarCfg.chains.includes(cid);
      const nextChains = exists
        ? radarCfg.chains.length > 1
          ? radarCfg.chains.filter((c) => c !== cid)
          : radarCfg.chains
        : [...radarCfg.chains, cid];
      void handleSaveRadar({ chains: nextChains }, true);
    };

    return (
      <div className="max-w-2xl mx-auto space-y-4">
        <SubHeader
          title={t(lang, 'تنظیمات رادار دکس', 'DEX Radar Settings')}
          subtitle={t(lang, 'فیلتر شبکه‌ها، نقدینگی و امنیت اسکلپ', 'Chains, Liquidity & Safety Filters')}
        />

        <div className="tg-group">
          <div className="tg-row">
            <div>
              <div className="text-xs font-black text-main">{t(lang, 'فعال بودن رادار زنده دکس', 'DEX Radar Master Switch')}</div>
              <div className="text-[11px] text-dim">{t(lang, 'اسکن لحظه‌ای میم‌کوین‌ها و توکن‌های ترند', 'Real-time meme & trending pair scanner')}</div>
            </div>
            <IosSwitch
              checked={radarCfg.enabled}
              accent="emerald"
              ariaLabel="DEX Radar Master Switch"
              onChange={(v) => void handleSaveRadar({ enabled: v })}
            />
          </div>
          <div className="tg-row" data-testid="radar-hide-high-risk-row">
            <div>
              <div className="text-xs font-black text-main">{t(lang, 'مخفی کردن توکن‌های پرریسک', 'Hide High-Risk Tokens')}</div>
              <div className="text-[11px] text-dim">{t(lang, 'فیلتر خودکار ریسک بالا و هانی‌پات', 'Auto-filter honeypots & low safety scores')}</div>
            </div>
            <IosSwitch
              checked={radarCfg.hideHighRisk}
              accent="blue"
              size="sm"
              ariaLabel="Hide High-Risk Tokens"
              onChange={(v) => void handleSaveRadar({ hideHighRisk: v }, true)}
            />
          </div>
          <div className="tg-row" data-testid="radar-auto-refresh-row">
            <div>
              <div className="text-xs font-black text-main">{t(lang, 'بروزرسانی خودکار رادار', 'Auto-Refresh Radar')}</div>
              <div className="text-[11px] text-dim">{t(lang, 'بروزرسانی دوره‌ای خودکار لیست توکن‌ها', 'Periodic live radar feed refresh')}</div>
            </div>
            <IosSwitch
              checked={radarCfg.autoRefreshEnabled}
              accent="blue"
              size="sm"
              ariaLabel="Auto-Refresh Radar"
              onChange={(v) => void handleSaveRadar({ autoRefreshEnabled: v }, true)}
            />
          </div>
        </div>

        <div className="tg-group p-4 space-y-3.5">
          <div>
            <div className="text-xs font-black text-main mb-2">{t(lang, 'شبکه‌های فعال رادار', 'Active Radar Chains')}</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {ALL_RADAR_CHAINS.map((c) => {
                const active = radarCfg.chains.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => toggleChain(c.id)}
                    className={`py-2 px-3 rounded-xl border text-xs font-black flex items-center gap-2 transition ${
                      active ? 'bg-blue-600/12 border-blue-500 text-main' : 'surface-soft border-[var(--line)] text-dim'
                    }`}
                  >
                    <ChainLogo chain={c.id} size={16} />
                    <span className="truncate">{isFa ? c.labelFa : c.labelEn}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="text-[10.5px] font-bold text-dim block mb-1">{t(lang, 'حداقل نقدینگی ($)', 'Min Liq ($)')}</label>
              <input
                type="number"
                dir="ltr"
                value={radarCfg.minLiquidityUsd}
                onChange={(e) => {
                  radarDirtyRef.current = true;
                  setRadarCfg({ ...radarCfg, minLiquidityUsd: Number(e.target.value) });
                }}
                className="w-full px-2.5 py-1.5 rounded-xl surface-soft border hairline text-xs font-black num text-main"
              />
            </div>
            <div>
              <label className="text-[10.5px] font-bold text-dim block mb-1">{t(lang, 'حداقل امنیت', 'Min Safety')}</label>
              <input
                type="number"
                dir="ltr"
                value={radarCfg.minSafetyScore}
                onChange={(e) => {
                  radarDirtyRef.current = true;
                  setRadarCfg({ ...radarCfg, minSafetyScore: Number(e.target.value) });
                }}
                className="w-full px-2.5 py-1.5 rounded-xl surface-soft border hairline text-xs font-black num text-main"
              />
            </div>
            <div>
              <label className="text-[10.5px] font-bold text-dim block mb-1">{t(lang, 'اسکلپ پیش‌فرض ($)', 'Default Scalp ($)')}</label>
              <input
                type="number"
                dir="ltr"
                value={radarCfg.quickScalpDefaultUsd}
                onChange={(e) => {
                  radarDirtyRef.current = true;
                  setRadarCfg({ ...radarCfg, quickScalpDefaultUsd: Number(e.target.value) });
                }}
                className="w-full px-2.5 py-1.5 rounded-xl surface-soft border hairline text-xs font-black num text-main"
              />
            </div>
          </div>

          <button
            type="button"
            disabled={savingRadar}
            onClick={() => void handleSaveRadar()}
            className="w-full py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black inline-flex items-center justify-center gap-2"
          >
            {savingRadar ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            {t(lang, 'ذخیره تنظیمات رادار دکس', 'Save DEX Radar Settings')}
          </button>
        </div>
      </div>
    );
  }

  // ==================== SUB-PAGE 4: COMPOUND STRATEGY + AI OPTIMIZER ====================
  if (section === 'compound_ai') {
    const copyCfg = normalizeEngineCfg(
      cs.copyTradeConfig ?? {
        allocatedCapitalUsd: cs.allocatedCapitalUsd,
        activeTradeStakeUsd: cs.activeTradeStakeUsd,
        reserveBackingUsd: cs.reserveBackingUsd,
        profitLockTriggerPct: cs.profitLockTriggerPct,
        trailingRetracePct: cs.trailingRetracePct,
        reinvestToTradePct: cs.reinvestToTradePct,
        reserveSharePct: cs.reserveSharePct,
      },
      false
    );
    const radarCfg = normalizeEngineCfg(cs.dexRadarConfig, true);
    const activeCfg = compoundEngineTab === 'radar' ? radarCfg : copyCfg;
    const setActiveCfg = (patch: Partial<CompoundEngineConfig>) => {
      csDirtyRef.current = true;
      const updated = normalizeEngineCfg({ ...activeCfg, ...patch }, compoundEngineTab === 'radar');
      if (compoundEngineTab === 'radar') {
        setCs({ ...cs, dexRadarConfig: updated });
      } else {
        setCs({
          ...cs,
          copyTradeConfig: updated,
          allocatedCapitalUsd: updated.allocatedCapitalUsd,
          activeTradeStakeUsd: updated.activeTradeStakeUsd,
          reserveBackingUsd: updated.reserveBackingUsd,
          profitLockTriggerPct: updated.profitLockTriggerPct,
          trailingRetracePct: updated.trailingRetracePct,
          reinvestToTradePct: updated.reinvestToTradePct,
          reserveSharePct: updated.reserveSharePct,
        });
      }
    };
    const liveReserve = Math.max(0, Number((activeCfg.allocatedCapitalUsd - activeCfg.activeTradeStakeUsd).toFixed(2)));
    const liveReservePct = Math.max(0, Number((100 - activeCfg.reinvestToTradePct).toFixed(1)));

    return (
      <div className="max-w-2xl mx-auto space-y-4">
        <SubHeader
          title={t(lang, 'استراتژی سود مرکب و هوش مصنوعی', 'Compound Strategy + AI')}
          subtitle={t(lang, 'تنظیمات کاملاً مجزا برای کپی‌ترید و رادار دکس (مناسب نوسان میم‌کوین)', 'Independent Copy-Trade & DEX Radar configs calibrated for meme-coin volatility')}
        />

        {/* Independent Engine Toggles */}
        <div className="tg-group">
          <div className="tg-row">
            <div>
              <div className="text-xs sm:text-[13px] font-black text-main">
                {t(lang, 'فعال‌سازی سود مرکب روی کپی‌ترید', 'Enable Compound on Copy-Trade')}
              </div>
              <div className="text-[11px] text-dim">
                {t(
                  lang,
                  `قفل سود +${copyCfg.profitLockTriggerPct}% · تریلینگ ${copyCfg.trailingRetracePct}% · تقسیم ${copyCfg.reinvestToTradePct}/${copyCfg.reserveSharePct}`,
                  `+${copyCfg.profitLockTriggerPct}% lock · ${copyCfg.trailingRetracePct}% trail · ${copyCfg.reinvestToTradePct}/${copyCfg.reserveSharePct} split`
                )}
              </div>
            </div>
            <IosSwitch
              checked={cs.enabledOnCopyTrade}
              accent="emerald"
              onChange={(v) => void handleSaveCompound({ enabledOnCopyTrade: v })}
            />
          </div>

          <div className="tg-row">
            <div>
              <div className="text-xs sm:text-[13px] font-black text-main">
                {t(lang, 'فعال‌سازی سود مرکب روی رادار دکس', 'Enable Compound on DEX Radar')}
              </div>
              <div className="text-[11px] text-dim">
                {t(
                  lang,
                  `قفل سود +${radarCfg.profitLockTriggerPct}% · تریلینگ ${radarCfg.trailingRetracePct}% · تقسیم ${radarCfg.reinvestToTradePct}/${radarCfg.reserveSharePct}`,
                  `+${radarCfg.profitLockTriggerPct}% lock · ${radarCfg.trailingRetracePct}% trail · ${radarCfg.reinvestToTradePct}/${radarCfg.reserveSharePct} split`
                )}
              </div>
            </div>
            <IosSwitch
              checked={cs.enabledOnDexRadar}
              accent="emerald"
              onChange={(v) => void handleSaveCompound({ enabledOnDexRadar: v })}
            />
          </div>
        </div>

        {/* Independent Per-Engine Parameters Card (Copy-Trade vs DEX Radar) */}
        <div className="tg-group p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs sm:text-[13px] font-black text-main">
              {t(lang, 'تنظیمات مجزای استراتژی سود مرکب (کپی‌ترید و رادار دکس)', 'Separate Compound Strategy Config (Copy-Trade & DEX Radar)')}
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500/15 text-amber-700 dark:text-amber-300">
              {t(lang, 'کالیبره‌شده برای نوسان شدید میم‌کوین', 'Meme-Volatility Calibrated')}
            </span>
          </div>

          {/* 2-Tab Engine Switcher */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl surface-soft border hairline">
            <button
              type="button"
              data-testid="compound-tab-copy"
              onClick={() => setCompoundEngineTab('copy')}
              className={`py-2 px-3 rounded-xl text-xs font-black transition cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                compoundEngineTab === 'copy'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-sub hover:text-main'
              }`}
            >
              <Bot className="w-3.5 h-3.5" />
              <span>{t(lang, 'سود مرکب کپی‌ترید', 'Copy-Trade Config')}</span>
            </button>
            <button
              type="button"
              data-testid="compound-tab-radar"
              onClick={() => setCompoundEngineTab('radar')}
              className={`py-2 px-3 rounded-xl text-xs font-black transition cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                compoundEngineTab === 'radar'
                  ? 'bg-violet-600 text-white shadow-sm'
                  : 'text-sub hover:text-main'
              }`}
            >
              <Radar className="w-3.5 h-3.5" />
              <span>{t(lang, 'سود مرکب رادار دکس', 'DEX Radar Config')}</span>
            </button>
          </div>

          <div className="rounded-xl p-2.5 bg-amber-500/8 border border-amber-500/25 text-[10.5px] text-sub leading-relaxed">
            {compoundEngineTab === 'radar'
              ? t(
                  lang,
                  'رادار دکس روی میم‌کوین‌های پرشتاب و نوسان‌دار کار می‌کند؛ بنابراین آستانه قفل سود و فاصله تریلینگ (۵٪ تا ۱۰٪) بازتر در نظر گرفته می‌شود تا شدوهای لحظه‌ای باعث خروج زودهنگام نشوند و سهم بیشتری به پشتوانه برود.',
                  'DEX Radar trades explosive meme coins with violent wicks — wider profit-lock & trailing buffer (5–10%) prevents premature shakeouts while keeping a larger reserve shield.'
                )
              : t(
                  lang,
                  'کپی‌ترید معاملات نهنگ‌ها روی میم‌کوین‌ها را دنبال می‌کند؛ تنظیمات این بخش کاملاً مستقل از رادار دکس ذخیره و روی پوزیشن‌های کپی‌ترید اعمال می‌شود.',
                  'Copy-Trade mirrors whale meme-coin swings — these parameters are stored independently from DEX Radar and protect against normal 4–6% meme dips.'
                )}
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] font-black">
            <span className="text-main">
              {compoundEngineTab === 'radar'
                ? t(lang, 'پارامترهای فعال رادار دکس', 'Active DEX Radar Parameters')
                : t(lang, 'پارامترهای فعال کپی‌ترید', 'Active Copy-Trade Parameters')}
            </span>
            <span className="num text-emerald-600 dark:text-emerald-300">
              {t(lang, `پشتوانه زنده: $${liveReserve}`, `Live Reserve: $${liveReserve}`)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="text-[11px] font-bold text-dim block mb-1">
                {t(lang, 'موجودی تخصیص‌یافته ($)', 'Allocated Capital ($)')}
              </label>
              <input
                type="number"
                min="5"
                step="1"
                dir="ltr"
                value={activeCfg.allocatedCapitalUsd}
                onChange={(e) => {
                  const alloc = Math.max(1, Number(e.target.value) || 0);
                  const act = Math.min(alloc, activeCfg.activeTradeStakeUsd);
                  setActiveCfg({ allocatedCapitalUsd: alloc, activeTradeStakeUsd: act, reserveBackingUsd: Math.max(0, alloc - act) });
                }}
                className="w-full px-3 py-2 rounded-xl surface-soft border hairline text-sm font-black num text-main"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-dim block mb-1">
                {t(lang, 'مبلغ مجاز ترید فعال ($)', 'Active Trade Stake ($)')}
              </label>
              <input
                type="number"
                min="1"
                step="1"
                dir="ltr"
                value={activeCfg.activeTradeStakeUsd}
                onChange={(e) => {
                  const act = Math.max(1, Math.min(activeCfg.allocatedCapitalUsd, Number(e.target.value) || 1));
                  setActiveCfg({ activeTradeStakeUsd: act, reserveBackingUsd: Math.max(0, activeCfg.allocatedCapitalUsd - act) });
                }}
                className="w-full px-3 py-2 rounded-xl surface-soft border hairline text-sm font-black num text-main"
              />
            </div>
          </div>

          {/* Visual Breakdown Bar */}
          <div className="rounded-xl p-2.5 bg-emerald-500/8 border border-emerald-500/25 text-[11px] font-bold text-main flex items-center justify-between gap-2">
            <span>
              {t(
                lang,
                `مبلغ ترید فعال: $${activeCfg.activeTradeStakeUsd}  |  پشتوانه محافظتی: $${liveReserve}`,
                `Active Trade: $${activeCfg.activeTradeStakeUsd}  |  Backing Reserve: $${liveReserve}`
              )}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="text-[11px] font-bold text-dim block mb-1">
                {t(lang, 'آستانه قفل و سیو سود (%)', 'Profit Lock Trigger (%)')}
              </label>
              <input
                type="number"
                min="1"
                max="100"
                step="1"
                dir="ltr"
                value={activeCfg.profitLockTriggerPct}
                onChange={(e) => setActiveCfg({ profitLockTriggerPct: Number(e.target.value) || 12 })}
                className="w-full px-3 py-2 rounded-xl surface-soft border hairline text-sm font-black num text-main"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-dim block mb-1">
                {t(lang, 'فاصله تریلینگ ضدنوسان میم‌کوین (%)', 'Meme Trailing Buffer (%)')}
              </label>
              <input
                type="number"
                min="1"
                max="25"
                step="0.5"
                dir="ltr"
                value={activeCfg.trailingRetracePct}
                onChange={(e) => setActiveCfg({ trailingRetracePct: Number(e.target.value) || 5 })}
                className="w-full px-3 py-2 rounded-xl surface-soft border hairline text-sm font-black num text-main"
              />
            </div>
          </div>

          <div className="text-[11px] text-sub leading-relaxed px-1">
            {t(
              lang,
              `با رسیدن سود معامله در ${compoundEngineTab === 'radar' ? 'رادار دکس' : 'کپی‌ترید'} به +${activeCfg.profitLockTriggerPct}%، کف سود قفل می‌شود و با فاصله امن ${activeCfg.trailingRetracePct}% (مخصوص نوسانات میم‌کوین) ادامه پامپ را شکار می‌کند.`,
              `Once ${compoundEngineTab === 'radar' ? 'DEX Radar' : 'Copy-Trade'} hits +${activeCfg.profitLockTriggerPct}%, profit locks and trails with a ${activeCfg.trailingRetracePct}% meme-volatility buffer.`
            )}
          </div>

          {/* Trade / Reserve Split Slider */}
          <div className="pt-2 border-t border-[var(--line)] space-y-2">
            <div className="flex items-center justify-between text-xs font-black">
              <span className="text-blue-600 dark:text-sky-300">
                {t(lang, `افزوده به ترید فعال: ${activeCfg.reinvestToTradePct}%`, `Reinvest to Trade: ${activeCfg.reinvestToTradePct}%`)}
              </span>
              <span className="text-emerald-600 dark:text-emerald-300">
                {t(lang, `واریز به پشتوانه: ${liveReservePct}%`, `To Backing Reserve: ${liveReservePct}%`)}
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="100"
              step="5"
              value={activeCfg.reinvestToTradePct}
              onChange={(e) => {
                const v = Number(e.target.value);
                setActiveCfg({ reinvestToTradePct: v, reserveSharePct: 100 - v });
              }}
              className="w-full accent-emerald-600"
            />
          </div>

          <button
            type="button"
            disabled={savingCs}
            onClick={() => void handleSaveCompound()}
            className="w-full py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black inline-flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {savingCs ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            {compoundEngineTab === 'radar'
              ? t(lang, 'ذخیره تنظیمات سود مرکب رادار دکس', 'Save DEX Radar Compound Settings')
              : t(lang, 'ذخیره تنظیمات سود مرکب کپی‌ترید', 'Save Copy-Trade Compound Settings')}
          </button>
        </div>

        {/* AI COMPOUND OPTIMIZER SETTINGS (تنظیمات سود مرکب با هوش مصنوعی — Balance-Aware Real Multi-AI!) */}
        <div className="tg-group p-4 space-y-3.5 border-violet-500/35">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-violet-600 text-white grid place-items-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs sm:text-[13px] font-black text-main">
                  {t(lang, 'تنظیمات سود مرکب با هوش مصنوعی (AI)', 'AI Compound Strategy Settings')}
                </div>
                <div className="text-[10.5px] text-dim">
                  {t(
                    lang,
                    'محاسبه هوشمند سرمایه تخصیصی، حجم ترید، پشتوانه، قفل سود و نسبت ۳۰/۷۰ بر اساس کل موجودی شما',
                    'Computes optimal allocation, active stake, reserve, profit-lock & 30/70 split from your live wallet balance'
                  )}
                </div>
              </div>
            </div>
            <IosSwitch
              checked={cs.aiEnabled}
              accent="blue"
              size="sm"
              ariaLabel="AI Compound Optimizer"
              onChange={(v) => void handleSaveCompound({ aiEnabled: v })}
            />
          </div>

          {/* Balance-Aware Capital Management Switch */}
          <div className="rounded-xl p-3 bg-blue-500/[0.07] border border-blue-500/25 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-black text-main">
                {t(lang, 'مدیریت سرمایه هوشمند بر اساس کل موجودی فعلی', 'Balance-Aware AI Capital Sizing')}
              </div>
              <div className="text-[10.5px] text-sub num">
                {t(
                  lang,
                  `کل موجودی کیف‌پول و خزانه‌ها: ${fmtUsd(totalPortfolioUsd, 2)} (تنظیم خودکار مبلغ ترید و پشتوانه)`,
                  `Total live capital across Wallet & Vaults: ${fmtUsd(totalPortfolioUsd, 2)}`
                )}
              </div>
            </div>
            <IosSwitch
              checked={useBalanceManagement}
              accent="emerald"
              size="sm"
              ariaLabel="Balance-Aware Capital Sizing"
              onChange={setUseBalanceManagement}
            />
          </div>

          {/* AI Risk Profile Selector (auto-persists immediately!) */}
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'conservative', fa: 'محافظه‌کار', en: 'Conservative' },
                { id: 'balanced', fa: 'متعادل', en: 'Balanced' },
                { id: 'aggressive', fa: 'تهاجمی', en: 'Aggressive' },
              ] as Array<{ id: AiCompoundRiskProfile; fa: string; en: string }>
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                data-testid={`compound-profile-${p.id}`}
                onClick={() => void handleSaveCompound({ aiRiskProfile: p.id }, true)}
                className={`py-2 px-2 rounded-xl text-xs font-black border transition ${
                  cs.aiRiskProfile === p.id
                    ? 'bg-violet-600 text-white border-violet-600'
                    : 'surface-soft border-[var(--line)] text-sub hover:text-main'
                }`}
              >
                {isFa ? p.fa : p.en}
              </button>
            ))}
          </div>

          {/* Granular AI Feature Switches */}
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-main">{t(lang, 'تنظیم هوشمند درصد قفل سود بر اساس نوسان', 'AI Dynamic Profit-Lock Adjustment')}</span>
              <IosSwitch
                checked={cs.aiDynamicProfitLock}
                accent="blue"
                size="sm"
                ariaLabel="AI Dynamic Profit Lock"
                onChange={(v) => void handleSaveCompound({ aiDynamicProfitLock: v })}
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-main">{t(lang, 'تغییر هوشمند درصد ۳۰/۷۰ در روندهای قوی یا افت', 'AI Dynamic 30/70 Split Tuning')}</span>
              <IosSwitch
                checked={cs.aiDynamicSplit}
                accent="blue"
                size="sm"
                ariaLabel="AI Dynamic Split"
                onChange={(v) => void handleSaveCompound({ aiDynamicSplit: v })}
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-main">{t(lang, 'سپر محافظ پشتوانه هوش مصنوعی در افت سرمایه', 'AI Reserve Drawdown Shield')}</span>
              <IosSwitch
                checked={cs.aiReserveShieldEnabled}
                accent="emerald"
                size="sm"
                ariaLabel="AI Reserve Shield"
                onChange={(v) => void handleSaveCompound({ aiReserveShieldEnabled: v })}
              />
            </div>
          </div>

          {(cs.lastAiRecommendationFa || cs.lastAiRecommendationEn) && (
            <div className="rounded-xl p-3 bg-violet-500/10 border border-violet-500/30 text-[11px] font-bold text-main leading-relaxed">
              {isFa ? cs.lastAiRecommendationFa : cs.lastAiRecommendationEn}
            </div>
          )}

          {compoundAiDecision && <AiCouncilVerdictCard decision={compoundAiDecision} compact />}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="compound-ai-optimize-btn"
              disabled={aiOptBusy}
              onClick={() => void handleAiOptimizeCompound(cs.aiRiskProfile)}
              className="flex-1 py-2.5 px-3 rounded-2xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-black inline-flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {aiOptBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {t(lang, 'بهینه‌سازی سود مرکب بر اساس موجودی با AI', 'Optimize Compound by Balance with AI')}
            </button>
            <button
              type="button"
              onClick={() => setSection('ai_council')}
              className="px-3 py-2.5 rounded-2xl surface-soft border hairline text-xs font-black text-main inline-flex items-center gap-1.5"
            >
              <Users className="w-3.5 h-3.5 text-violet-500" />
              {t(lang, 'شورای AI', 'AI Council')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ==================== SUB-PAGE 5: RISK, SECURITY, BACKUP & LOGS ====================
  if (section === 'risk_security') {
    return (
      <div className="max-w-2xl mx-auto space-y-4">
        <SubHeader
          title={t(lang, 'امنیت، ریسک و گزارش‌ها', 'Risk Guard & Activity Logs')}
          subtitle={t(lang, 'مدارشکن ضرر روزانه، توقف اضطراری و بکاپ', 'Circuit breaker, Kill Switch & Backup')}
        />

        <div className="tg-group">
          <div className="tg-row">
            <div>
              <div className="text-xs font-black text-main">{t(lang, 'محافظت ضد-MEV و ساندویچ', 'Anti-MEV Protection')}</div>
              <div className="text-[11px] text-dim">{t(lang, 'ارسال امن معاملات در برابر فرانت‌رانینگ', 'Protects swaps from sandwich bots')}</div>
            </div>
            <IosSwitch
              checked={session.antiMevProtection}
              accent="emerald"
              size="sm"
              onChange={(v) => void onUpdateMode({ antiMevProtection: v })}
            />
          </div>
          <div className="tg-row">
            <div>
              <div className="text-xs font-black text-main">{t(lang, 'نگهبان هوشمند ۲۴/۷ (AI Guardian)', '24/7 AI Auto Guardian')}</div>
              <div className="text-[11px] text-dim">{t(lang, 'قرنطینه خودکار تریدرهای مشکوک و قفل ریسک‌فری', 'Auto-quarantines suspicious traders')}</div>
            </div>
            <IosSwitch
              checked={session.aiAutoGuardianEnabled !== false}
              accent="blue"
              size="sm"
              onChange={(v) => void onUpdateMode({ aiAutoGuardianEnabled: v })}
            />
          </div>
          <div className="px-4 py-3 border-t border-[var(--line)] flex items-center justify-between gap-3">
            <label className="text-xs font-black text-main">{t(lang, 'سقف ضرر روزانه ($)', 'Daily Loss Limit ($)')}</label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                dir="ltr"
                value={dailyLoss}
                onChange={(e) => setDailyLoss(Number(e.target.value) || 0)}
                className="w-24 px-2.5 py-1.5 rounded-xl surface-soft border hairline text-xs font-black num text-main"
              />
              <button
                type="button"
                onClick={() => void onUpdateMode({ dailyLossLimitUsd: dailyLoss })}
                className="px-3 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-black"
              >
                {t(lang, 'ثبت', 'Save')}
              </button>
            </div>
          </div>
        </div>

        {/* Action Row: Always side-by-side in 2 columns! */}
        <div className="grid grid-cols-2 gap-2.5">
          {onExportBackup && (
            <button
              type="button"
              onClick={onExportBackup}
              className="py-2.5 px-3 rounded-2xl tg-group text-xs font-black text-main inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-4 h-4 text-blue-500" />
              {t(lang, 'خروجی بکاپ', 'Export Backup')}
            </button>
          )}
          {onImportBackup && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const txt = await file.text();
                  await onImportBackup(txt);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="py-2.5 px-3 rounded-2xl tg-group text-xs font-black text-main inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Upload className="w-4 h-4 text-emerald-500" />
                {t(lang, 'بازیابی بکاپ', 'Restore Backup')}
              </button>
            </>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {onOpenVerifyCard && (
            <button
              type="button"
              onClick={onOpenVerifyCard}
              className="py-2.5 px-3 rounded-2xl tg-group text-xs font-black text-main inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Award className="w-4 h-4 text-amber-500" />
              {t(lang, 'استعلام کارت سود', 'Verify Card')}
            </button>
          )}
          <button
            type="button"
            onClick={onKillSwitch}
            className="py-2.5 px-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <ShieldAlert className="w-4 h-4" />
            {t(lang, 'توقف اضطراری', 'Kill Switch')}
          </button>
        </div>

        {/* Full & Section-Level Trading Stats Reset */}
        <div className="tg-group p-4 space-y-3 border border-rose-500/25">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-sm font-black text-main flex items-center gap-1.5">
                <Trash2 className="w-4 h-4 text-rose-500" />
                <span>{t(lang, 'ریست آمار معاملات و بخش‌ها', 'Reset Trading & Section Statistics')}</span>
              </div>
              <div className="text-[11px] text-dim mt-0.5 leading-relaxed">
                {t(
                  lang,
                  'می‌توانید آمار تمام بخش‌ها را یکجا پاک کنید یا فقط آمار بخش دلخواه خود را بدون تغییر موجودی کیف‌پول صفر کنید.',
                  'Wipe all recorded trading stats at once or reset individual sections without altering wallet balances.'
                )}
              </div>
            </div>
          </div>

          {/* Full Reset Button */}
          {confirmResetScope !== 'all' ? (
            <button
              type="button"
              data-testid="reset-all-stats-btn"
              disabled={resettingScope !== null}
              onClick={() => setConfirmResetScope('all')}
              className="w-full py-2.5 px-3 rounded-2xl bg-rose-500/12 hover:bg-rose-500/20 border border-rose-500/35 text-rose-700 dark:text-rose-300 text-xs font-black inline-flex items-center justify-center gap-2 transition"
            >
              <Trash2 className="w-4 h-4" />
              {t(lang, 'پاک‌سازی و ریست کامل همه آمار معاملات', 'Reset All Trading Stats & Logs')}
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="confirm-reset-all-stats-btn"
                disabled={resettingScope === 'all'}
                onClick={() => void handleResetWalletStats('all')}
                className="flex-1 py-2.5 px-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {resettingScope === 'all' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                {t(lang, 'تایید پاک‌سازی کامل همه آمار', 'Confirm Full Stats Wipe')}
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetScope(null)}
                className="px-4 py-2.5 rounded-2xl surface-soft border hairline text-xs font-black text-main"
              >
                {t(lang, 'انصراف', 'Cancel')}
              </button>
            </div>
          )}

          {/* Granular Per-Section Reset Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            {(
              [
                {
                  scope: 'positions',
                  labelFa: 'معاملات، PnL و پوزیشن‌ها',
                  labelEn: 'Positions & PnL History',
                },
                {
                  scope: 'events',
                  labelFa: 'گزارش فعالیت ربات‌ها',
                  labelEn: 'Bot Activity Logs',
                },
                {
                  scope: 'journal',
                  labelFa: 'ژورنال معاملاتی',
                  labelEn: 'Trading Journal',
                },
                {
                  scope: 'profit_cards',
                  labelFa: 'کارت‌های سود صادرشده',
                  labelEn: 'Issued Profit Cards',
                },
                {
                  scope: 'security_logs',
                  labelFa: 'گزارش‌های ضداسکم و امنیت',
                  labelEn: 'Anti-Scam & Security Logs',
                },
              ] as Array<{ scope: StatsResetScope; labelFa: string; labelEn: string }>
            ).map((item) => {
              const isConfirming = confirmResetScope === item.scope;
              const isBusy = resettingScope === item.scope;
              return (
                <div
                  key={item.scope}
                  className="rounded-xl surface-soft border hairline px-3 py-2 flex items-center justify-between gap-2"
                >
                  <span className="text-[11px] font-bold text-main truncate">
                    {t(lang, item.labelFa, item.labelEn)}
                  </span>
                  {!isConfirming ? (
                    <button
                      type="button"
                      data-testid={`reset-scope-${item.scope}`}
                      disabled={resettingScope !== null}
                      onClick={() => setConfirmResetScope(item.scope)}
                      className="px-2.5 py-1 rounded-lg bg-rose-500/12 hover:bg-rose-500/20 text-rose-600 dark:text-rose-300 text-[10px] font-black shrink-0"
                    >
                      {t(lang, 'ریست', 'Reset')}
                    </button>
                  ) : (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        data-testid={`confirm-reset-scope-${item.scope}`}
                        disabled={isBusy}
                        onClick={() => void handleResetWalletStats(item.scope)}
                        className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-black inline-flex items-center gap-1"
                      >
                        {isBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                        {t(lang, 'تایید', 'Yes')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmResetScope(null)}
                        className="px-2 py-1 rounded-lg surface-card border hairline text-[10px] font-bold text-dim"
                      >
                        {t(lang, 'لغو', 'No')}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Compact Recent Bot Logs */}
        <div className="tg-group p-4 space-y-2">
          <div className="text-xs font-black text-main flex items-center gap-1.5">
            <Activity className="w-4 h-4 text-blue-500" />
            {t(lang, `آخرین گزارش‌های موتور (${events.length})`, `Recent Engine Logs (${events.length})`)}
          </div>
          <div className="space-y-1.5 max-h-[260px] overflow-y-auto">
            {events.slice(0, 20).map((ev) => (
              <div key={ev.id} className="p-2.5 rounded-xl surface-soft border hairline text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-extrabold text-main">{ev.title}</span>
                  <span className="text-[10px] text-dim num shrink-0">{fmtFullDateTime(ev.createdAt, !isFa)}</span>
                </div>
                <div className="text-dim mt-0.5 leading-relaxed">{ev.detail}</div>
                {ev.pnlUsd !== undefined && (
                  <div className={`num text-[10.5px] font-black mt-0.5 ${ev.pnlUsd >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                    {fmtSignedUsd(ev.pnlUsd)}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ==================== SUB-PAGE 6: APPEARANCE, SPEED & PWA INSTALL ====================
  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <SubHeader
        title={t(lang, 'ظاهر، زبان و نصب اپلیکیشن (PWA)', 'Appearance & PWA App')}
        subtitle={t(lang, 'تم، تومان زنده و نصب روی صفحه اصلی موبایل', 'Theme, Toman & Installable Mobile App')}
      />

      {/* PWA Install Card */}
      <div className="tg-group p-4 space-y-3 border-blue-500/35">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img src="/logo-sm.webp" alt="Dollarino" className="w-11 h-11 rounded-2xl shadow-sm shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-black text-main">
                {t(lang, 'نصب اپلیکیشن دلارینو (PWA)', 'Install Dollarino App (PWA)')}
              </div>
              <div className="text-[11px] text-dim">
                {isInstalled
                  ? t(lang, 'اپلیکیشن هم‌اکنون در حالت تمام‌صفحه روی دستگاه شما نصب است ✓', 'Installed & running in standalone mode ✓')
                  : t(lang, 'اجرای سریع تمام‌صفحه بدون نوار مرورگر با سرعت بالا روی موبایل', 'Fast full-screen standalone app on Android, iOS & Desktop')}
              </div>
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={isInstalled}
          onClick={() => void handleInstallPwa()}
          className="w-full py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black inline-flex items-center justify-center gap-2 disabled:opacity-60"
        >
          <Smartphone className="w-4 h-4" />
          {isInstalled
            ? t(lang, 'نصب شده است ✓', 'Already Installed ✓')
            : canPrompt
              ? t(lang, 'نصب فوری نسخه اپلیکیشن (PWA)', 'Install App Now (PWA)')
              : isIos
                ? t(lang, 'راهنمای نصب روی آیفون (iOS)', 'Install on iPhone (iOS Guide)')
                : t(lang, 'نصب روی صفحه اصلی موبایل / دسکتاپ', 'Install to Home Screen')}
        </button>

        {pwaNotice && (
          <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/30 text-[11px] font-bold text-main leading-relaxed">
            {pwaNotice}
          </div>
        )}
      </div>

      {/* Site & Browser Web Notifications Card (v3.0.0) */}
      <div className="tg-group p-4 space-y-3 border-emerald-500/30">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-emerald-600 text-white grid place-items-center shrink-0">
              <BellRing className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-xs sm:text-[13px] font-black text-main flex items-center gap-1.5 flex-wrap">
                <span>{t(lang, 'نوتفیکیشن سایت و مرورگر (Web Notifications)', 'Site & Browser Web Notifications')}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-black ${
                    notifPerm === 'granted'
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                      : notifPerm === 'denied'
                        ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {notifPerm === 'granted'
                    ? t(lang, 'مجاز ✓', 'Granted ✓')
                    : notifPerm === 'denied'
                      ? t(lang, 'مسدود', 'Blocked')
                      : t(lang, 'نیاز به مجوز', 'Pending')}
                </span>
              </div>
              <div className="text-[11px] text-dim mt-0.5">
                {t(
                  lang,
                  'ارسال هشدارهای زنده خرید/فروش ربات، قفل سود مرکب و هشدارهای اسکم حتی وقتی در تب دیگر هستید.',
                  'Receive instant browser/PWA notifications for live trades, compound locks & scam alerts.'
                )}
              </div>
            </div>
          </div>
          <IosSwitch
            checked={siteNotifOn && notifPerm === 'granted'}
            accent="emerald"
            size="sm"
            ariaLabel="Site Web Notifications"
            onChange={(v) => void handleToggleWebNotifications(v)}
          />
        </div>

        <button
          type="button"
          onClick={async () => {
            if (notifPerm !== 'granted') {
              await handleToggleWebNotifications(true);
              return;
            }
            const ok = await sendSiteNotification({
              title: t(lang, 'تست نوتفیکیشن دلارینو ولت ✓', 'Dollarino Wallet Test Notification ✓'),
              body: t(lang, 'سیستم اعلان مرورگر و اپلیکیشن PWA کاملاً فعال و آماده است.', 'Browser & PWA Web Notifications are active and working.'),
              force: true,
            });
            onNotify(
              ok
                ? t(lang, 'نوتفیکیشن تستی با موفقیت ارسال شد ✓', 'Test notification delivered ✓')
                : t(lang, 'مرورگر مجوز نمایش نوتفیکیشن را نداده است.', 'Browser notification permission not granted.'),
              ok ? 'success' : 'warn'
            );
          }}
          className="w-full py-2 rounded-xl surface-soft border hairline hover:border-emerald-500/40 text-xs font-black text-main inline-flex items-center justify-center gap-1.5"
        >
          <Bell className="w-3.5 h-3.5 text-emerald-500" />
          {t(lang, 'ارسال تست نوتفیکیشن مرورگر', 'Send Test Browser Notification')}
        </button>
      </div>

      {/* Display Toggles */}
      <div className="tg-group">
        <div className="tg-row">
          <div className="flex items-center gap-2.5">
            {dark ? <Moon className="w-4 h-4 text-blue-400" /> : <Sun className="w-4 h-4 text-amber-500" />}
            <div>
              <div className="text-xs font-black text-main">{t(lang, 'حالت تیره (Dark Mode)', 'Dark Mode')}</div>
              <div className="text-[11px] text-dim">{dark ? t(lang, 'تم شب فعال است', 'Dark theme active') : t(lang, 'تم روشن فعال است', 'Light theme active')}</div>
            </div>
          </div>
          <IosSwitch checked={dark} accent="blue" size="sm" onChange={() => onToggleTheme()} />
        </div>

        <div className="tg-row">
          <div className="flex items-center gap-2.5">
            <Globe className="w-4 h-4 text-sky-500" />
            <div>
              <div className="text-xs font-black text-main">{t(lang, 'زبان برنامه', 'Language')}</div>
              <div className="text-[11px] text-dim">{isFa ? 'فارسی (راست‌به‌چپ)' : 'English (LTR)'}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleLang}
            className="px-3 py-1 rounded-xl surface-soft border hairline text-xs font-black text-main"
          >
            {isFa ? 'English' : 'فارسی'}
          </button>
        </div>

        <div className="tg-row">
          <div className="flex items-center gap-2.5">
            <Zap className="w-4 h-4 text-emerald-500" />
            <div>
              <div className="text-xs font-black text-main">{t(lang, 'نمایش معادل تومانی زنده', 'Live Toman Equivalents')}</div>
              <div className="text-[11px] text-dim">{t(lang, 'نمایش قیمت تومانی در کنار مبالغ دلاری', 'Show IRT equivalent beside USD values')}</div>
            </div>
          </div>
          <IosSwitch checked={showToman} accent="emerald" size="sm" onChange={() => toggleToman()} />
        </div>

        <div className="tg-row">
          <div className="flex items-center gap-2.5">
            {hideBalances ? <EyeOff className="w-4 h-4 text-blue-500" /> : <Eye className="w-4 h-4 text-sub" />}
            <div>
              <div className="text-xs font-black text-main">{t(lang, 'حالت محرمانه موجودی‌ها', 'Hide Balances (Privacy)')}</div>
              <div className="text-[11px] text-dim">{t(lang, 'مخفی کردن اعداد موجودی روی صفحه', 'Mask wallet balances with dots')}</div>
            </div>
          </div>
          <IosSwitch checked={hideBalances} accent="blue" size="sm" onChange={() => onToggleHideBalances()} />
        </div>
      </div>
    </div>
  );
}
