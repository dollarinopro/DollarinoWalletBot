import { useId, useState } from 'react';
import type { ChainId } from '@dollarino/core';
import { CHAIN_META } from '../lib/format';
import { ChainLogo } from './BrandLogos';

export function ChainBadge({ chain }: { chain: ChainId }) {
  const meta = CHAIN_META[chain] || CHAIN_META.bsc;
  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold border"
      style={{
        backgroundColor: meta.bg,
        borderColor: `${meta.color}44`,
        color: 'var(--text)',
      }}
    >
      <ChainLogo chain={chain} size={13} />
      <span>{meta.short}</span>
    </span>
  );
}

interface Props {
  symbol: string;
  size?: number;
  className?: string;
  imageUrl?: string | null;
}

const PALETTE: Record<string, string> = {
  BTC: '#F7931A',
  ETH: '#627EEA',
  SOL: '#14F195',
  BNB: '#F3BA2F',
  XRP: '#00A2FF',
  DOGE: '#C2A633',
  TON: '#0098EA',
  TRX: '#FF060A',
  USDT: '#26A17B',
  USDC: '#2775CA',
  SUI: '#4DA2FF',
  PEPE: '#479F53',
  ARB: '#28A0F0',
  BASE: '#0052FF',
  BRETT: '#1D4ED8',
  TOSHI: '#0369A1',
  WIF: '#9A5B32',
  BONK: '#B45309',
  WOJAK: '#1D4ED8',
  FLOKI: '#A16207',
  CAKE: '#0E7490',
  DEGEN: '#6D28D9',
  AERO: '#0047D4',
};

function normalizeBase(raw: string): string {
  const clean = (raw || 'COIN').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.endsWith('USDT') && clean.length > 4) return clean.slice(0, -4);
  if (clean.endsWith('USDC') && clean.length > 4) return clean.slice(0, -4);
  return clean || 'COIN';
}

