import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2, Minimize2, Sparkles, TrendingUp, X, ExternalLink } from 'lucide-react';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import { CoworkerChatSurface, RenderAiMarkdown } from './CoworkerChatSurface';
import type { NavTab } from './AppShell';

export { CoworkerChatSurface, RenderAiMarkdown };

const ORB_STORAGE_KEY = 'dollarino_wallet_ai_orb_pos_v3';
const ORB_SIZE = 58;
const ORB_MOBILE_SIZE = 46;
const ORB_MARGIN = 12;
const ORB_IDLE_MS = 4500;

interface OrbPos {
  side: 'left' | 'right';
  y: number;
}

type TrailKind = 'spark' | 'coin' | 'btc' | 'eth' | 'sol' | 'usd';

interface TrailParticle {
  id: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  rot: number;
  size: number;
  dur: number;
  kind: TrailKind;
  color: string;
}

const TRAIL_KINDS: TrailKind[] = ['spark', 'coin', 'btc', 'spark', 'sol', 'usd', 'eth', 'coin'];
const SPARK_COLORS = ['#7dffd0', '#fbbf24', '#38bdf8', '#fde047', '#34d399', '#a78bfa'];

function clampOrbY(y: number): number {
  if (typeof window === 'undefined') return 260;
  const mobile = (document.documentElement.clientWidth || window.innerWidth) < 640;
  const orbSize = mobile ? ORB_MOBILE_SIZE : ORB_SIZE;
  const minY = 8;
  const maxY = Math.max(minY, window.innerHeight - orbSize - 8);
  return Math.max(minY, Math.min(maxY, Math.round(y)));
}

function loadOrbPos(): OrbPos {
  const defaultSide: 'left' | 'right' = 'left';
  const mobile = typeof window !== 'undefined' && (document.documentElement.clientWidth || window.innerWidth) < 640;
  const orbSize = mobile ? ORB_MOBILE_SIZE : ORB_SIZE;
  const defaultY =
    typeof window !== 'undefined'
      ? clampOrbY(mobile ? window.innerHeight - orbSize - 116 : (window.innerHeight - orbSize) / 2)
      : 420;
  try {
    const raw = localStorage.getItem(ORB_STORAGE_KEY);
    if (!raw) return { side: defaultSide, y: defaultY };
    const parsed = JSON.parse(raw) as Partial<OrbPos>;
    const side = parsed.side === 'left' || parsed.side === 'right' ? parsed.side : defaultSide;
    const y = typeof parsed.y === 'number' && Number.isFinite(parsed.y) ? clampOrbY(parsed.y) : defaultY;
    return { side, y };
  } catch {
    return { side: defaultSide, y: defaultY };
  }
}

/**
 * Exact Liquid Glass Animated Candlestick + Cute Blinking Robot Hero Orb (from Dollarino)
 */
