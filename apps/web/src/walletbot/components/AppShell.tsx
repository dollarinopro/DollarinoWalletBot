import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Bell,
  CandlestickChart,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Eye,
  EyeOff,
  Globe,
  Home,
  Menu,
  Moon,
  Power,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sprout,
  Sun,
  Trophy,
  X,
} from 'lucide-react';
import type { WalletExecutionMode } from '@dollarino/core';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import { fmtUsd, shortAddr } from '../lib/format';
import { DollarinoBrandMark, WalletLogo } from './BrandLogos';
import { LiveTickerBar, type LiveTickerItem } from './LiveTickerBar';
import { IosSwitch } from './IosSwitch';

export type NavTab = 'wallet' | 'quant' | 'traders' | 'compound' | 'radar' | 'shield' | 'ai' | 'vault';

function LiquidDockSvg({ id }: { id: 'wallet' | 'quant' | 'traders' | 'radar' | 'vault' }) {
  if (id === 'quant') {
    // Pro Quant Terminal & Strategy Lab two-tone candlesticks icon
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" fill="var(--tab-a)" opacity=".24" />
        <path d="M7.5 5.5v13M12 4.5v15M16.5 6.5v11" stroke="var(--tab-a)" strokeWidth="1.6" strokeLinecap="round" />
        <rect x="6" y="8.5" width="3" height="6.5" rx="1.2" fill="var(--tab-b)" />
        <rect x="10.5" y="7" width="3" height="8" rx="1.2" fill="var(--tab-a)" />
        <rect x="15" y="9.5" width="3" height="5.5" rx="1.2" fill="var(--tab-b)" />
      </svg>
    );
  }
  if (id === 'wallet') {
    // Home (خانه) two-tone Cupertino icon
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M4 10.6 12 4l8 6.6V19a2 2 0 0 1-2 2h-3.8v-5.4a1.2 1.2 0 0 0-1.2-1.2h-2a1.2 1.2 0 0 0-1.2 1.2V21H6a2 2 0 0 1-2-2v-8.4Z"
          fill="var(--tab-a)"
        />
        <path
          d="M12 3.2 2.8 10.8a1 1 0 0 0 1.28 1.54L12 5.8l7.92 6.54a1 1 0 1 0 1.28-1.54L12 3.2Z"
          fill="var(--tab-b)"
        />
      </svg>
    );
  }
  if (id === 'traders') {
    // Traders (تریدرها) leaderboard bars icon
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" fill="var(--tab-a)" opacity=".28" />
        <rect x="6" y="12.8" width="2.9" height="5.7" rx="1.45" fill="var(--tab-b)" />
        <rect x="10.55" y="7" width="2.9" height="11.5" rx="1.45" fill="var(--tab-b)" />
        <rect x="15.1" y="10.2" width="2.9" height="8.3" rx="1.45" fill="var(--tab-b)" />
      </svg>
    );
  }
  if (id === 'radar') {
    // DEX Radar (رادار دکس) — Precision Crosshair / Target (نشونه‌گیری) icon!
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="7.5" fill="none" stroke="var(--tab-a)" strokeWidth="2.1" />
        <circle cx="12" cy="12" r="2.7" fill="var(--tab-b)" />
        <path
          d="M12 2.2v3.3M12 18.5v3.3M2.2 12h3.3M18.5 12h3.3"
          stroke="var(--tab-b)"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  // Settings (تنظیمات) — Precision Gear & Sliders icon
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 8.6A3.4 3.4 0 1 0 12 15.4 3.4 3.4 0 1 0 12 8.6ZM19.4 13a7.6 7.6 0 0 0 .06-1 7.6 7.6 0 0 0-.06-1l2.1-1.6a.5.5 0 0 0 .12-.64l-2-3.46a.5.5 0 0 0-.61-.22l-2.48 1a7.4 7.4 0 0 0-1.72-1l-.38-2.64A.5.5 0 0 0 13.94 2h-3.88a.5.5 0 0 0-.49.44l-.38 2.64a7.4 7.4 0 0 0-1.72 1l-2.48-1a.5.5 0 0 0-.61.22l-2 3.46a.5.5 0 0 0 .12.64L4.6 11a7.6 7.6 0 0 0-.06 1 7.6 7.6 0 0 0 .06 1l-2.1 1.6a.5.5 0 0 0-.12.64l2 3.46a.5.5 0 0 0 .61.22l2.48-1a7.4 7.4 0 0 0 1.72 1l.38 2.64a.5.5 0 0 0 .49.44h3.88a.5.5 0 0 0 .49-.44l.38-2.64a7.4 7.4 0 0 0 1.72-1l2.48 1a.5.5 0 0 0 .61-.22l2-3.46a.5.5 0 0 0-.12-.64L19.4 13Z"
        fill="var(--tab-a)"
      />
      <circle cx="12" cy="12" r="2.6" fill="var(--tab-b)" />
    </svg>
  );
}

