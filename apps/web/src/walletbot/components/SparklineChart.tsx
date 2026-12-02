import React, { useId, useState } from 'react';
import { fmtSignedUsd, fmtUsd } from '../lib/format';

export const Sparkline: React.FC<{
  values?: number[];
  data?: number[];
  positive?: boolean;
  color?: string;
  width?: number;
  height?: number;
  className?: string;
}> = ({ values, data, positive = true, color, width, height = 42, className = '' }) => {
  const gradId = useId();
  const src = values ?? data ?? [];
  const pts = src.length >= 2 ? src : [0, 1];
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const span = Math.max(0.0001, max - min);
  const w = width || 140;
  const h = height;

  const coords = pts.map((v, i) => {
    const x = (i / (pts.length - 1)) * w;
    const y = h - 4 - ((v - min) / span) * (h - 8);
    return { x, y };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${w} ${h} L 0 ${h} Z`;
  const stroke = color || (positive ? 'var(--jade)' : 'var(--rose)');

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={`w-full overflow-visible ${className}`} style={{ height }}>
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.32" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path d={linePath} fill="none" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

export const SparklineChart = Sparkline;

export const DualEquityChart: React.FC<{
  mirror: Array<{ label: string; balanceUsd: number; pnlPct: number }>;
  custom: Array<{ label: string; balanceUsd: number; pnlPct: number }>;
  initialBudgetUsd: number;
  mirrorLabel: string;
  customLabel: string;
  deltaLabel?: string;
}> = ({ mirror, custom, initialBudgetUsd, mirrorLabel, customLabel, deltaLabel }) => {
  const gradId = useId();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const count = Math.max(mirror.length, custom.length, 2);
  const allVals = [...mirror.map((p) => p.balanceUsd), ...custom.map((p) => p.balanceUsd), initialBudgetUsd];
  const minVal = Math.min(...allVals) * 0.96;
  const maxVal = Math.max(...allVals) * 1.04;
  const span = Math.max(0.01, maxVal - minVal);

  const W = 600;
  const H = 220;
  const padX = 14;
  const padY = 18;

  const toX = (i: number) => padX + (i / Math.max(1, count - 1)) * (W - padX * 2);
  const toY = (v: number) => H - padY - ((v - minVal) / span) * (H - padY * 2);

  const mirrorPath = mirror
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(p.balanceUsd).toFixed(1)}`)
    .join(' ');
  const customPath = custom
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(p.balanceUsd).toFixed(1)}`)
    .join(' ');
  const customArea =
    custom.length > 0
      ? `${customPath} L ${toX(custom.length - 1).toFixed(1)} ${H - padY} L ${toX(0).toFixed(1)} ${H - padY} Z`
      : '';
  const baselineY = toY(initialBudgetUsd);

  const activeIdx = hoverIdx !== null ? Math.min(count - 1, Math.max(0, hoverIdx)) : count - 1;
  const activeCustom = custom[activeIdx] ?? custom[custom.length - 1];
  const activeMirror = mirror[activeIdx] ?? mirror[mirror.length - 1];
  const deltaUsd = activeCustom && activeMirror ? activeCustom.balanceUsd - activeMirror.balanceUsd : 0;

  return (
    <div className="console-lab console-grid rounded-2xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3.5">
          <span className="inline-flex items-center gap-1.5 font-black text-emerald-300">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
            {customLabel}:{' '}
            <span className="num text-white">{activeCustom ? fmtUsd(activeCustom.balanceUsd) : '-'}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 font-extrabold text-amber-300">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
            {mirrorLabel}:{' '}
            <span className="num text-blue-100">{activeMirror ? fmtUsd(activeMirror.balanceUsd) : '-'}</span>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`text-[11px] font-black px-2.5 py-0.5 rounded-full num ${
              deltaUsd >= 0
                ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-300'
                : 'bg-rose-500/20 text-rose-800 dark:text-rose-300'
            }`}
          >
            {deltaLabel ? `${deltaLabel}: ` : ''}
            {fmtSignedUsd(deltaUsd)}
          </span>
          {activeCustom && (
            <span className="rounded-lg bg-white/10 px-2 py-0.5 text-[10px] font-bold text-blue-100">
              {activeCustom.label}
            </span>
          )}
        </div>
      </div>

      <div className="relative rounded-xl bg-slate-950/55 border border-white/10 p-2">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-52 w-full select-none cursor-crosshair"
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            setHoverIdx(Math.round(frac * (count - 1)));
          }}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#34d399" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#34d399" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* Horizontal reference grid lines */}
          {[0.25, 0.5, 0.75].map((g) => (
            <line
              key={g}
              x1={padX}
              x2={W - padX}
              y1={padY + g * (H - padY * 2)}
              y2={padY + g * (H - padY * 2)}
              stroke="rgba(148,163,184,0.12)"
              strokeDasharray="3 4"
            />
          ))}

          {/* Initial capital baseline */}
          <line
            x1={padX}
            x2={W - padX}
            y1={baselineY}
            y2={baselineY}
            stroke="rgba(96,165,250,0.45)"
            strokeWidth="1.2"
            strokeDasharray="4 4"
          />

          {/* Custom strategy glowing area & line */}
          {customArea && <path d={customArea} fill={`url(#${gradId})`} />}
          {mirrorPath && (
            <path
              d={mirrorPath}
              fill="none"
              stroke="#fbbf24"
              strokeWidth="2.1"
              strokeDasharray="5 4"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.88"
            />
          )}
          {customPath && (
            <path
              d={customPath}
              fill="none"
              stroke="#34d399"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Active hover vertical crosshair & data dots */}
          {activeCustom && activeMirror && (
            <>
              <line
                x1={toX(activeIdx)}
                x2={toX(activeIdx)}
                y1={padY}
                y2={H - padY}
                stroke="rgba(255,255,255,0.28)"
                strokeWidth="1.2"
              />
              <circle
                cx={toX(activeIdx)}
                cy={toY(activeMirror.balanceUsd)}
                r="4.5"
                fill="#fbbf24"
                stroke="#0b1220"
                strokeWidth="2"
              />
              <circle
                cx={toX(activeIdx)}
                cy={toY(activeCustom.balanceUsd)}
                r="5.5"
                fill="#34d399"
                stroke="#0b1220"
                strokeWidth="2.2"
              />
            </>
          )}
        </svg>
      </div>
    </div>
  );
};
