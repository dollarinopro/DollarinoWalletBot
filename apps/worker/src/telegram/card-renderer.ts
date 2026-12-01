import { initWasm, Resvg } from '@resvg/resvg-wasm';
import QRCode from 'qrcode';
import { DOLLARINO_LOGO_PNG_B64, VAZIRMATN_BOLD_TTF_B64 } from '../assets/card-assets.js';

let wasmReadyPromise: Promise<boolean> | null = null;
let cachedFontBytes: Uint8Array | null = null;

function b64ToUint8(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function getFontBytes(): Uint8Array {
  if (!cachedFontBytes) {
    cachedFontBytes = b64ToUint8(VAZIRMATN_BOLD_TTF_B64);
  }
  return cachedFontBytes;
}

export async function ensureResvgReady(): Promise<boolean> {
  if (wasmReadyPromise) return wasmReadyPromise;
  wasmReadyPromise = (async () => {
    try {
      // @ts-expect-error Cloudflare Wrangler resolves .wasm imports at bundle time
      const mod = await import('@resvg/resvg-wasm/index_bg.wasm');
      await initWasm(mod.default as unknown as WebAssembly.Module);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/already initialized/i.test(msg)) return true;
      try {
        const fsMod = await import('node:fs');
        const modCreate = await import('node:module');
        const req = modCreate.createRequire(import.meta.url);
        const wasmPath = req.resolve('@resvg/resvg-wasm/index_bg.wasm');
        const buf = fsMod.readFileSync(wasmPath);
        await initWasm(buf);
        return true;
      } catch (nodeErr) {
        const nMsg = nodeErr instanceof Error ? nodeErr.message : String(nodeErr);
        if (/already initialized/i.test(nMsg)) return true;
        return false;
      }
    }
  })();
  return wasmReadyPromise;
}