function renderInlineSvg(base: string, size: number, uid: string) {
  switch (base) {
    case 'BTC':
      return (
        <svg viewBox="0 0 32 32" width={size} height={size} className="shrink-0">
          <circle cx="16" cy="16" r="16" fill="#F7931A" />
          <path
            fill="#FFF"
            d="M22.5 14.1c.3-2-1.2-3.1-3.3-3.8l.7-2.7-1.6-.4-.7 2.6c-.4-.1-.9-.2-1.3-.3l.7-2.7-1.6-.4-.7 2.7c-.4-.1-.7-.2-1-.2l-2.3-.6-.4 1.7s1.2.3 1.2.3c.7.2.8.6.8 1l-.8 3.2c0 0 .1 0 .2.1h-.2l-1.1 4.5c-.1.2-.3.5-.8.4 0 0-1.2-.3-1.2-.3l-.8 1.9 2.2.5c.4.1.8.2 1.2.3l-.7 2.8 1.6.4.7-2.7c.5.1.9.2 1.3.3l-.7 2.7 1.6.4.7-2.8c2.8.5 4.9.3 5.8-2.2.7-2-.1-3.2-1.5-3.9 1.1-.3 1.9-1 2.1-2.5zm-3.8 5.3c-.5 2-4 .9-5.1.7l.9-3.7c1.1.3 4.7.8 4.2 3zm.5-5.3c-.5 1.8-3.4.9-4.3.7l.8-3.3c1 .2 4 .7 3.5 2.6z"
          />
        </svg>
      );
    case 'ETH':
      return (
        <svg viewBox="0 0 32 32" width={size} height={size} className="shrink-0">
          <circle cx="16" cy="16" r="16" fill="#627EEA" />
          <path fill="#FFF" fillOpacity=".6" d="M16 4v8.87l7.5 3.35L16 4z" />
          <path fill="#FFF" d="M16 4L8.5 16.22 16 12.87V4z" />
          <path fill="#FFF" fillOpacity=".6" d="M16 21.97v6.02l7.5-10.38L16 21.97z" />
          <path fill="#FFF" d="M16 28v-6.03l-7.5-4.36L16 28z" />
          <path fill="#FFF" fillOpacity=".2" d="M16 20.57l7.5-4.35L16 12.87v7.7z" />
          <path fill="#FFF" fillOpacity=".6" d="M8.5 16.22l7.5 4.35v-7.7l-7.5 3.35z" />
        </svg>
      );
    case 'SOL': {
      const solId = `sol_ic_${uid}`;
      return (
        <svg viewBox="0 0 32 32" width={size} height={size} className="shrink-0">
          <defs>
            <linearGradient id={solId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#9945FF" />
              <stop offset="50%" stopColor="#19FB9B" />
              <stop offset="100%" stopColor="#00FFA3" />
            </linearGradient>
          </defs>
          <circle cx="16" cy="16" r="16" fill="#0B111E" />
          <path fill={`url(#${solId})`} d="M9.6 20.5a.8.8 0 0 1 .56-.23h13.5c.36 0 .54.43.28.68l-2.3 2.3a.8.8 0 0 1-.56.23H7.58a.4.4 0 0 1-.28-.68l2.3-2.3zm0-9.6a.8.8 0 0 1 .56-.23h13.5c.36 0 .54.43.28.68l-2.3 2.3a.8.8 0 0 1-.56.23H7.58a.4.4 0 0 1-.28-.68l2.3-2.3zm11.9 4.8a.8.8 0 0 0-.56-.23H7.44a.4.4 0 0 0-.28.68l2.3 2.3a.8.8 0 0 0 .56.23h13.5c.36 0 .54-.43.28-.68l-2.3-2.3z" />
        </svg>
      );
    }
    case 'BNB':
      return (
        <svg viewBox="0 0 32 32" width={size} height={size} className="shrink-0">
          <circle cx="16" cy="16" r="16" fill="#F3BA2F" />
          <path fill="#FFF" d="M12.1 14.3L16 10.4l3.9 3.9 2.3-2.3L16 5.9 9.8 12l2.3 2.3zm-6.2 1.7l2.3-2.3 2.3 2.3-2.3 2.3-2.3-2.3zm6.2 1.7L16 21.6l3.9-3.9 2.3 2.3L16 26.1 9.8 20l2.3-2.3zm9.4-1.7l2.3-2.3 2.3 2.3-2.3 2.3-2.3-2.3zM16 13.7L18.3 16 16 18.3 13.7 16 16 13.7z" />
        </svg>
      );
    case 'USDT':
      return (
        <svg viewBox="0 0 32 32" width={size} height={size} className="shrink-0">
          <circle cx="16" cy="16" r="16" fill="#26A17B" />
          <path fill="#FFF" d="M17.9 17.5v-.1c-.1 0-.7.1-1.9.1s-1.7-.1-1.9-.1v.1c-3.6-.2-6.3-.9-6.3-1.7 0-.8 2.7-1.5 6.3-1.7v2.7c.2 0 .8.1 1.9.1s1.7-.1 1.9-.1v-2.7c3.6.2 6.3.9 6.3 1.7 0 .8-2.7 1.5-6.3 1.7zm0-3.7v-2.4h5.3V7.8H8.8v3.6h5.3v2.4c-4.1.2-7.2 1.1-7.2 2.1s3.1 1.9 7.2 2.1v6.2h3.8v-6.2c4.1-.2 7.2-1.1 7.2-2.1s-3.1-1.9-7.2-2.1z" />
        </svg>
      );
    case 'USDC':
      return (
        <svg viewBox="0 0 32 32" width={size} height={size} className="shrink-0">
          <circle cx="16" cy="16" r="16" fill="#2775CA" />
          <circle cx="16" cy="16" r="10.5" fill="none" stroke="#FFF" strokeWidth="1.8" strokeDasharray="16 6" />
          <path fill="#FFF" d="M16.8 21.8v1.6h-1.6v-1.6c-1.8-.3-3-1.4-3.1-3h1.8c.1.9.7 1.5 1.8 1.5 1.1 0 1.8-.6 1.8-1.4 0-.7-.5-1.1-1.7-1.4l-1.1-.3c-1.7-.4-2.6-1.3-2.6-2.7 0-1.5 1.1-2.6 2.9-2.9v-1.6h1.6v1.6c1.6.3 2.7 1.3 2.8 2.8h-1.8c-.1-.8-.6-1.3-1.6-1.3-1 0-1.6.5-1.6 1.3 0 .7.5 1 1.5 1.3l1.1.3c1.9.5 2.8 1.4 2.8 2.8 0 1.6-1.1 2.7-3 3z" />
        </svg>
      );
    case 'TON':
      return (
        <svg viewBox="0 0 32 32" width={size} height={size} className="shrink-0">
          <circle cx="16" cy="16" r="16" fill="#0098EA" />
          <path fill="#FFF" d="M21.8 9.2H10.2c-2.1 0-3.4 2.3-2.3 4.1l7.1 11.4c.5.8 1.6.8 2.1 0l7.1-11.4c1.1-1.8-.2-4.1-2.4-4.1zm-6.7 11.9l-4.9-8.3c-.2-.4.1-.9.5-.9h4.4v9.2zm6.7-8.3l-4.9 8.3v-9.2h4.4c.4 0 .7.5.5.9z" />
        </svg>
      );
    case 'DOGE':
      return (
        <svg viewBox="0 0 32 32" width={size} height={size} className="shrink-0">
          <circle cx="16" cy="16" r="16" fill="#C2A633" />
          <path fill="#FFF" d="M12.2 9.5h4.2c4.1 0 6.8 2.5 6.8 6.5s-2.7 6.5-6.8 6.5h-4.2v-5.3H10v-2.2h2.2V9.5zm2.8 2.4v3.1h2.4v2.2H15v2.9h1.4c2.4 0 3.9-1.5 3.9-4.1s-1.5-4.1-3.9-4.1H15z" />
        </svg>
      );
    case 'ARB':
      return (
        <svg viewBox="0 0 32 32" width={size} height={size} className="shrink-0">
          <circle cx="16" cy="16" r="16" fill="#1C2C4C" />
          <path fill="#28A0F0" d="M17.2 8.2 24.5 21l-2.7 1.6-6.2-10.7 1.6-3.7Z" />
          <path fill="#FFF" d="M14.4 8.2 7.5 20.6l2.5 1.5 4.4-7.9 3.6 7.9 2.5-1.4-6.1-12.5Z" />
        </svg>
      );
    case 'PEPE':
      return (
        <svg viewBox="0 0 32 32" width={size} height={size} className="shrink-0">
          <circle cx="16" cy="16" r="16" fill="#3D9948" />
          <circle cx="12" cy="13" r="3" fill="#FFF" />
          <circle cx="20" cy="13" r="3" fill="#FFF" />
          <circle cx="12.5" cy="13" r="1.4" fill="#111827" />
          <circle cx="20.5" cy="13" r="1.4" fill="#111827" />
          <path d="M9.5 20.5c3.5 2.2 9.5 2.2 13 0" stroke="#B91C1C" strokeWidth="2.4" strokeLinecap="round" fill="none" />
        </svg>
      );
    default:
      return null;
  }
}

export function CoinIcon({ symbol, size = 32, className = '', imageUrl }: Props) {
  const uid = useId().replace(/:/g, '');
  const [imgFailed, setImgFailed] = useState(false);
  const base = normalizeBase(symbol);
  const inlineSvg = renderInlineSvg(base, size, uid);

  if (imageUrl && imageUrl.startsWith('http') && !imgFailed) {
    return (
      <img
        src={imageUrl}
        alt={base}
        width={size}
        height={size}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`rounded-full object-cover shrink-0 ring-1 ring-white/20 bg-slate-800 ${className}`}
        style={{ width: size, height: size }}
      />
    );
  }

  if (inlineSvg) {
    return (
      <div
        className={`relative rounded-full shrink-0 inline-flex items-center justify-center overflow-hidden shadow-sm ring-1 ring-white/15 ${className}`}
        style={{ width: size, height: size }}
        aria-label={base}
      >
        {inlineSvg}
      </div>
    );
  }

  const hash = base.split('').reduce((a, ch) => a + ch.charCodeAt(0), 0);
  const fallbackPalette = ['#1652F0', '#0369A1', '#047857', '#6D28D9', '#B45309', '#BE185D'];
  const bg = PALETTE[base] || fallbackPalette[hash % fallbackPalette.length];

  return (
    <div
      className={`relative rounded-full shrink-0 inline-flex items-center justify-center overflow-hidden shadow-sm ring-1 ring-white/20 ${className}`}
      style={{
        width: size,
        height: size,
        background: `linear-gradient(135deg, ${bg}, #0b1b48)`,
      }}
      aria-label={base}
      title={base}
    >
      <span
        className="font-black text-white select-none leading-none tracking-tight"
        style={{ fontSize: Math.max(9, Math.round(size * (base.length >= 4 ? 0.27 : 0.34))) }}
      >
        {base.slice(0, 4)}
      </span>
    </div>
  );
}