function LiquidGlassDock({
  lang,
  page,
  isRunning,
  onNavigate,
  onToggleBot,
}: {
  lang: Lang;
  page: NavTab;
  isRunning: boolean;
  onNavigate: (p: NavTab) => void;
  onToggleBot: () => void;
}) {
  const isFa = lang === 'fa';
  const shellRef = useRef<HTMLDivElement | null>(null);
  const glassRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const shapeClipRef = useRef<SVGPathElement | null>(null);
  const innerRef = useRef<SVGPathElement | null>(null);
  const hairRef = useRef<SVGPathElement | null>(null);
  const edgeRef = useRef<SVGPathElement | null>(null);
  const arcRef = useRef<SVGPathElement | null>(null);
  const indRef = useRef<HTMLSpanElement | null>(null);
  const btnRefs = useRef<Partial<Record<NavTab, HTMLButtonElement | null>>>({
    wallet: null,
    traders: null,
    radar: null,
    vault: null,
  });
  const initRef = useRef(false);

  const drawShape = useCallback(() => {
    const shell = shellRef.current;
    const glass = glassRef.current;
    const svg = svgRef.current;
    if (!shell || !glass || !svg) return;
    const W = shell.clientWidth;
    const H = shell.clientHeight;
    if (W <= 0 || H <= 0) return;

    const R = 28;
    const cx = W / 2;
    const top = `M0 ${R}A${R} ${R} 0 0 1 ${R} 0H${cx - 72}C${cx - 52} 0 ${cx - 41} 10 ${cx - 41} 24A41 41 0 0 0 ${cx + 41} 24C${cx + 41} 10 ${cx + 52} 0 ${cx + 72} 0H${W - R}A${R} ${R} 0 0 1 ${W} ${R}`;
    const open = `M0 ${H + 4}V${R}${top.slice(`M0 ${R}`.length)}V${H + 4}`;
    const closed = `${top}V${H + 200}H0Z`;

    glass.style.clipPath = `path('${closed}')`;
    (glass.style as unknown as { webkitClipPath?: string }).webkitClipPath = `path('${closed}')`;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    shapeClipRef.current?.setAttribute('d', closed);
    innerRef.current?.setAttribute('d', open);
    hairRef.current?.setAttribute('d', open);
    edgeRef.current?.setAttribute('d', open);
    arcRef.current?.setAttribute('d', `M${cx - 33} 48.3A41 41 0 0 0 ${cx + 33} 48.3`);
  }, []);

  const moveInd = useCallback(
    (animate = true) => {
      const ind = indRef.current;
      const shell = shellRef.current;
      const btn = btnRefs.current[page];
      if (!ind || !shell) return;
      if (!btn) {
        ind.style.opacity = '0';
        return;
      }
      const s = shell.getBoundingClientRect();
      const b = btn.getBoundingClientRect();
      if (s.width <= 0 || b.width <= 0) return;
      const x = b.left - s.left + (b.width - ind.offsetWidth) / 2;
      if (!animate) ind.classList.add('no-anim');
      ind.style.opacity = '1';
      ind.style.transform = `translateX(${Math.round(x)}px)`;
      if (!animate) {
        void ind.offsetWidth;
        ind.classList.remove('no-anim');
      }
    },
    [page]
  );

  useEffect(() => {
    drawShape();
    moveInd(initRef.current);
    initRef.current = true;
    const ro =
      typeof ResizeObserver !== 'undefined' && shellRef.current
        ? new ResizeObserver(() => {
            drawShape();
            moveInd(false);
          })
        : null;
    if (ro && shellRef.current) ro.observe(shellRef.current);
    return () => ro?.disconnect();
  }, [drawShape, moveInd]);

  const leftPair: Array<{ id: 'wallet' | 'quant' | 'traders' | 'radar' | 'vault'; label: string }> = isFa
    ? [
        { id: 'radar', label: 'رادار دکس' },
        { id: 'quant', label: 'کوانت' },
      ]
    : [
        { id: 'wallet', label: 'Home' },
        { id: 'quant', label: 'Quant' },
      ];

  const rightPair: Array<{ id: 'wallet' | 'quant' | 'traders' | 'radar' | 'vault'; label: string }> = isFa
    ? [
        { id: 'traders', label: 'تریدرها' },
        { id: 'wallet', label: 'خانه' },
      ]
    : [
        { id: 'traders', label: 'Traders' },
        { id: 'radar', label: 'DEX Radar' },
      ];

  return (
    <nav className="lg:hidden liquid-shell" ref={shellRef} aria-label={isFa ? 'ناوبری اصلی' : 'Main navigation'}>
      <div className="dock-glass-body" ref={glassRef} />
      <svg className="dock-rim" ref={svgRef} fill="none" aria-hidden="true">
        <defs>
          <clipPath id="dwDockClip">
            <path ref={shapeClipRef} />
          </clipPath>
          <filter id="dwBlurRim" x="-10%" y="-40%" width="120%" height="180%">
            <feGaussianBlur stdDeviation="3.5" />
          </filter>
          <linearGradient id="dwRimGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--rim)" stopOpacity=".4" />
            <stop offset="28%" stopColor="var(--rim)" stopOpacity=".95" />
            <stop offset="50%" stopColor="var(--rim)" stopOpacity=".55" />
            <stop offset="72%" stopColor="var(--rim)" stopOpacity=".95" />
            <stop offset="100%" stopColor="var(--rim)" stopOpacity=".4" />
          </linearGradient>
        </defs>
        <g clipPath="url(#dwDockClip)">
          <path ref={innerRef} stroke="var(--rim)" strokeOpacity=".42" strokeWidth="10" filter="url(#dwBlurRim)" />
        </g>
        <path ref={hairRef} stroke="var(--hairline-glass)" strokeWidth="1" />
        <path ref={edgeRef} stroke="url(#dwRimGrad)" strokeWidth="2.8" strokeLinecap="round" />
        <path ref={arcRef} stroke="var(--rim-soft)" strokeWidth="2.2" strokeLinecap="round" />
      </svg>

      {/* Center Concentric Liquid-Glass Dollarino Bot Power FAB */}
      <button
        type="button"
        onClick={onToggleBot}
        aria-label={isRunning ? (isFa ? 'توقف ربات ۲۴/۷' : 'Pause 24/7 Bot') : isFa ? 'شروع ربات ۲۴/۷' : 'Start 24/7 Bot'}
        title={isRunning ? (isFa ? 'ربات ۲۴/۷ روشن است (لمس برای توقف)' : '24/7 Bot ON') : isFa ? 'روشن کردن ربات ۲۴/۷' : 'Start 24/7 Bot'}
        className="dock-fab z-20"
        style={{
          background: isRunning
            ? 'linear-gradient(155deg, rgba(16, 185, 129, 0.25), rgba(8, 42, 136, 0.96)), radial-gradient(circle at center, #0a36a8 0%, #051646 100%)'
            : 'linear-gradient(155deg, rgba(255, 255, 255, 0.72), rgba(226, 232, 240, 0.45)), radial-gradient(circle at center, #475569 0%, #1e293b 100%)',
          border: isRunning ? '3px solid #10B981' : '2px solid rgba(255, 255, 255, 0.88)',
          boxShadow: isRunning
            ? '0 0 0 3px rgba(16, 185, 129, 0.26), 0 12px 26px rgba(16, 185, 129, 0.48), inset 0 2px 3px rgba(255, 255, 255, 0.45)'
            : '0 8px 22px rgba(25, 45, 90, 0.24), inset 0 2px 3px rgba(255, 255, 255, 0.8)',
        }}
      >
        <img
          src="/logo-sm.webp"
          alt="Dollarino Bot"
          className={`w-[44px] h-[44px] rounded-full object-contain transition-all duration-300 select-none ${
            isRunning ? 'scale-105' : 'grayscale contrast-125 opacity-75'
          }`}
        />
        {isRunning && (
          <span className="absolute -top-0.5 right-0.5 w-3.5 h-3.5 rounded-full bg-[#10B981] border-2 border-[var(--panel)] shadow-sm live-dot" />
        )}
      </button>

      <div className="dock-tabs" role="tablist">
        <div className="dock-pair">
          {leftPair.map((tab) => (
            <button
              key={tab.id}
              ref={(el) => {
                btnRefs.current[tab.id] = el;
              }}
              type="button"
              role="tab"
              aria-selected={page === tab.id}
              onClick={() => onNavigate(tab.id)}
              className="liquid-tab"
            >
              <LiquidDockSvg id={tab.id} />
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
        <div aria-hidden="true" />
        <div className="dock-pair">
          {rightPair.map((tab) => (
            <button
              key={tab.id}
              ref={(el) => {
                btnRefs.current[tab.id] = el;
              }}
              type="button"
              role="tab"
              aria-selected={page === tab.id}
              onClick={() => onNavigate(tab.id)}
              className="liquid-tab"
            >
              <LiquidDockSvg id={tab.id} />
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      </div>
      <span className="dock-ind" ref={indRef} aria-hidden="true" />
    </nav>
  );
}

export function AppShell({
  lang,
  dark,
  page,
  walletAddress,
  walletLabel,
  isWalletConnected = false,
  alertsCount = 0,
  vaultBalanceUsd,
  activeRulesCount,
  openPositionsCount,
  compoundPlanActive,
  autoLoopEnabled,
  activeEngineSummary,
  executionMode,
  hideBalances = false,
  tickerItems,
  onNavigate,
  onToggleTheme,
  onToggleLang,
  onToggleHideBalances,
  onOpenConnect,
  onOpenAlerts,
  onOpenCommandPalette,
  onToggleBot,
  onChangeExecutionMode,
  onKillSwitch,
  onSelectTickerItem,
  sidebarUserSlot,
  headerAdminSlot,
  embedded = false,
  children,
}: {
  lang: Lang;
  dark: boolean;
  page: NavTab;
  walletAddress: string;
  walletLabel?: string;
  isWalletConnected?: boolean;
  walletsCount?: number;
  alertsCount?: number;
  vaultBalanceUsd: number;
  activeRulesCount: number;
  openPositionsCount: number;
  compoundPlanActive?: boolean;
  autoLoopEnabled: boolean;
  activeEngineSummary?: string;
  executionMode: WalletExecutionMode;
  hideBalances?: boolean;
  tickerItems: LiveTickerItem[];
  onNavigate: (p: NavTab) => void;
  onToggleTheme: () => void;
  onToggleLang: () => void;
  onToggleHideBalances?: () => void;
  onOpenConnect: () => void;
  onOpenAlerts?: () => void;
  onOpenCommandPalette: () => void;
  onToggleBot: () => void;
  onChangeExecutionMode?: (mode: WalletExecutionMode) => void;
  onKillSwitch: () => void;
  onSelectTickerItem?: (item: LiveTickerItem) => void;
  sidebarUserSlot?: ReactNode;
  headerAdminSlot?: ReactNode;
  embedded?: boolean;
  children: ReactNode;
}) {
  const isFa = lang === 'fa';
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems: Array<{ id: NavTab; label: string; desc: string; icon: typeof Home; badge?: number }> = [
    {
      id: 'wallet',
      label: t(lang, 'خانه و کیف‌پول', 'Home & Wallet'),
      desc: isFa ? 'کیف‌پول، خزانه‌ها و پوزیشن‌ها' : 'Wallet, Vaults & live positions',
      icon: Home,
      badge: openPositionsCount > 0 ? openPositionsCount : undefined,
    },
    {
      id: 'quant',
      label: t(lang, 'ترمینال کوانت و Perp', 'Quant Desk & Perp'),
      desc: isFa ? 'سوپرچارت، ۶ استراتژی جدید و بک‌تست' : 'SuperChart, 6 New Engines & Perp DEX',
      icon: CandlestickChart,
    },
    {
      id: 'traders',
      label: t(lang, 'تریدرها', 'Traders'),
      desc: isFa ? 'کپی‌ترید هوشمند، سود مرکب و اجماع AI' : 'Smart Copy-Trade, Compound & AI',
      icon: Trophy,
    },
    {
      id: 'compound',
      label: t(lang, 'سود مرکب ۷۰/۲۰/۱۰', 'Compound 70/20/10'),
      desc: isFa ? 'برنامه‌ریز پله‌ای و قفل سود خودکار' : 'Stepwise Compound Hunter & Profit Lock',
      icon: Sprout,
    },
    {
      id: 'radar',
      label: t(lang, 'رادار دکس', 'DEX Radar'),
      desc: isFa ? 'رادار زنده دکس، اسکلپ و سود مرکب' : 'Live DEX Radar, Scalp & Compound',
      icon: Crosshair,
    },
    {
      id: 'shield',
      label: t(lang, 'سپر ضداسکم', 'Anti-Scam Shield'),
      desc: isFa ? 'میم‌کوین، ارزها، تریدرهای مشکوک و اسپم' : 'Memes, tokens, scam traders & spam',
      icon: ShieldCheck,
    },
    {
      id: 'ai',
      label: t(lang, 'همکار AI و ژورنال', 'AI & Journal'),
      desc: isFa ? 'تحلیلگر انسان‌گونه + ژورنال معاملات' : 'AI Coworker + Smart Trading Journal',
      icon: Sparkles,
    },
    {
      id: 'vault',
      label: t(lang, 'تنظیمات', 'Settings'),
      desc: isFa ? 'موجودی دمو، استراتژی‌ها، سود مرکب AI و PWA' : 'Demo Balance, Bots, AI Compound & PWA',
      icon: Settings,
      badge: activeRulesCount > 0 ? activeRulesCount : undefined,
    },
  ];

  const renderSidebarContent = (expanded: boolean) => (
    <div className="flex flex-col h-full">
      {/* Liquid Glass Brand Pod */}
      <div
        className={`flex items-center ${
          expanded ? 'justify-between p-2.5' : 'justify-center p-2'
        } mb-3.5 rounded-2xl border border-[var(--glass-border)] shadow-sm relative overflow-hidden`}
        style={{
          background:
            'linear-gradient(135deg, rgba(37,99,235,0.14) 0%, rgba(16,185,129,0.08) 55%, rgba(255,255,255,0.04) 100%)',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.22)',
        }}
      >
        <button
          type="button"
          onClick={() => {
            onNavigate('wallet');
            setMobileMenuOpen(false);
          }}
          className="flex items-center gap-2.5 text-start group min-w-0"
        >
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-blue-600/25 to-emerald-500/15 border border-white/25 grid place-items-center shrink-0 shadow-md">
            <DollarinoBrandMark size={30} glow />
          </div>
          {expanded && (
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-black text-[14.5px] text-main tracking-tight truncate">
                  {t(lang, 'دلارینو کوانت پرو', 'Dollarino Quant OS')}
                </span>
                <span className="text-[9px] font-black px-1.5 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-500/35 text-emerald-600 dark:text-emerald-300">
                  v4.0
                </span>
              </div>
              <div className="text-[10px] text-dim truncate">
                {isFa ? 'ترمینال کوانت · کپی‌ترید · رادار دکس' : 'Quant Desk · CopyVault · DEX Radar'}
              </div>
            </div>
          )}
        </button>

        {expanded && (
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            title={isFa ? 'جمع‌کردن منو' : 'Collapse sidebar'}
            className="hidden lg:grid w-7 h-7 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 place-items-center text-sub hover:text-main shrink-0 transition"
          >
            {isFa ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        )}
      </div>

      {!expanded && (
        <button
          type="button"
          onClick={() => setSidebarOpen(true)}
          title={isFa ? 'بازکردن منو' : 'Expand sidebar'}
          className="mx-auto mb-3 w-9 h-9 rounded-xl surface-soft border border-[var(--glass-border)] grid place-items-center text-dim hover:text-main shadow-sm transition"
        >
          {isFa ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        </button>
      )}

      {/* Sleek Liquid Glass Nav Pills */}
      <nav className="space-y-1.5 flex-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = page === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onNavigate(item.id);
                setMobileMenuOpen(false);
              }}
              title={!expanded ? item.label : undefined}
              className={`group w-full flex items-center ${
                expanded ? 'justify-between px-2.5 py-2' : 'justify-center p-2.5 relative'
              } rounded-2xl transition-all duration-200 text-start cursor-pointer ${
                active
                  ? 'text-white shadow-[0_10px_24px_-8px_rgba(37,99,235,0.65)] border border-white/25'
                  : 'text-sub hover:text-main hover:bg-white/10 dark:hover:bg-white/[0.06] border border-transparent hover:border-[var(--glass-border)]'
              }`}
              style={
                active
                  ? {
                      background:
                        'linear-gradient(135deg, rgba(37,99,235,0.96) 0%, rgba(29,78,216,0.92) 55%, rgba(14,165,233,0.88) 100%)',
                      boxShadow:
                        'inset 0 1px 0 rgba(255,255,255,0.35), 0 10px 24px -8px rgba(37,99,235,0.6)',
                    }
                  : undefined
              }
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`w-8 h-8 rounded-xl grid place-items-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${
                    active
                      ? 'bg-white/20 text-white shadow-inner'
                      : 'surface-soft border border-[var(--glass-border)] text-sub group-hover:text-main'
                  }`}
                >
                  <Icon className="w-[16px] h-[16px]" />
                </span>
                {expanded && (
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold truncate">{item.label}</div>
                    <div className={`text-[10px] truncate ${active ? 'text-white/85' : 'text-dim'}`}>
                      {item.desc}
                    </div>
                  </div>
                )}
              </div>
              {item.badge !== undefined && (
                <span
                  className={`${
                    expanded ? '' : 'absolute -top-0.5 -end-0.5'
                  } text-[10px] font-black num px-1.5 py-0.5 rounded-full ${
                    active ? 'bg-white/25 text-white' : 'bg-blue-500/15 text-blue-600 dark:text-sky-300'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {expanded && (
        <div className="mt-4 space-y-2.5 pt-3 border-t border-[var(--glass-border)]">
          <div
            className="rounded-2xl p-3 border border-[var(--glass-border)] space-y-2 relative overflow-hidden"
            style={{
              background:
                'linear-gradient(155deg, rgba(255,255,255,0.08) 0%, rgba(37,99,235,0.06) 100%)',
              boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.2)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                    autoLoopEnabled ? 'bg-emerald-500 live-dot' : 'bg-amber-500'
                  }`}
                />
                <span className="text-[11px] font-extrabold text-main">
                  {autoLoopEnabled
                    ? isFa
                      ? 'ربات ابری ۲۴/۷ فعال'
                      : '24/7 Cloud Bot ON'
                    : isFa
                      ? 'ربات ۲۴/۷ متوقف'
                      : '24/7 Bot Paused'}
                </span>
              </div>
              <span className="text-[9px] font-black px-2 py-0.5 rounded-full bg-blue-500/15 border border-blue-500/30 text-blue-600 dark:text-sky-300">
                {executionMode === 'paper' ? 'PAPER' : 'LIVE'}
              </span>
            </div>

            <div className="flex items-center justify-between text-[11px] text-dim">
              <span>{isFa ? 'خزانه آزاد:' : 'Free Vault:'}</span>
              <span className="num font-black text-main">{hideBalances ? '•••••' : fmtUsd(vaultBalanceUsd)}</span>
            </div>

            {activeEngineSummary && (
              <div className="text-[10px] font-bold text-blue-600 dark:text-sky-300 truncate pt-0.5">
                {activeEngineSummary}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--glass-border)]">
              <span className="text-[11px] font-extrabold text-main inline-flex items-center gap-1.5">
                <Power className={`w-3.5 h-3.5 ${autoLoopEnabled ? 'text-emerald-500' : 'text-dim'}`} />
                {autoLoopEnabled ? (isFa ? 'خودکار ۲۴/۷' : '24/7 Auto') : isFa ? 'متوقف' : 'Paused'}
              </span>
              <IosSwitch
                checked={autoLoopEnabled}
                accent="emerald"
                size="sm"
                ariaLabel={isFa ? 'ربات ۲۴/۷' : '24/7 Bot'}
                onChange={() => onToggleBot()}
              />
            </div>

            {onToggleHideBalances && (
              <button
                type="button"
                onClick={onToggleHideBalances}
                className="w-full flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--glass-border)] text-[11px] font-bold text-sub hover:text-main transition cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  {hideBalances ? <EyeOff className="w-3.5 h-3.5 text-blue-500" /> : <Eye className="w-3.5 h-3.5" />}
                  {isFa ? 'حالت محرمانه موجودی' : 'Hide Balances'}
                </span>
                <span className="text-[10px] font-black text-blue-500">
                  {hideBalances ? (isFa ? 'روشن' : 'ON') : isFa ? 'خاموش' : 'OFF'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleLang}
              className="w-full flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--glass-border)] text-[11px] font-bold text-sub hover:text-main transition cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-[var(--gold)]" />
                {isFa ? 'تغییر زبان (فارسی / EN)' : 'Language (EN / فارسی)'}
              </span>
              <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-blue-500/12 text-blue-600 dark:text-sky-300">
                {isFa ? 'EN' : 'FA'}
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              onOpenConnect();
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl surface-soft border border-[var(--glass-border)] hover:border-[var(--line-strong)] transition shadow-sm"
          >
            <div className="flex items-center gap-2 min-w-0">
              <WalletLogo wallet="universal" size={22} />
              <span className="num text-[11px] font-bold text-main truncate">
                {shortAddr(walletAddress)}
              </span>
            </div>
            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0 live-dot" />
          </button>

          {sidebarUserSlot}

          <div className="lg:hidden grid grid-cols-2 gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenCommandPalette();
              }}
              className="py-2 px-2 rounded-xl surface-soft border border-[var(--glass-border)] text-[11px] font-bold text-main inline-flex items-center justify-center gap-1"
            >
              <Search className="w-3.5 h-3.5 text-[var(--gold)]" />
              {t(lang, 'جستجو', 'Search')}
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onKillSwitch();
              }}
              className="py-2 px-2 rounded-xl bg-rose-500/12 border border-rose-500/25 text-rose-acc text-[11px] font-extrabold inline-flex items-center justify-center gap-1"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              {t(lang, 'توقف اضطراری', 'Kill Switch')}
            </button>
          </div>
        </div>
      )}
    </div>
  );

  if (embedded) {
    return (
      <div dir={isFa ? 'rtl' : 'ltr'} className="space-y-4">
        {/* Unified Embedded Sub-Navigation + Multi-Chain Wallet & Vault Action Bar */}
        <div className="panel rounded-3xl p-3 sm:p-4 border hairline space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {navItems.map((it) => {
                const Icon = it.icon;
                const active = page === it.id;
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => onNavigate(it.id)}
                    className={`px-3 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1.5 transition cursor-pointer ${
                      active
                        ? 'btn-gold shadow-sm'
                        : 'surface-soft border hairline text-sub hover:text-main'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{it.label}</span>
                    {it.badge !== undefined && (
                      <span className="px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-500 text-[10px] font-black num">
                        {it.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onChangeExecutionMode && (
                <div className="inline-flex items-center p-0.5 rounded-full surface-soft border border-[var(--line-strong)]">
                  <button
                    type="button"
                    onClick={() => {
                      if (executionMode !== 'paper') onChangeExecutionMode('paper');
                    }}
                    className={`px-3 h-7 rounded-full text-[11px] font-black transition cursor-pointer ${
                      executionMode === 'paper' ? 'bg-amber-500 text-slate-950 shadow-sm' : 'text-sub hover:text-main'
                    }`}
                  >
                    {t(lang, 'خزانه دمو', 'Paper Vault')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (executionMode !== 'live_vault') onChangeExecutionMode('live_vault');
                    }}
                    className={`px-3 h-7 rounded-full text-[11px] font-black transition cursor-pointer inline-flex items-center gap-1 ${
                      executionMode === 'live_vault' ? 'bg-emerald-600 text-white shadow-sm' : 'text-sub hover:text-main'
                    }`}
                  >
                    {t(lang, 'خزانه واقعی آن‌چین', 'Live Vault')}
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={onOpenConnect}
                className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full border text-xs font-black transition cursor-pointer ${
                  isWalletConnected
                    ? 'bg-emerald-500/20 border-emerald-500/65 text-emerald-600 dark:text-emerald-300'
                    : 'surface-soft border-[var(--line)] hover:border-[var(--line-strong)] text-main'
                }`}
              >
                <WalletLogo wallet="universal" size={16} />
                <span className="truncate max-w-[140px]">
                  {isWalletConnected
                    ? walletLabel || shortAddr(walletAddress)
                    : t(lang, 'اتصال ۱۲ کیف‌پول (SOL/EVM/TRON)', 'Connect Multi-Chain Wallet')}
                </span>
              </button>

              <button
                type="button"
                onClick={onKillSwitch}
                className="h-8 px-2.5 rounded-xl bg-rose-500/12 border border-rose-500/30 text-rose-500 text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>{t(lang, 'توقف اضطراری', 'Kill Switch')}</span>
              </button>
            </div>
          </div>
        </div>

        <div key={page} className="tab-enter">
          {children}
        </div>
      </div>
    );
  }

  return (
    <div dir={isFa ? 'rtl' : 'ltr'} className="min-h-screen app-shell flex flex-col overflow-x-clip">
      <div className="flex-1 flex min-w-0">
        {/* Desktop Collapsible Liquid Glass Sidebar */}
        <aside
          className={`hidden lg:flex flex-col sticky top-0 h-[100dvh] shrink-0 border-e border-[var(--glass-border)] backdrop-blur-2xl transition-[width] duration-300 ease-out z-30 ${
            sidebarOpen ? 'w-[272px] p-4 overflow-y-auto' : 'w-[76px] px-2 py-3 overflow-hidden'
          }`}
          style={{
            background: 'var(--header-glass)',
            boxShadow: 'inset -1px 0 0 rgba(255,255,255,0.14), 8px 0 32px -18px rgba(15,23,42,0.28)',
          }}
        >
          {renderSidebarContent(sidebarOpen)}
        </aside>

        {/* Mobile Slide-Over Liquid Glass Drawer */}
        <div
          className={`lg:hidden fixed inset-0 z-50 transition-opacity duration-300 ${
            mobileMenuOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
          aria-hidden={!mobileMenuOpen}
        >
          <div className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm" onClick={() => setMobileMenuOpen(false)} />
          <aside
            className={`relative z-10 w-[286px] max-w-[85vw] h-full p-4 border-e border-[var(--glass-border)] backdrop-blur-2xl overflow-y-auto shadow-2xl transition-transform duration-300 ease-out ${
              mobileMenuOpen ? 'translate-x-0' : isFa ? 'translate-x-full' : '-translate-x-full'
            }`}
            style={{
              background: 'var(--header-glass)',
              boxShadow: 'inset -1px 0 0 rgba(255,255,255,0.18), 0 24px 60px rgba(0,0,0,0.45)',
            }}
          >
            {renderSidebarContent(true)}
          </aside>
        </div>

        {/* Right Workspace Column */}
        <div className="flex-1 flex flex-col min-w-0 overflow-x-clip">
          {/* Unified Sticky Frosted Header
              Mobile (< sm): Right = Menu + Bell + Shield | Center = Demo/Real Switcher | Left = Search + Theme + Wallet
              Desktop (>= sm): Right = Menu(<lg) + Bell + Demo/Real | Center = Wide Search Bar | Left = Theme + Wallet */}
          <header
            className="sticky top-0 z-40 border-b border-[var(--glass-border)] shadow-sm"
            style={{ background: 'var(--bg)' }}
          >
            <div className="mx-auto w-full max-w-[1380px] px-2.5 sm:px-5 h-14 sm:h-[60px] flex items-center justify-between gap-1.5 sm:gap-3">
              {/* RIGHT ZONE (Start in RTL): Menu + Notifications + Anti-Scam (mobile) + Demo/Real (Desktop only!) */}
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen((v) => !v)}
                  aria-label="Menu"
                  className="lg:hidden h-9 w-9 grid place-items-center rounded-xl surface-soft text-main shrink-0 cursor-pointer"
                >
                  {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
                </button>

                {onOpenAlerts && (
                  <button
                    type="button"
                    onClick={onOpenAlerts}
                    aria-label="Alerts"
                    title={t(lang, 'اعلان‌ها و نوتفیکیشن سایت', 'Notifications & Web Alerts')}
                    className="relative h-9 w-9 grid place-items-center rounded-xl surface-soft hover:border-[var(--line-strong)] text-main transition shrink-0 cursor-pointer"
                  >
                    <Bell className="w-4 h-4" />
                    {alertsCount > 0 && (
                      <span className="absolute -top-1 -end-1 min-w-[16px] h-4 px-1 rounded-full bg-blue-600 text-white text-[9px] font-black grid place-items-center num">
                        {alertsCount}
                      </span>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onNavigate('shield')}
                  aria-label={t(lang, 'سپر ضداسکم', 'Anti-Scam Shield')}
                  title={t(lang, 'تب سپر ضداسکم (میم، ارز، تریدر و اسپم)', 'Anti-Scam Shield (Memes, Tokens & Traders)')}
                  className={`lg:hidden h-9 w-9 sm:w-auto sm:px-2 inline-flex items-center justify-center gap-1 rounded-xl border text-[10.5px] font-black transition shrink-0 cursor-pointer ${
                    page === 'shield'
                      ? 'bg-emerald-600 text-white border-emerald-500 shadow-sm'
                      : 'surface-soft border-[var(--line)] text-emerald-600 dark:text-emerald-400 hover:border-emerald-500/50'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">{t(lang, 'ضداسکم', 'Shield')}</span>
                </button>

                {/* Desktop Demo/Real Switcher (>= sm stays in right zone) */}
                {onChangeExecutionMode && (
                  <div
                    role="group"
                    aria-label={t(lang, 'تغییر حساب دمو و واقعی', 'Switch Demo or Live Account')}
                    className="hidden sm:inline-flex items-center p-0.5 rounded-full surface-soft border border-[var(--line-strong)] shrink-0"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (executionMode !== 'paper') onChangeExecutionMode('paper');
                      }}
                      className={`px-3 h-7 rounded-full text-[11px] font-black transition cursor-pointer whitespace-nowrap ${
                        executionMode === 'paper'
                          ? 'bg-amber-500 text-slate-950 shadow-sm'
                          : 'text-sub hover:text-main'
                      }`}
                    >
                      {t(lang, 'دمو', 'Demo')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (executionMode !== 'live_vault') onChangeExecutionMode('live_vault');
                      }}
                      className={`px-3 h-7 rounded-full text-[11px] font-black transition cursor-pointer whitespace-nowrap inline-flex items-center gap-1 ${
                        executionMode === 'live_vault'
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'text-sub hover:text-main'
                      }`}
                    >
                      {executionMode === 'live_vault' && (
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-200 animate-pulse" />
                      )}
                      {t(lang, 'واقعی', 'Real')}
                    </button>
                  </div>
                )}
              </div>

              {/* CENTER ZONE:
                  Mobile (< sm): Demo / Real Switcher centered!
                  Desktop (>= sm): Full Search Bar */}
              <div className="flex-1 flex justify-center min-w-0 px-0.5 sm:px-2">
                {onChangeExecutionMode && (
                  <div
                    role="group"
                    data-testid="mobile-demo-real-center"
                    aria-label={t(lang, 'تغییر حساب دمو و واقعی', 'Switch Demo or Live Account')}
                    className="sm:hidden inline-flex items-center p-0.5 rounded-full surface-soft border border-[var(--line-strong)] shrink-0"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (executionMode !== 'paper') onChangeExecutionMode('paper');
                      }}
                      className={`px-2.5 h-7 rounded-full text-[10.5px] font-black transition cursor-pointer whitespace-nowrap ${
                        executionMode === 'paper'
                          ? 'bg-amber-500 text-slate-950 shadow-sm'
                          : 'text-sub hover:text-main'
                      }`}
                    >
                      {t(lang, 'دمو', 'Demo')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (executionMode !== 'live_vault') onChangeExecutionMode('live_vault');
                      }}
                      className={`px-2.5 h-7 rounded-full text-[10.5px] font-black transition cursor-pointer whitespace-nowrap inline-flex items-center gap-1 ${
                        executionMode === 'live_vault'
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'text-sub hover:text-main'
                      }`}
                    >
                      {executionMode === 'live_vault' && (
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-200 animate-pulse" />
                      )}
                      {t(lang, 'واقعی', 'Real')}
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={onOpenCommandPalette}
                  aria-label={t(lang, 'جستجو', 'Search')}
                  className="hidden sm:flex w-full max-w-[440px] items-center justify-between gap-2 panel rounded-2xl px-3.5 h-9 text-xs text-dim hover:border-[var(--line-strong)] transition cursor-pointer min-w-0"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <Search className="w-3.5 h-3.5 shrink-0 text-blue-500/80" />
                    <span className="truncate text-[11px] sm:text-xs font-medium">
                      {isFa ? 'جستجوی تریدر، توکن یا آدرس...' : 'Search trader, token, or address...'}
                    </span>
                  </span>
                  <kbd
                    dir="ltr"
                    className="hidden md:inline-block text-[10px] border hairline rounded-md px-1.5 py-0.5 font-mono shrink-0"
                  >
                    ⌘K
                  </kbd>
                </button>
              </div>

              {/* LEFT ZONE (End in RTL): Admin shortcut (if owner/admin) + Mobile Search icon + Light/Dark + Connect Wallet */}
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {headerAdminSlot}
                <button
                  type="button"
                  data-testid="mobile-header-search"
                  onClick={onOpenCommandPalette}
                  aria-label={t(lang, 'جستجو', 'Search')}
                  title={t(lang, 'جستجوی سریع', 'Quick Search')}
                  className="sm:hidden h-9 w-9 grid place-items-center rounded-xl surface-soft text-main hover:border-[var(--line-strong)] transition shrink-0 cursor-pointer"
                >
                  <Search className="w-4 h-4 text-blue-500" />
                </button>

                <button
                  type="button"
                  onClick={onToggleTheme}
                  aria-label="Toggle Theme"
                  title={dark ? t(lang, 'حالت روشن (Light Mode)', 'Light Mode') : t(lang, 'حالت تاریک (Dark Mode)', 'Dark Mode')}
                  className="h-9 w-9 grid place-items-center rounded-xl surface-soft text-main hover:border-[var(--line-strong)] transition shrink-0 cursor-pointer"
                >
                  {dark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-[var(--gold)]" />}
                </button>

                <button
                  type="button"
                  onClick={onOpenConnect}
                  title={
                    isWalletConnected
                      ? t(lang, `کیف‌پول متصل: ${walletLabel || shortAddr(walletAddress)}`, `Wallet Connected: ${walletLabel || shortAddr(walletAddress)}`)
                      : t(lang, 'اتصال همه کیف‌پول‌های سازگار (SOL · ETH · TRX · BNB)', 'Connect Any Compatible Wallet (SOL · ETH · TRX · BNB)')
                  }
                  className={`inline-flex items-center justify-center gap-1.5 h-9 w-9 sm:w-auto sm:px-3 rounded-xl sm:rounded-full border text-xs font-black transition cursor-pointer shrink-0 ${
                    isWalletConnected
                      ? 'bg-emerald-500/20 hover:bg-emerald-500/28 border-emerald-500/65 text-emerald-700 dark:text-emerald-200 shadow-sm'
                      : 'surface-soft border-[var(--line)] hover:border-[var(--line-strong)] text-main'
                  }`}
                >
                  <WalletLogo wallet="universal" size={18} />
                  <span className="hidden sm:inline max-w-[112px] truncate text-[11px]">
                    {isWalletConnected
                      ? walletLabel || shortAddr(walletAddress)
                      : t(lang, 'اتصال کیف‌پول', 'Connect Wallet')}
                  </span>
                  {isWalletConnected && (
                    <span className="hidden sm:inline-block w-2 h-2 rounded-full bg-emerald-500 shrink-0 live-dot" />
                  )}
                </button>
              </div>
            </div>

            {tickerItems.length > 0 && (
              <LiveTickerBar items={tickerItems} onSelectItem={onSelectTickerItem} />
            )}
          </header>

          <main className="flex-1 w-full max-w-[1380px] mx-auto px-3 sm:px-5 pt-3 sm:pt-5 pb-28 lg:pb-10">
            <div key={page} className="tab-enter">
              {children}
            </div>
          </main>
        </div>
      </div>

      {/* Signature Dollarino Liquid-Glass Curved-Notch Mobile Bottom Dock */}
      <LiquidGlassDock
        lang={lang}
        page={page}
        isRunning={autoLoopEnabled}
        onNavigate={onNavigate}
        onToggleBot={onToggleBot}
      />
    </div>
  );
}