function escXml(v: string): string {
  return String(v || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function fmtSignedPct(val: number): string {
  const n = Number.isFinite(val) ? val : 0;
  return `${n >= 0 ? '+' : '-'}${Math.abs(n).toFixed(2)}%`;
}

export function fmtPriceUsd(val: number | null | undefined): string {
  const n = Number(val || 0);
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n < 0.0001) return `$${n.toExponential(2)}`;
  if (n < 0.01) return `$${n.toPrecision(4)}`;
  if (n < 1) return `$${n.toFixed(4)}`;
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
}

async function buildQrDataUri(url: string): Promise<string> {
  try {
    return await QRCode.toDataURL(url, {
      width: 140,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    });
  } catch {
    return '';
  }
}

export interface TradePctCardInput {
  tokenSymbol: string;
  chain: string;
  strategyLabel: string; // e.g. 'COPY TRADE' | 'DEX RADAR' | 'COMPOUND 70/20/10'
  executionMode: 'paper' | 'live_vault';
  roiPct: number; // STRICTLY PERCENTAGE ONLY — NO DOLLAR AMOUNT!
  entryPriceUsd: number;
  exitPriceUsd: number;
  holdMinutes: number;
  exitReason: string;
  traderName?: string;
  verifyUrl?: string;
  closedAtIso?: string;
}

export async function renderTradeResultPctCardPng(input: TradePctCardInput): Promise<Uint8Array> {
  await ensureResvgReady();
  const win = input.roiPct >= 0;
  const accent = win ? '#10b981' : '#f43f5e';
  const accentGlow = win ? '#34d399' : '#fb7185';
  const bgTop = win ? '#061529' : '#180c1c';
  const bgBot = '#030816';
  const qrUri = await buildQrDataUri(input.verifyUrl || 'https://dollarino.app');
  const logoUri = `data:image/png;base64,${DOLLARINO_LOGO_PNG_B64}`;
  const pctStr = fmtSignedPct(input.roiPct);
  const modeBadge = input.executionMode === 'live_vault' ? 'LIVE ON-CHAIN' : 'DEMO PARITY';
  const statusLabel = win ? 'PROFIT TARGET SECURED' : 'PROTECTIVE STOP TRIGGERED';
  const holdText =
    input.holdMinutes < 60
      ? `${Math.max(1, Math.round(input.holdMinutes))}m`
      : `${(input.holdMinutes / 60).toFixed(1)}h`;

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${bgTop}" />
      <stop offset="55%" stop-color="#071126" />
      <stop offset="100%" stop-color="${bgBot}" />
    </linearGradient>
    <radialGradient id="glow1" cx="78%" cy="32%" r="48%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.28" />
      <stop offset="100%" stop-color="${accent}" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="glow2" cx="20%" cy="80%" r="45%">
      <stop offset="0%" stop-color="#3b82f6" stop-opacity="0.22" />
      <stop offset="100%" stop-color="#3b82f6" stop-opacity="0" />
    </radialGradient>
  </defs>

  <rect width="1200" height="675" rx="34" fill="url(#bg)" />
  <rect width="1200" height="675" rx="34" fill="url(#glow1)" />
  <rect width="1200" height="675" rx="34" fill="url(#glow2)" />
  <rect x="18" y="18" width="1164" height="639" rx="28" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="2" />

  <!-- Top Brand Header -->
  <image href="${logoUri}" x="52" y="46" width="56" height="56" />
  <text x="124" y="74" fill="#f8fafc" font-family="Vazirmatn" font-size="28" font-weight="700">DOLLARINO WALLET</text>
  <text x="124" y="100" fill="#94a3b8" font-family="Vazirmatn" font-size="16">NON-CUSTODIAL AUTONOMOUS TRADE RESULT</text>

  <!-- Right Mode & Chain Pills -->
  <rect x="810" y="50" width="170" height="40" rx="20" fill="rgba(59,130,246,0.22)" stroke="rgba(96,165,250,0.5)" />
  <text x="895" y="76" text-anchor="middle" fill="#bae6fd" font-family="Vazirmatn" font-size="15" font-weight="700">${escXml(input.chain.toUpperCase())}</text>

  <rect x="994" y="50" width="154" height="40" rx="20" fill="${win ? 'rgba(16,185,129,0.2)' : 'rgba(244,63,94,0.2)'}" stroke="${accent}" />
  <text x="1071" y="76" text-anchor="middle" fill="${accentGlow}" font-family="Vazirmatn" font-size="15" font-weight="700">${escXml(modeBadge)}</text>

  <!-- Token & Strategy Title -->
  <text x="56" y="184" fill="#f8fafc" font-family="Vazirmatn" font-size="56" font-weight="700">${escXml(input.tokenSymbol.toUpperCase())}</text>
  <rect x="56" y="206" width="290" height="36" rx="12" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.14)" />
  <text x="201" y="230" text-anchor="middle" fill="#cbd5e1" font-family="Vazirmatn" font-size="16" font-weight="700">${escXml(input.strategyLabel.toUpperCase())}</text>

  <!-- Giant ROI Percentage Only (Zero Dollar Amounts) -->
  <text x="56" y="294" fill="${accentGlow}" font-family="Vazirmatn" font-size="18" font-weight="700">${escXml(statusLabel)}</text>
  <text x="56" y="408" fill="${accentGlow}" font-family="Vazirmatn" font-size="112" font-weight="700">${escXml(pctStr)}</text>
  <text x="56" y="446" fill="#94a3b8" font-family="Vazirmatn" font-size="17">VERIFIED ROI PERCENTAGE (PRIVACY-SAFE • NO CAPITAL DISCLOSED)</text>

  <!-- Bottom Telemetry Strip -->
  <rect x="52" y="486" width="895" height="122" rx="22" fill="rgba(15,23,42,0.72)" stroke="rgba(255,255,255,0.12)" />

  <text x="84" y="526" fill="#94a3b8" font-family="Vazirmatn" font-size="15">ENTRY PRICE</text>
  <text x="84" y="566" fill="#f8fafc" font-family="Vazirmatn" font-size="25" font-weight="700">${escXml(fmtPriceUsd(input.entryPriceUsd))}</text>

  <text x="305" y="526" fill="#94a3b8" font-family="Vazirmatn" font-size="15">EXIT PRICE</text>
  <text x="305" y="566" fill="${accentGlow}" font-family="Vazirmatn" font-size="25" font-weight="700">${escXml(fmtPriceUsd(input.exitPriceUsd))}</text>

  <text x="530" y="526" fill="#94a3b8" font-family="Vazirmatn" font-size="15">EXIT TRIGGER</text>
  <text x="530" y="566" fill="#e2e8f0" font-family="Vazirmatn" font-size="22" font-weight="700">${escXml(input.exitReason.slice(0, 18))}</text>

  <text x="775" y="526" fill="#94a3b8" font-family="Vazirmatn" font-size="15">DURATION</text>
  <text x="775" y="566" fill="#38bdf8" font-family="Vazirmatn" font-size="25" font-weight="700">${escXml(holdText)}</text>

  <!-- Right QR Verification Box -->
  <rect x="974" y="454" width="174" height="174" rx="22" fill="#ffffff" />
  ${qrUri ? `<image href="${qrUri}" x="988" y="464" width="146" height="146" />` : ''}
  <text x="1061" y="618" text-anchor="middle" fill="#0f172a" font-family="Vazirmatn" font-size="12" font-weight="700">SCAN TO VERIFY</text>
</svg>`;

  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: 1200 },
    font: {
      fontBuffers: [getFontBytes()],
      defaultFontFamily: 'Vazirmatn',
    },
  });
  return resvg.render().asPng();
}

export interface Digest24hPctCardInput {
  netRoiPct: number; // Sum / portfolio % return over 24h
  avgTradePct: number;
  winRatePct: number;
  bestTradeSymbol: string;
  bestTradePct: number;
  totalTrades: number;
  winTrades: number;
  shieldedSlTrades: number;
  dateLabel: string;
  verifyUrl?: string;
}

export async function render24hDigestPctCardPng(input: Digest24hPctCardInput): Promise<Uint8Array> {
  await ensureResvgReady();
  const win = input.netRoiPct >= 0;
  const accent = win ? '#10b981' : '#f43f5e';
  const accentGlow = win ? '#34d399' : '#fb7185';
  const qrUri = await buildQrDataUri(input.verifyUrl || 'https://dollarino.app');
  const logoUri = `data:image/png;base64,${DOLLARINO_LOGO_PNG_B64}`;

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675">
  <defs>
    <linearGradient id="bg24" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#051329" />
      <stop offset="50%" stop-color="#0a1c3f" />
      <stop offset="100%" stop-color="#030712" />
    </linearGradient>
    <radialGradient id="g24" cx="75%" cy="28%" r="52%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.26" />
      <stop offset="100%" stop-color="${accent}" stop-opacity="0" />
    </radialGradient>
  </defs>

  <rect width="1200" height="675" rx="34" fill="url(#bg24)" />
  <rect width="1200" height="675" rx="34" fill="url(#g24)" />
  <rect x="18" y="18" width="1164" height="639" rx="28" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="2" />

  <image href="${logoUri}" x="52" y="46" width="56" height="56" />
  <text x="124" y="74" fill="#f8fafc" font-family="Vazirmatn" font-size="28" font-weight="700">DOLLARINO 24H PERFORMANCE</text>
  <text x="124" y="100" fill="#94a3b8" font-family="Vazirmatn" font-size="16">${escXml(input.dateLabel)} • PERCENTAGE-ONLY VERIFIED DIGEST</text>

  <rect x="926" y="50" width="222" height="42" rx="21" fill="rgba(59,130,246,0.22)" stroke="rgba(96,165,250,0.5)" />
  <text x="1037" y="77" text-anchor="middle" fill="#bae6fd" font-family="Vazirmatn" font-size="16" font-weight="700">24H BOT REPORT</text>

  <text x="56" y="190" fill="#93c5fd" font-family="Vazirmatn" font-size="22" font-weight="700">24-HOUR AGGREGATE BOT ROI (%)</text>
  <text x="56" y="318" fill="${accentGlow}" font-family="Vazirmatn" font-size="118" font-weight="700">${escXml(fmtSignedPct(input.netRoiPct))}</text>
  <text x="56" y="362" fill="#cbd5e1" font-family="Vazirmatn" font-size="20">WIN RATE: ${input.winRatePct.toFixed(1)}%  •  CLOSED TRADES: ${input.totalTrades}  •  AVG TRADE: ${escXml(fmtSignedPct(input.avgTradePct))}</text>

  <!-- 4 Stat Tiles -->
  <rect x="52" y="420" width="215" height="184" rx="22" fill="rgba(15,23,42,0.75)" stroke="rgba(255,255,255,0.12)" />
  <text x="76" y="462" fill="#94a3b8" font-family="Vazirmatn" font-size="15">WIN RATE</text>
  <text x="76" y="520" fill="#34d399" font-family="Vazirmatn" font-size="40" font-weight="700">${input.winRatePct.toFixed(1)}%</text>
  <text x="76" y="564" fill="#cbd5e1" font-family="Vazirmatn" font-size="15">${input.winTrades} / ${input.totalTrades} Wins</text>

  <rect x="285" y="420" width="225" height="184" rx="22" fill="rgba(15,23,42,0.75)" stroke="rgba(255,255,255,0.12)" />
  <text x="309" y="462" fill="#94a3b8" font-family="Vazirmatn" font-size="15">BEST TRADE</text>
  <text x="309" y="520" fill="#fbbf24" font-family="Vazirmatn" font-size="38" font-weight="700">${escXml(fmtSignedPct(input.bestTradePct))}</text>
  <text x="309" y="564" fill="#cbd5e1" font-family="Vazirmatn" font-size="15">${escXml(input.bestTradeSymbol.toUpperCase())}</text>

  <rect x="528" y="420" width="205" height="184" rx="22" fill="rgba(15,23,42,0.75)" stroke="rgba(255,255,255,0.12)" />
  <text x="552" y="462" fill="#94a3b8" font-family="Vazirmatn" font-size="15">AVG RETURN</text>
  <text x="552" y="520" fill="#38bdf8" font-family="Vazirmatn" font-size="38" font-weight="700">${escXml(fmtSignedPct(input.avgTradePct))}</text>
  <text x="552" y="564" fill="#cbd5e1" font-family="Vazirmatn" font-size="15">Per Position</text>

  <rect x="751" y="420" width="200" height="184" rx="22" fill="rgba(15,23,42,0.75)" stroke="rgba(255,255,255,0.12)" />
  <text x="775" y="462" fill="#94a3b8" font-family="Vazirmatn" font-size="15">SHIELDED SL</text>
  <text x="775" y="520" fill="#e2e8f0" font-family="Vazirmatn" font-size="40" font-weight="700">${input.shieldedSlTrades}</text>
  <text x="775" y="564" fill="#cbd5e1" font-family="Vazirmatn" font-size="15">Risk Protected</text>

  <rect x="974" y="430" width="174" height="174" rx="22" fill="#ffffff" />
  ${qrUri ? `<image href="${qrUri}" x="988" y="440" width="146" height="146" />` : ''}
  <text x="1061" y="594" text-anchor="middle" fill="#0f172a" font-family="Vazirmatn" font-size="12" font-weight="700">DOLLARINO.APP</text>
</svg>`;

  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: 1200 },
    font: {
      fontBuffers: [getFontBytes()],
      defaultFontFamily: 'Vazirmatn',
    },
  });
  return resvg.render().asPng();
}