export function DollarinoAiHeroOrb({ size = 44 }: { size?: number }) {
  const uid = useId().replace(/:/g, '');
  const heroRb = `dzHeroRb-${uid}`;
  const heroSp = `dzHeroSp-${uid}`;
  return (
    <div className="dz-hero-orb shrink-0 pointer-events-none" style={{ width: size, height: size }} aria-hidden="true">
      <div className="dz-hero-shell">
        <svg className="dz-hero-candles" viewBox="0 0 64 64" fill="none">
          <g>
            <line x1="10" y1="26" x2="10" y2="54" stroke="#10D856" strokeWidth="1.5" strokeLinecap="round" strokeOpacity="0.65" />
            <rect x="7.5" y="34" width="5" height="14" rx="1.5" fill="#10D856" fillOpacity="0.45" />
          </g>
          <g>
            <line x1="21" y1="18" x2="21" y2="50" stroke="#38BDF8" strokeWidth="1.5" strokeLinecap="round" strokeOpacity="0.6" />
            <rect x="18.5" y="25" width="5" height="17" rx="1.5" fill="#38BDF8" fillOpacity="0.38" />
          </g>
          <g>
            <line x1="32" y1="13" x2="32" y2="47" stroke="#16E664" strokeWidth="1.6" strokeLinecap="round" strokeOpacity="0.7" />
            <rect x="29.5" y="20" width="5" height="19" rx="1.5" fill="#16E664" fillOpacity="0.44" />
          </g>
          <g>
            <line x1="43" y1="16" x2="43" y2="49" stroke="#10D856" strokeWidth="1.5" strokeLinecap="round" strokeOpacity="0.65" />
            <rect x="40.5" y="23" width="5" height="16" rx="1.5" fill="#10D856" fillOpacity="0.42" />
          </g>
          <g>
            <line x1="54" y1="9" x2="54" y2="44" stroke="#16E664" strokeWidth="1.6" strokeLinecap="round" strokeOpacity="0.75" />
            <rect x="51.5" y="15" width="5" height="20" rx="1.5" fill="#16E664" fillOpacity="0.52" />
          </g>
        </svg>

        <svg className="dz-hero-bot" viewBox="0 0 24 24">
          <defs>
            <linearGradient id={heroRb} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#4f8dff" />
              <stop offset="100%" stopColor="#1a43c8" />
            </linearGradient>
          </defs>
          <circle className="dz-ant" cx="12" cy="2.6" r="1.5" fill="#10b981" />
          <path d="M12 4v2.4" stroke="#2563eb" strokeWidth="1.5" strokeLinecap="round" />
          <rect x="1.6" y="10" width="2.4" height="5.4" rx="1.2" fill="#2f5fe0" />
          <rect x="20" y="10" width="2.4" height="5.4" rx="1.2" fill="#2f5fe0" />
          <rect x="4" y="6" width="16" height="13" rx="5" fill={`url(#${heroRb})`} />
          <rect x="6" y="8" width="12" height="8.6" rx="3.6" fill="#0b1f6e" fillOpacity=".62" />
          <circle className="dz-eye" cx="9.6" cy="12.2" r="1.7" fill="#7dffd0" />
          <circle className="dz-eye" cx="14.4" cy="12.2" r="1.7" fill="#7dffd0" />
          <path d="M10.2 15.2q1.8 1.1 3.6 0" fill="none" stroke="#fff" strokeWidth="1" strokeLinecap="round" opacity=".92" />
          <path d="M6.2 7.6q2-1.1 5-1" fill="none" stroke="#fff" strokeWidth="1" strokeLinecap="round" opacity=".5" />
        </svg>
        <span className="dz-hero-top" />
      </div>

      <svg className="dz-hero-spark" viewBox="0 0 24 24">
        <defs>
          <linearGradient id={heroSp} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#7dffd0" />
            <stop offset="100%" stopColor="#10b981" />
          </linearGradient>
        </defs>
        <path fill={`url(#${heroSp})`} d="M12 1c.8 6 3 9.2 11 11-8 1.8-10.2 5-11 11-.8-6-3-9.2-11-11 8-1.8 10.2-5 11-11z" />
      </svg>
    </div>
  );
}

/**
 * Exact Liquid-Glass AssistiveTouch Floating AI Orb (matches user's previous Dollarino project!)
 * - Draggable with edge snap persisted in localStorage
 * - Auto half-docks on idle / scroll
 * - SVG specular lighting glass filter + blinking robot badge + emerald star sparkle
 */
