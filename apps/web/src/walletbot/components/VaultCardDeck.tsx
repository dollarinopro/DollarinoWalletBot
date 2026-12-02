import { useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  Bot,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  MoveHorizontal,
  Radar,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import type { VaultId, WalletSessionState } from '@dollarino/core';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import { fmtSignedUsd, fmtUsd } from '../lib/format';
import { TomanEq } from './TomanContext';
import type { VaultModalMode } from './VaultTransferModal';

type DeckNavTab = 'traders' | 'radar' | 'vault' | 'shield' | 'ai';

interface DeckCardSpec {
  id: VaultId;
  shortFa: string;
  shortEn: string;
  titleFa: string;
  titleEn: string;
  subtitleFa: string;
  subtitleEn: string;
  serialTag: string;
  navTab: DeckNavTab;
  navLabelFa: string;
  navLabelEn: string;
  gradient: string;
  borderGlow: string;
  chipAccent: string;
  dotColor: string;
  primaryBtnClass: string;
  Icon: typeof Bot;
}

const DECK_CARDS: DeckCardSpec[] = [
  {
    id: 'copy',
    shortFa: 'کپی‌ترید',
    shortEn: 'Copy',
    titleFa: 'خزانه کپی‌ترید',
    titleEn: 'Copy-Trade Vault',
    subtitleFa: 'مخصوص ربات‌های کپی نهنگ‌ها',
    subtitleEn: 'Isolated Whale Copy Bots',
    serialTag: 'DLV •••• COPY',
    navTab: 'traders',
    navLabelFa: 'تریدرها',
    navLabelEn: 'Traders',
    gradient: 'linear-gradient(135deg, #06133a 0%, #0e2c7a 50%, #194cc7 100%)',
    borderGlow: 'rgba(96, 165, 250, 0.50)',
    chipAccent: '#60a5fa',
    dotColor: 'bg-sky-400',
    primaryBtnClass: 'bg-white text-blue-950 hover:bg-blue-50',
    Icon: Bot,
  },
  {
    id: 'radar',
    shortFa: 'رادار دکس',
    shortEn: 'Radar',
    titleFa: 'خزانه رادار دکس‌اسکنر',
    titleEn: 'Live Radar Vault',
    subtitleFa: 'مخصوص اسکلپ رادار و چارت زنده',
    subtitleEn: 'Isolated Live Radar Scalps',
    serialTag: 'DLV •••• RADAR',
    navTab: 'radar',
    navLabelFa: 'رادار دکس',
    navLabelEn: 'Dex Radar',
    gradient: 'linear-gradient(135deg, #130833 0%, #301570 50%, #5825ba 100%)',
    borderGlow: 'rgba(167, 139, 250, 0.52)',
    chipAccent: '#c4b5fd',
    dotColor: 'bg-violet-400',
    primaryBtnClass: 'bg-white text-violet-950 hover:bg-violet-50',
    Icon: Radar,
  },
];

export function VaultCardDeck({
  lang,
  session,
  ticking,
  hideBalances = false,
  onManualTick,
  onOpenVaultModal,
  onNavigate,
}: {
  lang: Lang;
  session: WalletSessionState;
  ticking: boolean;
  hideBalances?: boolean;
  onManualTick: () => void;
  onOpenVaultModal?: (mode: VaultModalMode, vault: VaultId) => void;
  onNavigate: (tab: DeckNavTab) => void;
}) {
  const isFa = lang === 'fa';
  const [activeIdx, setActiveIdx] = useState(0);

  // Silky finger-follow & pointer swipe state (sync ref guarantees even ultra-fast thumb flicks always register!)
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragXRef = useRef(0);
  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const axisLockRef = useRef<'x' | 'y' | null>(null);

  const activeSpec = DECK_CARDS[activeIdx] || DECK_CARDS[0]!;
  const nextSpec = DECK_CARDS[(activeIdx + 1) % DECK_CARDS.length]!;
  const prevSpec = DECK_CARDS[(activeIdx + DECK_CARDS.length - 1) % DECK_CARDS.length]!;

  const goPrev = () => setActiveIdx((i) => (i + DECK_CARDS.length - 1) % DECK_CARDS.length);
  const goNext = () => setActiveIdx((i) => (i + 1) % DECK_CARDS.length);

  const getVaultStats = (id: VaultId) => {
    const s = session.vaults?.[id];
    const fallbackFree =
      id === 'compound'
        ? (session.compoundVaultBalanceUsd ?? 0)
        : id === 'radar'
          ? (session.radarVaultBalanceUsd ?? 0)
          : (session.copyVaultBalanceUsd ?? session.vaultBalanceUsd);
    const free = s?.freeBalanceUsd ?? fallbackFree;
    const inPos = s?.inPositionsUsd ?? 0;
    const equity = s?.totalEquityUsd ?? free;
    const pnl = (s?.realizedPnlUsd ?? 0) + (s?.unrealizedPnlUsd ?? 0);
    const openCount = s?.openPositionsCount ?? 0;
    return { free, inPos, equity, pnl, openCount };
  };

  const activeStats = getVaultStats(activeSpec.id);
  const totalAllVaultsEquity = Number((session.vaultBalanceUsd + session.inPositionsUsd).toFixed(2));
  const ActiveIcon = activeSpec.Icon;
  const maskMoney = (v: string) => (hideBalances ? '•••••' : v);

  // Unified gesture handlers (Touch on mobile + Mouse drag on desktop)
  const beginSwipe = (x: number, y: number, target: EventTarget | null) => {
    if (target instanceof HTMLElement && target.closest('button')) return;
    startXRef.current = x;
    startYRef.current = y;
    axisLockRef.current = null;
    dragXRef.current = 0;
    setIsDragging(true);
    setDragX(0);
  };

  const moveSwipe = (x: number, y: number) => {
    if (startXRef.current === null || startYRef.current === null) return;
    const dx = x - startXRef.current;
    const dy = y - startYRef.current;

    if (!axisLockRef.current) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      axisLockRef.current = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
    }

    if (axisLockRef.current === 'x') {
      // Smooth elastic clamp
      const clamped = Math.max(-135, Math.min(135, dx));
      dragXRef.current = clamped;
      setDragX(clamped);
    }
  };

  const endSwipe = (endClientX?: number) => {
    if (startXRef.current === null) return;
    const rawEndDx =
      typeof endClientX === 'number' && axisLockRef.current !== 'y'
        ? endClientX - startXRef.current
        : 0;
    const finalDx = Math.abs(dragXRef.current) >= Math.abs(rawEndDx) ? dragXRef.current : rawEndDx;
    startXRef.current = null;
    startYRef.current = null;
    axisLockRef.current = null;
    dragXRef.current = 0;
    setIsDragging(false);
    setDragX(0);

    if (Math.abs(finalDx) >= 34) {
      if (finalDx > 0) goPrev();
      else goNext();
    }
  };

  return (
    <div className="panel-elevated rounded-[28px] p-4 sm:p-5 border hairline flex flex-col justify-between gap-3.5 relative overflow-hidden">
      {/* Top Minimal Banking Switcher Bar */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="inline-flex items-center gap-1 p-1 rounded-2xl surface-soft border hairline">
          {DECK_CARDS.map((card, idx) => {
            const selected = idx === activeIdx;
            const st = getVaultStats(card.id);
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => setActiveIdx(idx)}
                className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] font-black transition inline-flex items-center gap-1.5 cursor-pointer ${
                  selected ? 'bg-blue-600 text-white shadow-sm' : 'text-sub hover:text-main'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${selected ? 'bg-white' : card.dotColor}`} />
                <span>{isFa ? card.shortFa : card.shortEn}</span>
                {st.openCount > 0 && (
                  <span
                    className={`num text-[9.5px] px-1.5 py-0.5 rounded-full leading-none ${
                      selected ? 'bg-white/20 text-white' : 'bg-black/10 dark:bg-white/10 text-dim'
                    }`}
                  >
                    {st.openCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <div className="px-2.5 py-1 rounded-xl surface-soft border hairline text-[10.5px] font-bold text-sub hidden sm:inline-flex items-center gap-1.5">
            <span className="text-dim">{t(lang, 'جمع خزانه‌ها:', 'Total Vaults:')}</span>
            <span className="num font-black text-main">{maskMoney(fmtUsd(totalAllVaultsEquity, 2))}</span>
            <TomanEq usd={totalAllVaultsEquity} compact hidden={hideBalances} lang={lang} className="text-[10px] text-dim font-bold" />
          </div>
          <button
            type="button"
            onClick={onManualTick}
            disabled={ticking}
            title={t(lang, 'تیک زنده قیمت و ربات', 'Live Sync')}
            className="h-8 w-8 rounded-xl surface-soft hover:border-[var(--line-strong)] border hairline grid place-items-center text-sub hover:text-main transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${ticking ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('vault')}
            title={t(lang, 'تنظیمات و کارت سود', 'Settings & Profit Card')}
            className="h-8 w-8 rounded-xl surface-soft hover:border-[var(--line-strong)] border hairline grid place-items-center text-sub hover:text-main transition cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* LARGE SWIPEABLE METALLIC BANKING CARD STACK (Buttons Integrated INSIDE Card!) */}
      <div
        data-testid="vault-card-swipe-zone"
        className="relative px-0.5 sm:px-2 pt-1 pb-3.5 select-none"
        style={{ touchAction: 'pan-y' }}
        onTouchStart={(e) => {
          const touch = e.touches[0];
          if (touch) beginSwipe(touch.clientX, touch.clientY, e.target);
        }}
        onTouchMove={(e) => {
          const touch = e.touches[0];
          if (touch) moveSwipe(touch.clientX, touch.clientY);
        }}
        onTouchEnd={(e) => endSwipe(e.changedTouches[0]?.clientX)}
        onTouchCancel={() => endSwipe()}
        onMouseDown={(e) => beginSwipe(e.clientX, e.clientY, e.target)}
        onMouseMove={(e) => {
          if (isDragging) moveSwipe(e.clientX, e.clientY);
        }}
        onMouseUp={(e) => endSwipe(e.clientX)}
        onMouseLeave={() => {
          if (isDragging) endSwipe();
        }}
      >
        {/* Stacked Peeking Cards Depth Effect (BluBank / Apple Wallet style) */}
        <div
          onClick={goNext}
          className="absolute inset-x-5 sm:inset-x-7 bottom-0.5 h-8 rounded-b-[26px] opacity-55 transition-all duration-300 cursor-pointer"
          style={{
            background: nextSpec.gradient,
            border: `1px solid ${nextSpec.borderGlow}`,
          }}
          aria-hidden="true"
        />
        <div
          onClick={goPrev}
          className="absolute inset-x-9 sm:inset-x-12 -bottom-1 h-5 rounded-b-[22px] opacity-30 transition-all duration-300 cursor-pointer"
          style={{
            background: prevSpec.gradient,
          }}
          aria-hidden="true"
        />

        {/* ACTIVE ENLARGED LUXURY METALLIC VAULT CARD */}
        <div
          key={activeSpec.id}
          data-active-vault={activeSpec.id}
          className={`relative z-10 rounded-[26px] p-5 sm:p-6 min-h-[272px] sm:min-h-[296px] flex flex-col justify-between text-white overflow-hidden ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
          style={{
            background: activeSpec.gradient,
            boxShadow: `0 22px 46px -14px rgba(0,0,0,0.72), inset 0 0 0 1.5px ${activeSpec.borderGlow}, inset 0 1px 0 rgba(255,255,255,0.24)`,
            transform: `translate3d(${dragX}px, 0, 0) rotate(${dragX * 0.025}deg)`,
            transition: isDragging
              ? 'none'
              : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 260ms ease',
          }}
        >
          {/* Brushed Diagonal Metallic Sheen */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'linear-gradient(122deg, transparent 22%, rgba(255,255,255,0.09) 46%, transparent 64%)',
            }}
          />

          {/* Large Soft Dollarino Emblem Watermark */}
          <img
            src="/logo.png"
            alt=""
            aria-hidden="true"
            className="absolute -end-10 -bottom-10 w-60 h-60 object-contain mix-blend-screen opacity-[0.12] rotate-[-9deg] pointer-events-none"
          />

          {/* CARD ROW 1: Vault Title + Mode Badge + Flip Arrows */}
          <div className="relative z-10 flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-white/14 border border-white/22 backdrop-blur-md grid place-items-center shrink-0 shadow-sm">
                <ActiveIcon className="w-5 h-5 text-white" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <div className="text-[15px] sm:text-lg font-black tracking-tight truncate">
                    {t(lang, activeSpec.titleFa, activeSpec.titleEn)}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="text-[10.5px] text-white/72 font-medium truncate">
                    {t(lang, activeSpec.subtitleFa, activeSpec.subtitleEn)}
                  </span>
                  {((activeSpec.id === 'copy' && session.compoundStrategy?.enabledOnCopyTrade) ||
                    (activeSpec.id === 'radar' && session.compoundStrategy?.enabledOnDexRadar)) && (
                    <span className="px-1.5 py-0.2 rounded-md text-[9px] font-black bg-emerald-400/25 border border-emerald-300/60 text-emerald-100 whitespace-nowrap shrink-0">
                      {t(lang, 'سود مرکب ✓', 'Compound ✓')}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <span
                className={`px-2 py-0.5 rounded-lg text-[10px] font-black tracking-wider border ${
                  session.executionMode === 'live_vault'
                    ? 'bg-emerald-500/25 border-emerald-300/65 text-emerald-100'
                    : 'bg-amber-500/22 border-amber-300/55 text-amber-100'
                }`}
              >
                {session.executionMode === 'live_vault' ? 'LIVE' : 'DEMO'}
              </span>
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={goPrev}
                  aria-label={t(lang, 'کارت قبلی', 'Previous vault')}
                  className="w-8 h-8 rounded-full bg-white/14 hover:bg-white/25 border border-white/18 grid place-items-center transition cursor-pointer"
                >
                  {isFa ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  aria-label={t(lang, 'کارت بعدی', 'Next vault')}
                  className="w-8 h-8 rounded-full bg-white/14 hover:bg-white/25 border border-white/18 grid place-items-center transition cursor-pointer"
                >
                  {isFa ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          {/* CARD ROW 2: Commanding Large Balance + PnL + Bank EMV Chip */}
          <div className="relative z-10 my-4 flex items-end justify-between gap-3">
            <div>
              <div className="text-[11px] font-bold text-white/68">
                {t(lang, 'ارزش کل خزانه مجزا', 'Isolated Vault Equity')}
              </div>
              <div className="flex items-baseline gap-2.5 mt-1 flex-wrap">
                <span className="num text-[38px] sm:text-[44px] font-black tracking-tight leading-none">
                  {maskMoney(fmtUsd(activeStats.equity, 2))}
                </span>
                <span
                  dir="ltr"
                  className={`num text-xs font-black px-2.5 py-0.5 rounded-full ${
                    activeStats.pnl >= 0
                      ? 'bg-emerald-400/24 text-emerald-100 border border-emerald-300/30'
                      : 'bg-rose-400/24 text-rose-100 border border-rose-300/30'
                  }`}
                >
                  {maskMoney(fmtSignedUsd(activeStats.pnl))}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-1">
                <TomanEq
                  usd={activeStats.equity}
                  compact={false}
                  hidden={hideBalances}
                  lang={lang}
                  className="text-[11px] font-black text-white/90"
                />
                {activeStats.pnl !== 0 && (
                  <TomanEq
                    usd={activeStats.pnl}
                    signed
                    compact
                    hidden={hideBalances}
                    lang={lang}
                    className={`text-[10.5px] font-bold ${
                      activeStats.pnl >= 0 ? 'text-emerald-200' : 'text-rose-200'
                    }`}
                  />
                )}
              </div>
            </div>

            {/* EMV Chip + Card Serial */}
            <div className="text-end hidden sm:block shrink-0">
              <div
                className="w-10 h-7 rounded-lg ms-auto mb-1.5 border border-white/35 opacity-85"
                style={{
                  background: `linear-gradient(135deg, rgba(255,255,255,0.42), ${activeSpec.chipAccent}66)`,
                }}
              />
              <div className="text-[10px] font-mono tracking-widest text-white/65" dir="ltr">
                {activeSpec.serialTag}
              </div>
            </div>
          </div>

          {/* CARD ROW 3: Crisp Sub-Stats + INTEGRATED BANKING ACTION BUTTONS INSIDE CARD */}
          <div className="relative z-10 space-y-3 pt-3 border-t border-white/16">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-4 sm:gap-5 flex-wrap">
                <div className="inline-flex items-center gap-1.5 flex-wrap">
                  <span className="text-white/65 text-[10.5px]">{t(lang, 'نقد آزاد:', 'Free:')}</span>
                  <span className="num font-black text-emerald-200">{maskMoney(fmtUsd(activeStats.free, 2))}</span>
                  <TomanEq usd={activeStats.free} compact hidden={hideBalances} lang={lang} className="text-[9.5px] text-white/75" />
                </div>
                <div className="inline-flex items-center gap-1.5 flex-wrap">
                  <span className="text-white/65 text-[10.5px]">{t(lang, 'در معامله:', 'In Trades:')}</span>
                  <span className="num font-black text-white">{maskMoney(fmtUsd(activeStats.inPos, 2))}</span>
                  <TomanEq usd={activeStats.inPos} compact hidden={hideBalances} lang={lang} className="text-[9.5px] text-white/75" />
                </div>
                <div>
                  <span className="text-white/65 text-[10.5px] me-1">{t(lang, 'باز:', 'Open:')}</span>
                  <span className="num font-black text-white">{activeStats.openCount}</span>
                </div>
              </div>
              <span className="text-[10.5px] font-mono text-white/65 shrink-0" dir="ltr">
                {activeIdx + 1} / {DECK_CARDS.length}
              </span>
            </div>

            {/* 4 INTEGRATED IN-CARD FROSTED GLASS ACTION BUTTONS */}
            <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => onOpenVaultModal?.('deposit', activeSpec.id)}
                className={`py-2.5 px-1.5 sm:px-2.5 rounded-2xl text-[11px] sm:text-xs font-black inline-flex items-center justify-center gap-1 transition cursor-pointer shadow-md ${activeSpec.primaryBtnClass}`}
              >
                <ArrowDownToLine className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t(lang, 'شارژ', 'Fund')}</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenVaultModal?.('withdraw', activeSpec.id)}
                className="py-2.5 px-1.5 sm:px-2.5 rounded-2xl bg-white/14 hover:bg-white/24 border border-white/22 backdrop-blur-md text-white text-[11px] sm:text-xs font-extrabold inline-flex items-center justify-center gap-1 transition cursor-pointer"
              >
                <ArrowUpFromLine className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t(lang, 'برداشت', 'Out')}</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenVaultModal?.('transfer', activeSpec.id)}
                className="py-2.5 px-1.5 sm:px-2.5 rounded-2xl bg-white/14 hover:bg-white/24 border border-white/22 backdrop-blur-md text-white text-[11px] sm:text-xs font-extrabold inline-flex items-center justify-center gap-1 transition cursor-pointer"
              >
                <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t(lang, 'انتقال', 'Move')}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate(activeSpec.navTab)}
                className="py-2.5 px-1.5 sm:px-2.5 rounded-2xl bg-black/28 hover:bg-black/42 border border-white/20 backdrop-blur-md text-white text-[11px] sm:text-xs font-black inline-flex items-center justify-center gap-1 transition cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t(lang, activeSpec.navLabelFa, activeSpec.navLabelEn)}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Pagination Dots + Subtle Mobile Swipe Hint */}
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="inline-flex items-center gap-1.5 text-[10.5px] font-bold text-dim">
          <MoveHorizontal className="w-3.5 h-3.5 text-blue-500/80" />
          <span>{t(lang, 'برای تغییر خزانه کارت را بکشید', 'Swipe card to switch vault')}</span>
        </div>

        <div className="flex items-center gap-1.5">
          {DECK_CARDS.map((c, idx) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setActiveIdx(idx)}
              aria-label={isFa ? c.titleFa : c.titleEn}
              className={`h-1.5 rounded-full transition-all cursor-pointer ${
                idx === activeIdx ? 'w-6 bg-blue-500' : 'w-1.5 bg-slate-400/40 hover:bg-slate-400/70'
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
