import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api';

export interface UsdtTomanRate {
  usdtToman: number;
  high24hToman: number;
  low24hToman: number;
  change24hPct: number;
  dollarToman?: number;
  source: string;
  sourceNameFa: string;
  sourceNameEn: string;
  sourceUrl: string;
  arzdigitalUrl: string;
  live: boolean;
  updatedAt: string;
  cryptoUsdPrices: Record<string, number>;
}

const SHOW_TOMAN_KEY = 'dollarino_show_toman_v1';
const CUSTOM_RATE_KEY = 'dollarino_custom_usdt_toman_v1';

interface TomanContextValue {
  showToman: boolean;
  setShowToman: (next: boolean) => void;
  toggleToman: () => void;
  usdtToman: number;
  liveUsdtToman: number;
  customRate: number | null;
  setCustomRate: (val: number | null) => void;
  rate: UsdtTomanRate | null;
  loadingRate: boolean;
  refreshRate: (force?: boolean) => Promise<void>;
  calculatorOpen: boolean;
  setCalculatorOpen: (open: boolean) => void;
}

const TomanContext = createContext<TomanContextValue>({
  showToman: true,
  setShowToman: () => {},
  toggleToman: () => {},
  usdtToman: 299_640,
  liveUsdtToman: 299_640,
  customRate: null,
  setCustomRate: () => {},
  rate: null,
  loadingRate: false,
  refreshRate: async () => {},
  calculatorOpen: false,
  setCalculatorOpen: () => {},
});

export function formatTomanExact(
  usd: number,
  usdtToman: number,
  options?: { signed?: boolean; unit?: 'fa' | 'en' | 'short' }
): string {
  const safeUsd = Number.isFinite(usd) ? usd : 0;
  const raw = Math.round(safeUsd * usdtToman);
  const abs = Math.abs(raw);
  const sign = options?.signed ? (raw > 0 ? '+' : raw < 0 ? '-' : '') : raw < 0 ? '-' : '';
  const unit = options?.unit === 'en' ? ' IRT' : options?.unit === 'short' ? ' ت' : ' تومان';
  return `${sign}${abs.toLocaleString('en-US')}${unit}`;
}

export function formatTomanParts(
  usd: number,
  usdtToman: number,
  options?: { signed?: boolean; compact?: boolean; lang?: 'fa' | 'en' }
): { numPart: string; unitPart: string } {
  const safeUsd = Number.isFinite(usd) ? usd : 0;
  const raw = Math.round(safeUsd * usdtToman);
  const abs = Math.abs(raw);
  const sign = options?.signed ? (raw > 0 ? '+' : raw < 0 ? '-' : '') : raw < 0 ? '-' : '';
  const isEn = options?.lang === 'en';

  if (options?.compact) {
    if (abs >= 1_000_000_000) {
      const v = (abs / 1_000_000_000).toFixed(2).replace(/\.00$/, '');
      return { numPart: `${sign}${v}`, unitPart: isEn ? 'B IRT' : 'میلیارد ت' };
    }
    if (abs >= 1_000_000) {
      const v = (abs / 1_000_000).toFixed(abs >= 100_000_000 ? 1 : 2).replace(/\.00$/, '');
      return { numPart: `${sign}${v}`, unitPart: isEn ? 'M IRT' : 'میلیون ت' };
    }
    if (abs >= 10_000) {
      const v = Math.round(abs / 1_000);
      return { numPart: `${sign}${v.toLocaleString('en-US')}`, unitPart: isEn ? 'K IRT' : 'هزار ت' };
    }
  }
  return { numPart: `${sign}${abs.toLocaleString('en-US')}`, unitPart: isEn ? 'IRT' : 'تومان' };
}

export function formatTomanSmart(
  usd: number,
  usdtToman: number,
  options?: { signed?: boolean; compact?: boolean; lang?: 'fa' | 'en' }
): string {
  const { numPart, unitPart } = formatTomanParts(usd, usdtToman, options);
  return `${numPart} ${unitPart}`;
}