export interface BotDashboardCardInput {
  displayName: string;
  handle?: string | null;
  roleLabel: string;
  planLabel: string;
  executionMode: 'paper' | 'live_vault';
  mainBalanceUsd: number;
  copyVaultUsd: number;
  radarVaultUsd: number;
  openPositionsCount: number;
  activeBotsCount: number;
  compoundActive: boolean;
  killSwitchEngaged: boolean;
  webUrl?: string;
}

export async function renderBotDashboardCardPng(input: BotDashboardCardInput): Promise<Uint8Array> {
  await ensureResvgReady();
  const logoUri = `data:image/png;base64,${DOLLARINO_LOGO_PNG_B64}`;
  const qrUri = await buildQrDataUri(input.webUrl || 'https://dollarino.app');
  const totalUsd = input.mainBalanceUsd + input.copyVaultUsd + input.radarVaultUsd;
  const isLive = input.executionMode === 'live_vault';
  const modeColor = isLive ? '#10b981' : '#38bdf8';
  const modeBg = isLive ? 'rgba(16,185,129,0.18)' : 'rgba(56,189,248,0.18)';
  const modeText = isLive ? 'LIVE VAULT' : 'DEMO SANDBOX';
  const fmtUsd = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675">
  <defs>
    <linearGradient id="dashBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0b1220" />
      <stop offset="60%" stop-color="#111b33" />
      <stop offset="100%" stop-color="#0d1628" />
    </linearGradient>
    <linearGradient id="cobaltBanner" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#1652f0" />
      <stop offset="100%" stop-color="#229ed9" />
    </linearGradient>
  </defs>

  <rect width="1200" height="675" rx="34" fill="url(#dashBg)" />
  <rect x="18" y="18" width="1164" height="639" rx="28" fill="none" stroke="rgba(148,163,184,0.22)" stroke-width="2" />

  <rect x="40" y="38" width="1120" height="84" rx="22" fill="url(#cobaltBanner)" fill-opacity="0.22" stroke="rgba(56,189,248,0.35)" />
  <image href="${logoUri}" x="60" y="52" width="56" height="56" />
  <text x="132" y="76" fill="#f8fafc" font-family="Vazirmatn" font-size="26" font-weight="700">DOLLARINO WALLET</text>
  <text x="132" y="104" fill="#bae6fd" font-family="Vazirmatn" font-size="16">${escXml(input.displayName)}${input.handle ? `  (@${escXml(input.handle)})` : ''}  •  ${escXml(input.roleLabel)}</text>

  <rect x="742" y="58" width="180" height="42" rx="21" fill="${modeBg}" stroke="${modeColor}" />
  <text x="832" y="85" text-anchor="middle" fill="${modeColor}" font-family="Vazirmatn" font-size="15" font-weight="700">${modeText}</text>

  <rect x="938" y="58" width="198" height="42" rx="21" fill="rgba(245,158,11,0.18)" stroke="#f59e0b" />
  <text x="1037" y="85" text-anchor="middle" fill="#fcd34d" font-family="Vazirmatn" font-size="15" font-weight="700">${escXml(input.planLabel)}</text>

  <text x="56" y="180" fill="#94a3b8" font-family="Vazirmatn" font-size="19" font-weight="700">TOTAL ISOLATED PORTFOLIO</text>
  <text x="56" y="276" fill="#ffffff" font-family="Vazirmatn" font-size="88" font-weight="700">${escXml(fmtUsd(totalUsd))}</text>
  <text x="56" y="318" fill="${input.killSwitchEngaged ? '#fb7185' : '#34d399'}" font-family="Vazirmatn" font-size="19" font-weight="700">${input.killSwitchEngaged ? 'KILL SWITCH ENGAGED' : 'AUTONOMOUS ENGINE ARMED  •  ANTI-RUG SHIELD ACTIVE'}</text>

  <rect x="52" y="362" width="290" height="130" rx="22" fill="rgba(17,27,51,0.95)" stroke="rgba(56,189,248,0.28)" />
  <text x="76" y="402" fill="#94a3b8" font-family="Vazirmatn" font-size="15">MAIN WALLET</text>
  <text x="76" y="458" fill="#ffffff" font-family="Vazirmatn" font-size="34" font-weight="700">${escXml(fmtUsd(input.mainBalanceUsd))}</text>

  <rect x="362" y="362" width="290" height="130" rx="22" fill="rgba(17,27,51,0.95)" stroke="rgba(16,185,129,0.28)" />
  <text x="386" y="402" fill="#94a3b8" font-family="Vazirmatn" font-size="15">COPY-TRADE VAULT</text>
  <text x="386" y="458" fill="#34d399" font-family="Vazirmatn" font-size="34" font-weight="700">${escXml(fmtUsd(input.copyVaultUsd))}</text>

  <rect x="672" y="362" width="290" height="130" rx="22" fill="rgba(17,27,51,0.95)" stroke="rgba(245,158,11,0.28)" />
  <text x="696" y="402" fill="#94a3b8" font-family="Vazirmatn" font-size="15">DEX RADAR VAULT</text>
  <text x="696" y="458" fill="#fcd34d" font-family="Vazirmatn" font-size="34" font-weight="700">${escXml(fmtUsd(input.radarVaultUsd))}</text>

  <rect x="52" y="516" width="290" height="106" rx="20" fill="rgba(255,255,255,0.04)" stroke="rgba(148,163,184,0.18)" />
  <text x="76" y="554" fill="#94a3b8" font-family="Vazirmatn" font-size="14">OPEN POSITIONS</text>
  <text x="76" y="598" fill="#7dd3fc" font-family="Vazirmatn" font-size="30" font-weight="700">${input.openPositionsCount}</text>

  <rect x="362" y="516" width="290" height="106" rx="20" fill="rgba(255,255,255,0.04)" stroke="rgba(148,163,184,0.18)" />
  <text x="386" y="554" fill="#94a3b8" font-family="Vazirmatn" font-size="14">ACTIVE COPY BOTS</text>
  <text x="386" y="598" fill="#34d399" font-family="Vazirmatn" font-size="30" font-weight="700">${input.activeBotsCount}</text>

  <rect x="672" y="516" width="290" height="106" rx="20" fill="rgba(255,255,255,0.04)" stroke="rgba(148,163,184,0.18)" />
  <text x="696" y="554" fill="#94a3b8" font-family="Vazirmatn" font-size="14">COMPOUND 70/20/10</text>
  <text x="696" y="598" fill="${input.compoundActive ? '#34d399' : '#94a3b8'}" font-family="Vazirmatn" font-size="28" font-weight="700">${input.compoundActive ? 'ACTIVE' : 'PAUSED'}</text>

  <rect x="984" y="424" width="176" height="198" rx="22" fill="#ffffff" />
  ${qrUri ? `<image href="${qrUri}" x="998" y="434" width="148" height="148" />` : ''}
  <text x="1072" y="604" text-anchor="middle" fill="#0f172a" font-family="Vazirmatn" font-size="13" font-weight="700">OPEN WEB APP</text>
</svg>`;

  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: 1200 },
    font: {
      fontBuffers: [getFontBytes()],
      defaultFontFamily: 'Vazirmatn',
    },
  });
  return resvg.render().asPng();
}
