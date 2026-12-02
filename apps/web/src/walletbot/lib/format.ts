import type { ChainId } from '@dollarino/core';

export function fmtUsd(v: number, digits = 2): string {
  if (!Number.isFinite(v)) return '$0.00';
  const sign = v < 0 ? '-' : '';
  const abs = Math.abs(v);
  if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  return `${sign}$${abs.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

export function fmtSignedUsd(v: number): string {
  const prefix = v > 0 ? '+' : '';
  return `${prefix}${fmtUsd(v)}`;
}

export function fmtSignedPct(v: number): string {
  if (!Number.isFinite(v)) return '0.0%';
  const prefix = v > 0 ? '+' : '';
  return `${prefix}${v.toFixed(1)}%`;
}

export function fmtTokenPrice(p: number): string {
  if (!Number.isFinite(p) || p <= 0) return '$0.00';
  if (p >= 100) return `$${p.toFixed(2)}`;
  if (p >= 1) return `$${p.toFixed(4)}`;
  if (p >= 0.01) return `$${p.toFixed(5)}`;
  if (p >= 0.0001) return `$${p.toFixed(6)}`;
  return `$${p.toFixed(8)}`;
}

export function shortAddr(addr: string): string {
  if (!addr || addr.length < 12) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

export function fmtAge(minutes: number, isEn: boolean): string {
  if (minutes < 60) return isEn ? `${minutes}m` : `${minutes} دقیقه`;
  const h = Math.floor(minutes / 60);
  if (h < 24) return isEn ? `${h}h` : `${h} ساعت`;
  const d = Math.floor(h / 24);
  return isEn ? `${d}d` : `${d} روز`;
}

export function fmtTimeAgo(iso: string, isEn: boolean): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return isEn ? `${diffSec}s ago` : `${diffSec} ثانیه پیش`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return isEn ? `${min}m ago` : `${min} دقیقه پیش`;
  const h = Math.floor(min / 60);
  if (h < 24) return isEn ? `${h}h ago` : `${h} ساعت پیش`;
  return isEn ? `${Math.floor(h / 24)}d ago` : `${Math.floor(h / 24)} روز پیش`;
}

/**
 * Full date + clock timestamp (Jalali YYYY/MM/DD · HH:mm:ss for Persian, Gregorian for English)
 */
export function fmtFullDateTime(isoOrTs: string | number | undefined | null, isEn = false): string {
  if (!isoOrTs) return '—';
  const d = typeof isoOrTs === 'number' ? new Date(isoOrTs) : new Date(isoOrTs);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    if (isEn) {
      const dateStr = d.toLocaleDateString('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' });
      const timeStr = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
      return `${dateStr} · ${timeStr}`;
    }
    const dateStr = d.toLocaleDateString('fa-IR', { year: 'numeric', month: '2-digit', day: '2-digit' });
    const timeStr = d.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
    return `${dateStr} · ${timeStr}`;
  } catch {
    return d.toISOString().slice(0, 19).replace('T', ' ');
  }
}

export function fmtHoldDuration(openedAt?: string, closedAt?: string, isEn = false): string {
  if (!openedAt) return '';
  const start = Date.parse(openedAt);
  const end = closedAt ? Date.parse(closedAt) : Date.now();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return '';
  const sec = Math.floor((end - start) / 1000);
  if (sec < 60) return isEn ? `${sec}s` : `${sec} ثانیه`;
  const min = Math.floor(sec / 60);
  if (min < 60) return isEn ? `${min}m` : `${min} دقیقه`;
  const hrs = Math.floor(min / 60);
  const remMin = min % 60;
  if (hrs < 24) return isEn ? `${hrs}h ${remMin}m` : `${hrs}س ${remMin}د`;
  const days = Math.floor(hrs / 24);
  return isEn ? `${days}d ${hrs % 24}h` : `${days} روز ${hrs % 24}س`;
}

export const CHAIN_META: Record<ChainId, { label: string; short: string; color: string; bg: string; explorer: string }> = {
  solana: {
    label: 'Solana',
    short: 'SOL',
    color: '#14f195',
    bg: 'rgba(20, 241, 149, 0.14)',
    explorer: 'https://solscan.io/account/',
  },
  tron: {
    label: 'Tron',
    short: 'TRX',
    color: '#ef0027',
    bg: 'rgba(239, 0, 39, 0.14)',
    explorer: 'https://tronscan.org/#/address/',
  },
  bsc: {
    label: 'BNB Chain',
    short: 'BSC',
    color: '#f3ba2f',
    bg: 'rgba(243, 186, 47, 0.16)',
    explorer: 'https://bscscan.com/address/',
  },
  base: {
    label: 'Base',
    short: 'BASE',
    color: '#3b82f6',
    bg: 'rgba(59, 130, 246, 0.16)',
    explorer: 'https://basescan.org/address/',
  },
  arbitrum: {
    label: 'Arbitrum',
    short: 'ARB',
    color: '#38bdf8',
    bg: 'rgba(56, 189, 248, 0.16)',
    explorer: 'https://arbiscan.io/address/',
  },
  ethereum: {
    label: 'Ethereum',
    short: 'ETH',
    color: '#818cf8',
    bg: 'rgba(129, 140, 248, 0.16)',
    explorer: 'https://etherscan.io/address/',
  },
};