export const TomanProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [showToman, setShowTomanState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(SHOW_TOMAN_KEY);
      if (saved === '0') return false;
      if (saved === '1') return true;
    } catch {
      // ignore
    }
    return true;
  });

  const [customRate, setCustomRateState] = useState<number | null>(() => {
    try {
      const raw = Number(localStorage.getItem(CUSTOM_RATE_KEY) || 0);
      if (Number.isFinite(raw) && raw >= 50_000 && raw <= 2_000_000) return Math.round(raw);
    } catch {
      // ignore
    }
    return null;
  });

  const [rate, setRate] = useState<UsdtTomanRate | null>(null);
  const [loadingRate, setLoadingRate] = useState(false);
  const [calculatorOpen, setCalculatorOpen] = useState(false);

  const setShowToman = useCallback((next: boolean) => {
    setShowTomanState(next);
    try {
      localStorage.setItem(SHOW_TOMAN_KEY, next ? '1' : '0');
    } catch {
      // ignore
    }
  }, []);

  const toggleToman = useCallback(() => {
    setShowTomanState((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SHOW_TOMAN_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const setCustomRate = useCallback((val: number | null) => {
    const clean = val && Number.isFinite(val) && val >= 50_000 && val <= 2_000_000 ? Math.round(val) : null;
    setCustomRateState(clean);
    try {
      if (clean) localStorage.setItem(CUSTOM_RATE_KEY, String(clean));
      else localStorage.removeItem(CUSTOM_RATE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const refreshRate = useCallback(async (force = false) => {
    setLoadingRate(true);
    try {
      const res = await api.getUsdtTomanRate(force);
      if (res.rate) setRate(res.rate);
    } catch {
      // keep previous rate if transient network hiccup
    } finally {
      setLoadingRate(false);
    }
  }, []);

  useEffect(() => {
    void refreshRate(false);
    const iv = window.setInterval(() => void refreshRate(false), 60_000);
    return () => window.clearInterval(iv);
  }, [refreshRate]);

  const liveUsdtToman = rate?.usdtToman ?? 299_640;
  const usdtToman = customRate ?? liveUsdtToman;

  const value = useMemo<TomanContextValue>(
    () => ({
      showToman,
      setShowToman,
      toggleToman,
      usdtToman,
      liveUsdtToman,
      customRate,
      setCustomRate,
      rate,
      loadingRate,
      refreshRate,
      calculatorOpen,
      setCalculatorOpen,
    }),
    [
      showToman,
      setShowToman,
      toggleToman,
      usdtToman,
      liveUsdtToman,
      customRate,
      setCustomRate,
      rate,
      loadingRate,
      refreshRate,
      calculatorOpen,
    ]
  );

  return <TomanContext.Provider value={value}>{children}</TomanContext.Provider>;
};

export function useToman(): TomanContextValue {
  return useContext(TomanContext);
}

/**
 * Clean inline/block Toman equivalent tag — automatically hidden when showToman is OFF or hideBalances is ON.
 */
export const TomanEq: React.FC<{
  usd: number;
  signed?: boolean;
  compact?: boolean;
  hidden?: boolean;
  lang?: 'fa' | 'en';
  prefix?: string;
  className?: string;
}> = ({ usd, signed = false, compact = true, hidden = false, lang = 'fa', prefix = '≈', className = '' }) => {
  const { showToman, usdtToman } = useToman();
  if (!showToman || hidden || !Number.isFinite(usd)) return null;
  const exact = formatTomanExact(usd, usdtToman, { signed, unit: lang });
  const { numPart, unitPart } = formatTomanParts(usd, usdtToman, { signed, compact, lang });
  const isNeg = numPart.startsWith('-');
  const isPos = numPart.startsWith('+');
  const cleanDigits = isNeg || isPos ? numPart.slice(1) : numPart;
  return (
    <span
      dir={lang === 'fa' ? 'rtl' : 'ltr'}
      title={exact}
      className={`inline-flex items-center gap-1 whitespace-nowrap tabular-nums ${className}`}
    >
      {prefix && <span>{prefix.trim()}</span>}
      {lang === 'fa' ? (
        <>
          {isNeg && <span>منفی</span>}
          {isPos && <span dir="ltr">+{cleanDigits}</span>}
          {!isPos && <span dir="ltr">{cleanDigits}</span>}
        </>
      ) : (
        <bdi dir="ltr">{numPart}</bdi>
      )}
      <span>{unitPart}</span>
    </span>
  );
};
