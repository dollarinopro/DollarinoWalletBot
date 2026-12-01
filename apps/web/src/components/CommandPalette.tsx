import { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  CandlestickChart,
  Crosshair,
  Power,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Trophy,
  Wallet,
  X,
} from 'lucide-react';
import type { SmartTrader } from '@dollarino/core';
import type { Lang } from '../i18n';
import type { NavTab } from './AppShell';
import { ChainLogo } from './BrandLogos';
import { fmtSignedPct, shortAddr } from '../lib/format';

export function CommandPalette({
  open,
  lang,
  traders,
  autoLoopEnabled,
  onClose,
  onNavigate,
  onSelectTrader,
  onToggleBot,
  onKillSwitch,
}: {
  open: boolean;
  lang: Lang;
  traders: SmartTrader[];
  autoLoopEnabled: boolean;
  onClose: () => void;
  onNavigate: (p: NavTab) => void;
  onSelectTrader: (idOrAddr: string) => void;
  onToggleBot: () => void;
  onKillSwitch: () => void;
}) {
  const isFa = lang === 'fa';
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const trimmed = query.trim().toLowerCase();
  const looksLikeAddress =
    /^0x[a-fA-F0-9]{10,}$/.test(query.trim()) ||
    (/^[1-9A-HJ-NP-Za-km-z]{28,50}$/.test(query.trim()) && !query.trim().includes(' '));

  const pages = useMemo(
    () => [
      { id: 'wallet' as NavTab, label: isFa ? 'خانه · کیف‌پول و پوزیشن‌های زنده' : 'Home · Wallet & Live Positions', icon: Wallet },
      { id: 'quant' as NavTab, label: isFa ? 'ترمینال کوانت · سوپرچارت، ۶ استراتژی جدید و Perp DEX' : 'Quant Desk · SuperChart, 6 New Engines & Perp DEX', icon: CandlestickChart },
      { id: 'traders' as NavTab, label: isFa ? 'تریدرها · کشف نهنگ‌ها و تریدرها' : 'Traders · Whales & Top Traders', icon: Trophy },
      { id: 'radar' as NavTab, label: isFa ? 'رادار دکس · رادار زنده دکس‌اسکنر' : 'DEX Radar · Live DexScreener', icon: Crosshair },
      { id: 'shield' as NavTab, label: isFa ? 'سپر ضداسکم و هانی‌پات (GoPlus)' : 'Anti-Rug & Honeypot Shield', icon: ShieldCheck },
      { id: 'ai' as NavTab, label: isFa ? 'همکار AI و ژورنال هوشمند معاملات' : 'AI Coworker & Trading Journal', icon: Bot },
      { id: 'vault' as NavTab, label: isFa ? 'تنظیمات · ریسک، کارت سود و خزانه' : 'Settings · Risk, Profit Card & Vault', icon: Settings },
    ],
    [isFa]
  );

  const matchedTraders = useMemo(() => {
    if (!trimmed) return traders.slice(0, 4);
    return traders
      .filter(
        (tr) =>
          tr.name.toLowerCase().includes(trimmed) ||
          tr.handle.toLowerCase().includes(trimmed) ||
          tr.address.toLowerCase().includes(trimmed) ||
          tr.chain.toLowerCase().includes(trimmed)
      )
      .slice(0, 5);
  }, [traders, trimmed]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-md flex items-start justify-center pt-[10vh] p-3"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl panel rounded-[26px] border border-[var(--line-strong)] shadow-2xl overflow-hidden tab-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b hairline">
          <Search className="w-4 h-4 text-[var(--gold)] shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              isFa
                ? 'جستجوی صفحه، تریدر یا چسباندن آدرس کیف‌پول (0x / Solana)...'
                : 'Search pages, traders, or paste any wallet address (0x / Solana)...'
            }
            className="flex-1 bg-transparent text-sm text-main placeholder:text-dim outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg surface-soft grid place-items-center text-dim hover:text-main"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 max-h-[65vh] overflow-y-auto space-y-3">
          {looksLikeAddress && (
            <button
              type="button"
              onClick={() => {
                onSelectTrader(query.trim());
                onClose();
              }}
              className="w-full btn-gold rounded-2xl px-4 py-3 text-xs sm:text-sm flex items-center justify-between"
            >
              <span>{isFa ? 'بررسی کامل کیف‌پول و شبیه‌سازی ۷/۳۰ روزه:' : 'Inspect wallet & 7D/30D backtest:'}</span>
              <span className="num text-[11px] bg-black/25 px-2.5 py-1 rounded-lg">
                {shortAddr(query.trim())}
              </span>
            </button>
          )}

          <div>
            <div className="px-2 pb-1.5 text-[10px] font-extrabold text-dim uppercase tracking-wider">
              {isFa ? 'بخش‌های پلتفرم' : 'Navigation'}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {pages
                .filter((p) => !trimmed || p.label.toLowerCase().includes(trimmed))
                .map((p) => {
                  const Icon = p.icon;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        onNavigate(p.id);
                        onClose();
                      }}
                      className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl surface-soft hover:border-[var(--line-strong)] text-xs font-bold text-main text-start transition"
                    >
                      <Icon className="w-4 h-4 text-[var(--gold)] shrink-0" />
                      <span>{p.label}</span>
                    </button>
                  );
                })}
            </div>
          </div>

          {matchedTraders.length > 0 && (
            <div>
              <div className="px-2 pb-1.5 text-[10px] font-extrabold text-dim uppercase tracking-wider">
                {isFa ? 'تریدرهای سودده' : 'Top Traders'}
              </div>
              <div className="space-y-1">
                {matchedTraders.map((tr) => (
                  <button
                    key={tr.id}
                    type="button"
                    onClick={() => {
                      onSelectTrader(tr.id);
                      onClose();
                    }}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl hover:bg-[var(--soft)] transition text-start"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <ChainLogo chain={tr.chain} size={22} />
                      <div className="min-w-0">
                        <div className="text-xs font-black text-main truncate">{tr.name}</div>
                        <div className="text-[10px] text-dim num">{shortAddr(tr.address)}</div>
                      </div>
                    </div>
                    <span className="num text-xs font-black text-jade shrink-0">
                      30D {fmtSignedPct(tr.pnl30dPct)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="pt-2 border-t hairline flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                onToggleBot();
                onClose();
              }}
              className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 ${
                autoLoopEnabled ? 'btn-ghost' : 'btn-emerald'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              {autoLoopEnabled
                ? isFa
                  ? 'توقف موقت ربات ۲۴/۷'
                  : 'Pause 24/7 Bot'
                : isFa
                  ? 'روشن‌کردن ربات ۲۴/۷'
                  : 'Start 24/7 Bot'}
            </button>
            <button
              type="button"
              onClick={() => {
                onKillSwitch();
                onClose();
              }}
              className="py-2.5 px-4 rounded-xl btn-danger text-xs inline-flex items-center gap-1.5"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              {isFa ? 'توقف اضطراری' : 'Kill Switch'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