export function FloatingAiOrb({
  lang,
  activeTab,
  onNavigate,
  onRefreshWallet,
  onNotify,
}: {
  lang: Lang;
  activeTab: NavTab;
  onNavigate: (tab: NavTab) => void;
  onRefreshWallet: () => Promise<void>;
  onNotify: (msg: string, level?: 'success' | 'warn' | 'danger' | 'info') => void;
}) {
  const isFa = lang === 'fa';
  const [open, setOpen] = useState(false);
  const [expandedWide, setExpandedWide] = useState(false);
  const [pos, setPos] = useState<OrbPos>(() => loadOrbPos());
  const [dragging, setDragging] = useState(false);
  const [dragCoords, setDragCoords] = useState<{ x: number; y: number } | null>(null);
  const [docked, setDocked] = useState(false);
  const [trailParticles, setTrailParticles] = useState<TrailParticle[]>([]);

  const idleTimerRef = useRef<number | null>(null);
  const trailSeqRef = useRef(0);
  const lastEmitRef = useRef<{ t: number; x: number; y: number }>({ t: 0, x: 0, y: 0 });
  const dragPosRef = useRef<{ x: number; y: number } | null>(null);
  const pointerStateRef = useRef<{
    id: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  const spawnDragTrail = useCallback((cx: number, cy: number, vx: number, vy: number) => {
    const now = performance.now();
    const last = lastEmitRef.current;
    if (now - last.t < 24 && Math.hypot(cx - last.x, cy - last.y) < 8) return;
    lastEmitRef.current = { t: now, x: cx, y: cy };

    const count = Math.random() > 0.45 ? 2 : 1;
    const spawned: TrailParticle[] = [];
    for (let i = 0; i < count; i += 1) {
      trailSeqRef.current += 1;
      const id = trailSeqRef.current;
      const kind = TRAIL_KINDS[Math.floor(Math.random() * TRAIL_KINDS.length)];
      const size = kind === 'spark' ? 7 + Math.random() * 3.5 : 8.5 + Math.random() * 3;
      const dur = 540 + Math.round(Math.random() * 240);
      const dx = Math.round(-vx * 0.35 + (Math.random() - 0.5) * 30);
      const dy = Math.round(18 + Math.random() * 26 - Math.min(10, vy * 0.15));
      const rot = Math.round((Math.random() - 0.5) * 90);
      const color = SPARK_COLORS[Math.floor(Math.random() * SPARK_COLORS.length)];
      spawned.push({
        id,
        x: cx + (Math.random() - 0.5) * 16,
        y: cy + (Math.random() - 0.5) * 14,
        dx,
        dy,
        rot,
        size,
        dur,
        kind,
        color,
      });
      window.setTimeout(() => {
        setTrailParticles((prev) => prev.filter((p) => p.id !== id));
      }, dur + 40);
    }

    setTrailParticles((prev) => [...prev.slice(-28), ...spawned]);
  }, []);

  const scheduleDock = useCallback(() => {
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    idleTimerRef.current = window.setTimeout(() => {
      setDocked(true);
    }, ORB_IDLE_MS);
  }, []);

  useEffect(() => {
    scheduleDock();
    const onScroll = () => setDocked(true);
    const onResize = () => setPos((p) => ({ ...p, y: clampOrbY(p.y) }));
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
    };
  }, [scheduleDock]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (activeTab === 'ai') return null;

  const mobile = typeof window !== 'undefined' && (document.documentElement.clientWidth || window.innerWidth) < 640;
  const orbSize = mobile ? ORB_MOBILE_SIZE : ORB_SIZE;
  const vw = typeof window !== 'undefined' ? document.documentElement.clientWidth || window.innerWidth : 1200;
  const snappedX = pos.side === 'left' ? ORB_MARGIN : Math.max(ORB_MARGIN, vw - orbSize - ORB_MARGIN);
  const renderX = dragCoords ? dragCoords.x : snappedX;
  const renderY = dragCoords ? dragCoords.y : pos.y;

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    setDocked(false);
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    e.currentTarget.setPointerCapture(e.pointerId);
    dragPosRef.current = { x: snappedX, y: pos.y };
    lastEmitRef.current = { t: 0, x: snappedX + orbSize / 2, y: pos.y + orbSize / 2 };
    pointerStateRef.current = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: snappedX,
      origY: pos.y,
      moved: false,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = pointerStateRef.current;
    if (!st || st.id !== e.pointerId) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (!st.moved && Math.hypot(dx, dy) > 6) {
      st.moved = true;
      setDragging(true);
    }
    if (st.moved) {
      const nextX = Math.max(4, Math.min(vw - orbSize - 4, st.origX + dx));
      const nextY = clampOrbY(st.origY + dy);
      const prev = dragPosRef.current;
      const vx = prev ? nextX - prev.x : dx;
      const vy = prev ? nextY - prev.y : dy;
      dragPosRef.current = { x: nextX, y: nextY };
      setDragCoords({ x: nextX, y: nextY });
      spawnDragTrail(nextX + orbSize / 2, nextY + orbSize / 2, vx, vy);
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = pointerStateRef.current;
    if (!st || st.id !== e.pointerId) return;
    pointerStateRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (st.moved && dragCoords) {
      const side: 'left' | 'right' = dragCoords.x + orbSize / 2 < vw / 2 ? 'left' : 'right';
      const nextPos: OrbPos = { side, y: clampOrbY(dragCoords.y) };
      setPos(nextPos);
      try {
        localStorage.setItem(ORB_STORAGE_KEY, JSON.stringify(nextPos));
      } catch {
        // ignore
      }
      dragPosRef.current = null;
      setDragCoords(null);
      setDragging(false);
      scheduleDock();
    } else {
      dragPosRef.current = null;
      setDragCoords(null);
      setDragging(false);
      setOpen((v) => !v);
      scheduleDock();
    }
  };

  const orbNode = (
    <>
      <svg width="0" height="0" className="fixed pointer-events-none" aria-hidden="true">
        <defs>
          <filter id="dzGlassFx" x="-15%" y="-15%" width="130%" height="130%">
            <feGaussianBlur in="SourceAlpha" stdDeviation="2.2" result="blur" />
            <feSpecularLighting
              in="blur"
              surfaceScale="4"
              specularConstant="0.9"
              specularExponent="22"
              lightingColor="#ffffff"
              result="spec"
            >
              <fePointLight x="-80" y="-120" z="180" />
            </feSpecularLighting>
            <feComposite in="spec" in2="SourceAlpha" operator="in" result="specIn" />
            <feComposite in="SourceGraphic" in2="specIn" operator="arithmetic" k1="0" k2="1" k3="0.65" k4="0" />
          </filter>
        </defs>
      </svg>

      {trailParticles.length > 0 && (
        <div className="fixed inset-0 pointer-events-none z-[84] overflow-hidden" aria-hidden="true">
          {trailParticles.map((p) => (
            <span
              key={p.id}
              className="dz-trail-particle grid place-items-center"
              style={{
                left: `${p.x}px`,
                top: `${p.y}px`,
                width: `${p.size}px`,
                height: `${p.size}px`,
                ['--dx' as string]: `${p.dx}px`,
                ['--dy' as string]: `${p.dy}px`,
                ['--rot' as string]: `${p.rot}deg`,
                ['--dur' as string]: `${p.dur}ms`,
              }}
            >
              {p.kind === 'spark' && (
                <svg viewBox="0 0 24 24" className="w-full h-full" style={{ filter: `drop-shadow(0 0 3px ${p.color})` }}>
                  <path fill={p.color} d="M12 1c.8 6 3 9.2 11 11-8 1.8-10.2 5-11 11-.8-6-3-9.2-11-11 8-1.8 10.2-5 11-11z" />
                </svg>
              )}
              {p.kind === 'coin' && (
                <svg viewBox="0 0 16 16" className="w-full h-full drop-shadow-[0_1px_2px_rgba(245,158,11,0.55)]">
                  <circle cx="8" cy="8" r="7" fill="#fbbf24" stroke="#fef08a" strokeWidth="1.2" />
                  <circle cx="8" cy="8" r="4.6" fill="none" stroke="#b45309" strokeWidth="0.8" strokeOpacity="0.6" />
                  <text x="8" y="10.4" textAnchor="middle" fontSize="6.5" fontWeight="900" fill="#78350f">
                    $
                  </text>
                </svg>
              )}
              {p.kind === 'btc' && (
                <svg viewBox="0 0 16 16" className="w-full h-full drop-shadow-[0_1px_2px_rgba(249,115,22,0.55)]">
                  <circle cx="8" cy="8" r="7" fill="#f7931a" stroke="#fed7aa" strokeWidth="1" />
                  <text x="8" y="10.6" textAnchor="middle" fontSize="7.4" fontWeight="900" fill="#ffffff">
                    ₿
                  </text>
                </svg>
              )}
              {p.kind === 'eth' && (
                <svg viewBox="0 0 16 16" className="w-full h-full drop-shadow-[0_1px_2px_rgba(99,102,241,0.55)]">
                  <circle cx="8" cy="8" r="7" fill="#6366f1" stroke="#c7d2fe" strokeWidth="1" />
                  <text x="8" y="10.6" textAnchor="middle" fontSize="7" fontWeight="900" fill="#ffffff">
                    Ξ
                  </text>
                </svg>
              )}
              {p.kind === 'sol' && (
                <svg viewBox="0 0 16 16" className="w-full h-full drop-shadow-[0_1px_2px_rgba(16,185,129,0.55)]">
                  <circle cx="8" cy="8" r="7" fill="#10b981" stroke="#a7f3d0" strokeWidth="1" />
                  <text x="8" y="10.5" textAnchor="middle" fontSize="7" fontWeight="900" fill="#022c22">
                    ◎
                  </text>
                </svg>
              )}
              {p.kind === 'usd' && (
                <span
                  className="inline-flex items-center justify-center w-full h-full rounded-[3px] bg-emerald-500 text-white font-black leading-none shadow-[0_1px_3px_rgba(16,185,129,0.6)] border border-emerald-200/70"
                  style={{ fontSize: `${Math.max(6, p.size * 0.72)}px` }}
                >
                  $
                </span>
              )}
            </span>
          ))}
        </div>
      )}

      <div
        className={`dz-orb ${dragging ? 'drag' : ''} ${docked && !open && !dragging ? 'docked' : ''}`}
        data-side={pos.side}
        style={{
          left: `${renderX}px`,
          top: `${renderY}px`,
          ['--logo' as string]: 'url("/logo-sm.webp")',
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onMouseEnter={() => {
          setDocked(false);
          if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
        }}
        onMouseLeave={() => {
          if (!open && !dragging) scheduleDock();
        }}
      >
        <div className="dz-wrap">
          <button
            type="button"
            className="dz-btn"
            aria-label={t(lang, 'باز کردن همکار هوش مصنوعی دلارینو', 'Open Dollarino AI Coworker')}
            title={t(lang, 'همکار هوش مصنوعی دلارینو (بکشید یا لمس کنید)', 'Dollarino AI Coworker (drag or click)')}
          >
            <img src="/logo-sm.webp" alt="Dollarino AI" className="dz-glass rounded-[19px] object-contain" draggable={false} />
            <span className="dz-top" />
            <span className="dz-sheen" />
          </button>

          <span className="dz-ai" aria-hidden="true">
            <svg className="dz-bot" viewBox="0 0 24 24">
              <defs>
                <linearGradient id="dzOrbRbGrad" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#4f8dff" />
                  <stop offset="100%" stopColor="#1a43c8" />
                </linearGradient>
              </defs>
              <circle className="dz-ant" cx="12" cy="2.6" r="1.6" fill="#10b981" />
              <path d="M12 4v2.4" stroke="#2563eb" strokeWidth="1.6" strokeLinecap="round" />
              <rect x="4" y="6" width="16" height="13" rx="5" fill="url(#dzOrbRbGrad)" />
              <rect x="6" y="8" width="12" height="8.5" rx="3.4" fill="#0b1f6e" fillOpacity=".64" />
              <circle className="dz-eye" cx="9.6" cy="12.2" r="1.7" fill="#7dffd0" />
              <circle className="dz-eye" cx="14.4" cy="12.2" r="1.7" fill="#7dffd0" />
              <path d="M10.2 15.2q1.8 1.1 3.6 0" fill="none" stroke="#fff" strokeWidth="1.1" strokeLinecap="round" />
            </svg>
          </span>

          <svg className="dz-spark" viewBox="0 0 24 24" aria-hidden="true">
            <defs>
              <linearGradient id="dzOrbSpGrad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#7dffd0" />
                <stop offset="100%" stopColor="#10b981" />
              </linearGradient>
            </defs>
            <path fill="url(#dzOrbSpGrad)" d="M12 1c.8 6 3 9.2 11 11-8 1.8-10.2 5-11 11-.8-6-3-9.2-11-11 8-1.8 10.2-5 11-11z" />
          </svg>
        </div>
      </div>

      {open && (
        <div
          dir={isFa ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center p-0 sm:p-5 pointer-events-none"
        >
          {/* Blurred Spotlight Glass Backdrop */}
          <div
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-md pointer-events-auto transition-opacity"
            onClick={() => setOpen(false)}
          />

          {/* Futuristic Liquid-Glass AI Command Center Sheet */}
          <div
            role="dialog"
            aria-label={t(lang, 'همکار هوش مصنوعی دلارینو', 'Dollarino AI Coworker')}
            style={{ background: 'var(--panel)' }}
            className={`relative z-10 pointer-events-auto w-full ${
              expandedWide ? 'sm:w-[780px] sm:h-[78dvh]' : 'sm:w-[580px] sm:h-[680px]'
            } max-w-[96vw] h-[88dvh] sm:max-h-[86dvh] rounded-t-[30px] sm:rounded-[30px] border border-blue-500/35 shadow-[0_30px_90px_rgba(2,8,23,0.65),0_0_0_1px_rgba(59,130,246,0.22)] overflow-hidden flex flex-col transition-all duration-300`}
          >
            {/* Glowing Top Spotlight Executive Bar */}
            <div className="shrink-0 px-4 py-2.5 border-b border-[var(--line)] bg-gradient-to-r from-blue-600/16 via-indigo-500/12 to-emerald-500/14 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <DollarinoAiHeroOrb size={34} />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs sm:text-[13px] font-black text-main truncate">
                      {t(lang, 'دستیار هوشمند دلارینو AI', 'Dollarino AI Command')}
                    </span>
                    <span className="px-1.5 py-0.5 rounded-full text-[9px] font-black bg-emerald-500/18 text-emerald-600 dark:text-emerald-300 inline-flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      LIVE
                    </span>
                  </div>
                  <div className="text-[10px] text-sub truncate">
                    {t(lang, 'متصل به خزانه، پوزیشن‌ها، تریدرها و پلن سود مرکب', 'Live-linked to Vault, Positions, Traders & Compound Plan')}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onNavigate('vault');
                  }}
                  title={t(lang, 'رفتن به تنظیمات سود مرکب AI', 'Open AI Compound Settings')}
                  className="hidden sm:inline-flex items-center gap-1 px-2.5 h-8 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-700 dark:text-amber-300 text-[10.5px] font-black transition cursor-pointer"
                >
                  <TrendingUp className="w-3.5 h-3.5" />
                  {t(lang, 'سود مرکب AI', 'Compound AI')}
                </button>
                <button
                  type="button"
                  onClick={() => setExpandedWide((v) => !v)}
                  title={expandedWide ? t(lang, 'اندازه استاندارد', 'Compact size') : t(lang, 'پهن‌تر کردن پنجره', 'Expand width')}
                  className="hidden sm:grid h-8 w-8 place-items-center rounded-xl surface-soft border hairline text-sub hover:text-main transition cursor-pointer"
                >
                  {expandedWide ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onNavigate('ai');
                  }}
                  title={t(lang, 'باز کردن استودیو تمام‌صفحه AI', 'Open Full AI Studio')}
                  className="h-8 px-2.5 rounded-xl bg-blue-600/15 hover:bg-blue-600 hover:text-white border border-blue-500/35 text-blue-600 dark:text-blue-300 text-[10.5px] font-black inline-flex items-center gap-1 transition cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  <span className="hidden sm:inline">{t(lang, 'استودیو کامل', 'Studio')}</span>
                  <ExternalLink className="w-3 h-3 sm:hidden" />
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label={t(lang, 'بستن', 'Close')}
                  className="h-8 w-8 grid place-items-center rounded-xl bg-rose-500/12 hover:bg-rose-500 hover:text-white border border-rose-500/30 text-rose-600 dark:text-rose-300 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Embedded Pro Chat Studio */}
            <div className="flex-1 min-h-0 flex flex-col">
              <CoworkerChatSurface
                lang={lang}
                activeTab={activeTab}
                compact
                onClose={() => setOpen(false)}
                onExpandFullScreen={() => {
                  setOpen(false);
                  onNavigate('ai');
                }}
                onRefreshWallet={onRefreshWallet}
                onNotify={onNotify}
                onOpenJournalTab={() => {
                  setOpen(false);
                  onNavigate('ai');
                }}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(orbNode, document.body);
}
