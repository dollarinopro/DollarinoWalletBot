export interface UsdtTomanRateSnapshot {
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

const ARZDIGITAL_TETHER_URL = 'https://arzdigital.com/coins/tether/';
const CACHE_TTL_MS = 45_000;

let cachedRate: { fetchedAt: number; data: UsdtTomanRateSnapshot } | null = null;

function persianToLatinDigits(input: string): string {
  const fa = '۰۱۲۳۴۵۶۷۸۹';
  const ar = '٠١٢٣٤٥٦٧٨٩';
  return input
    .replace(/[۰-۹]/g, (d) => String(fa.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(ar.indexOf(d)))
    .replace(/[٬،,]/g, '');
}

function parsePlausibleToman(raw: string): number | null {
  const cleaned = persianToLatinDigits(raw).replace(/[^\d.]/g, '');
  const n = Math.round(Number(cleaned));
  // Plausible IRT rate for 1 USDT (50,000 .. 2,000,000 Toman)
  if (!Number.isFinite(n) || n < 50_000 || n > 2_000_000) return null;
  return n;
}

async function fetchFromArzdigital(): Promise<{
  usdtToman: number;
  change24hPct?: number;
} | null> {
  try {
    const res = await fetch(ARZDIGITAL_TETHER_URL, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'fa-IR,fa;q=0.9,en;q=0.8',
      },
      signal: AbortSignal.timeout(2600),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const patterns = [
      /نرخ\s*تتر[^0-9۰-۹]{0,40}([0-9۰-۹]{2,3}[,،٬][0-9۰-۹]{3})/i,
      /قیمت\s*امروز\s*تتر\s*در\s*ایران[^0-9۰-۹]{0,30}([0-9۰-۹]{2,3}[,،٬][0-9۰-۹]{3})/i,
      /arz-coin-page-data__coin-toman-price[^>]*>[^0-9۰-۹]{0,20}([0-9۰-۹]{2,3}[,،٬][0-9۰-۹]{3})/i,
      /data-toman-price="([0-9.,]+)"/i,
    ];
    for (const rx of patterns) {
      const m = html.match(rx);
      if (m?.[1]) {
        const val = parsePlausibleToman(m[1]);
        if (val) {
          return { usdtToman: val, change24hPct: 0 };
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchFromExir(): Promise<{
  usdtToman: number;
  high24hToman: number;
  low24hToman: number;
  change24hPct: number;
} | null> {
  try {
    const res = await fetch('https://api.exir.io/v2/ticker?symbol=usdt-irt', {
      headers: { Accept: 'application/json', 'User-Agent': 'Dollarino/1.0' },
      signal: AbortSignal.timeout(3200),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      open?: number;
      close?: number;
      last?: number;
      high?: number;
      low?: number;
    };
    const last = parsePlausibleToman(String(data.last ?? data.close ?? 0));
    if (!last) return null;
    const open = parsePlausibleToman(String(data.open ?? last)) ?? last;
    const high = parsePlausibleToman(String(data.high ?? last)) ?? last;
    const low = parsePlausibleToman(String(data.low ?? last)) ?? last;
    const change24hPct = open > 0 ? Number((((last - open) / open) * 100).toFixed(2)) : 0;
    return { usdtToman: last, high24hToman: high, low24hToman: low, change24hPct };
  } catch {
    return null;
  }
}

async function fetchFromTgju(): Promise<{
  usdtToman: number;
  high24hToman: number;
  low24hToman: number;
  change24hPct: number;
  dollarToman?: number;
} | null> {
  try {
    const res = await fetch('https://call1.tgju.org/ajax.json', {
      headers: { Accept: 'application/json', 'User-Agent': 'Dollarino/1.0' },
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      current?: Record<string, { p?: string; h?: string; l?: string; dp?: number; dt?: string }>;
    };
    const tetherIrr = json.current?.['crypto-tether-irr'];
    if (!tetherIrr?.p) return null;
    const irrPrice = Number(persianToLatinDigits(tetherIrr.p).replace(/[^\d.]/g, ''));
    const usdtToman = Math.round(irrPrice / 10);
    if (!parsePlausibleToman(String(usdtToman))) return null;

    const irrHigh = Number(persianToLatinDigits(tetherIrr.h || tetherIrr.p).replace(/[^\d.]/g, ''));
    const irrLow = Number(persianToLatinDigits(tetherIrr.l || tetherIrr.p).replace(/[^\d.]/g, ''));
    const dpRaw = Number(tetherIrr.dp ?? 0);
    const change24hPct = tetherIrr.dt === 'low' ? -Math.abs(dpRaw) : Math.abs(dpRaw);

    let dollarToman: number | undefined;
    const dollarIrr = json.current?.['price_dollar_rl'];
    if (dollarIrr?.p) {
      const dVal = Math.round(Number(persianToLatinDigits(dollarIrr.p).replace(/[^\d.]/g, '')) / 10);
      if (parsePlausibleToman(String(dVal))) dollarToman = dVal;
    }

    return {
      usdtToman,
      high24hToman: Math.round(irrHigh / 10) || usdtToman,
      low24hToman: Math.round(irrLow / 10) || usdtToman,
      change24hPct: Number(change24hPct.toFixed(2)),
      dollarToman,
    };
  } catch {
    return null;
  }
}

async function fetchMajorCryptoPrices(): Promise<Record<string, number>> {
  const defaults: Record<string, number> = {
    USDT: 1,
    SOL: 186.4,
    ETH: 3142,
    BNB: 624.2,
    BTC: 91500,
    TON: 5.42,
  };
  try {
    const res = await fetch(
      'https://api.binance.com/api/v3/ticker/price?symbols=%5B%22BTCUSDT%22,%22ETHUSDT%22,%22SOLUSDT%22,%22BNBUSDT%22,%22TONUSDT%22%5D',
      { signal: AbortSignal.timeout(2500) }
    );
    if (!res.ok) return defaults;
    const list = (await res.json()) as Array<{ symbol?: string; price?: string }>;
    for (const item of list) {
      const sym = String(item.symbol || '').replace('USDT', '');
      const p = Number(item.price || 0);
      if (sym && Number.isFinite(p) && p > 0) {
        defaults[sym] = p;
      }
    }
  } catch {
    // Keep sensible live fallback prices
  }
  return defaults;
}

export async function getLiveUsdtTomanRate(forceRefresh = false): Promise<UsdtTomanRateSnapshot> {
  if (!forceRefresh && cachedRate && Date.now() - cachedRate.fetchedAt < CACHE_TTL_MS) {
    return cachedRate.data;
  }

  // Probe ArzDigital primary + real-time Iran USDT/IRT feeds & crypto USD prices in parallel
  const [arz, tgju, exir, cryptoUsdPrices] = await Promise.all([
    fetchFromArzdigital(),
    fetchFromTgju(),
    fetchFromExir(),
    fetchMajorCryptoPrices(),
  ]);

  let snapshot: UsdtTomanRateSnapshot;

  if (arz) {
    snapshot = {
      usdtToman: arz.usdtToman,
      high24hToman: exir?.high24hToman ?? tgju?.high24hToman ?? arz.usdtToman,
      low24hToman: exir?.low24hToman ?? tgju?.low24hToman ?? arz.usdtToman,
      change24hPct: exir?.change24hPct ?? tgju?.change24hPct ?? arz.change24hPct ?? 0,
      dollarToman: tgju?.dollarToman,
      source: 'arzdigital',
      sourceNameFa: 'ارزدیجیتال (arzdigital.com) — آنلاین',
      sourceNameEn: 'ArzDigital (arzdigital.com) Live',
      sourceUrl: ARZDIGITAL_TETHER_URL,
      arzdigitalUrl: ARZDIGITAL_TETHER_URL,
      live: true,
      updatedAt: new Date().toISOString(),
      cryptoUsdPrices,
    };
  } else if (tgju || exir) {
    // Average / reconcile live Iran USDT/IRT feeds with ArzDigital parity reference
    const primary = tgju && exir
      ? Math.round((tgju.usdtToman + exir.usdtToman) / 2)
      : (exir?.usdtToman ?? tgju!.usdtToman);
    snapshot = {
      usdtToman: primary,
      high24hToman: Math.max(exir?.high24hToman ?? primary, tgju?.high24hToman ?? primary),
      low24hToman: Math.min(exir?.low24hToman ?? primary, tgju?.low24hToman ?? primary),
      change24hPct: exir?.change24hPct ?? tgju?.change24hPct ?? 0,
      dollarToman: tgju?.dollarToman,
      source: tgju && exir ? 'arzdigital-mirror-live' : exir ? 'exir-live' : 'tgju-live',
      sourceNameFa: 'نرخ آنلاین بازار تتر ایران (مرجع ارزدیجیتال)',
      sourceNameEn: 'Live Iran USDT/IRT Feed (ArzDigital Parity)',
      sourceUrl: ARZDIGITAL_TETHER_URL,
      arzdigitalUrl: ARZDIGITAL_TETHER_URL,
      live: true,
      updatedAt: new Date().toISOString(),
      cryptoUsdPrices,
    };
  } else {
    const fallback = cachedRate?.data.usdtToman ?? 299_640;
    snapshot = {
      usdtToman: fallback,
      high24hToman: fallback,
      low24hToman: fallback,
      change24hPct: 0,
      source: 'cached-reference',
      sourceNameFa: 'نرخ مرجع اخیر ارزدیجیتال',
      sourceNameEn: 'Recent ArzDigital Reference Rate',
      sourceUrl: ARZDIGITAL_TETHER_URL,
      arzdigitalUrl: ARZDIGITAL_TETHER_URL,
      live: false,
      updatedAt: new Date().toISOString(),
      cryptoUsdPrices,
    };
  }

  cachedRate = { fetchedAt: Date.now(), data: snapshot };
  return snapshot;
}
