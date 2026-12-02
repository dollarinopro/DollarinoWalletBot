import { useEffect, useId, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Award,
  BarChart3,
  Bot,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Copy,
  Download,
  ExternalLink,
  EyeOff,
  Fingerprint,
  Flame,
  FlaskConical,
  Globe,
  Layers,
  Loader2,
  QrCode,
  Radar,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Trophy,
  UserCheck,
  Wallet,
} from 'lucide-react';
import type {
  CopyPosition,
  ProfitCardCategory,
  ProfitCardCertificate,
  ProfitCardTimeframe,
  SmartTrader,
  WalletSessionState,
} from '@dollarino/core';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import { api } from '../lib/api';
import { fmtSignedUsd, fmtTokenPrice, fmtUsd, shortAddr } from '../lib/format';
import { TomanEq } from './TomanContext';
import { CustomSelect } from './CustomSelect';
import { IosSwitch } from './IosSwitch';

type CardThemeId = 'cosmic' | 'emerald' | 'gold' | 'obsidian' | 'cyber';
type CardLayout = 'horizontal' | 'story';

interface CardTheme {
  id: CardThemeId;
  labelFa: string;
  labelEn: string;
  bg0: string;
  bg1: string;
  bg2: string;
  accent: string;
  accentSoft: string;
  glow: string;
  foil0: string;
  foil1: string;
}

const CARD_THEMES: CardTheme[] = [
  {
    id: 'cosmic',
    labelFa: 'آبی رویال دلارینو',
    labelEn: 'Dollarino Royal',
    bg0: '#02071a',
    bg1: '#07194c',
    bg2: '#0f359e',
    accent: '#38bdf8',
    accentSoft: 'rgba(56, 189, 248, 0.22)',
    glow: '#2563eb',
    foil0: '#60a5fa',
    foil1: '#22d3ee',
  },
  {
    id: 'emerald',
    labelFa: 'زمردی نهنگ (VIP)',
    labelEn: 'Whale Emerald VIP',
    bg0: '#01110e',
    bg1: '#042a22',
    bg2: '#075842',
    accent: '#34d399',
    accentSoft: 'rgba(52, 211, 153, 0.22)',
    glow: '#10b981',
    foil0: '#6ee7b7',
    foil1: '#fbbf24',
  },
  {
    id: 'gold',
    labelFa: 'طلایی سلطنتی ۲۴ عیار',
    labelEn: '24K Sovereign Gold',
    bg0: '#120b03',
    bg1: '#291706',
    bg2: '#5d3208',
    accent: '#fbbf24',
    accentSoft: 'rgba(251, 191, 36, 0.24)',
    glow: '#f59e0b',
    foil0: '#fde68a',
    foil1: '#f59e0b',
  },
  {
    id: 'obsidian',
    labelFa: 'کربن ابسیدین بنفش',
    labelEn: 'Obsidian Amethyst',
    bg0: '#05060f',
    bg1: '#12122e',
    bg2: '#291a59',
    accent: '#a78bfa',
    accentSoft: 'rgba(167, 139, 250, 0.22)',
    glow: '#7c3aed',
    foil0: '#c4b5fd',
    foil1: '#38bdf8',
  },
  {
    id: 'cyber',
    labelFa: 'سایبری نئون فیروزه‌ای',
    labelEn: 'Cyber Aurora',
    bg0: '#020b14',
    bg1: '#072235',
    bg2: '#0c4b63',
    accent: '#22d3ee',
    accentSoft: 'rgba(34, 211, 238, 0.22)',
    glow: '#06b6d4',
    foil0: '#67e8f9',
    foil1: '#34d399',
  },
];

const CATEGORY_OPTIONS: Array<{
  id: ProfitCardCategory;
  fa: string;
  en: string;
  Icon: typeof Layers;
}> = [
  { id: 'account', fa: 'کل حساب', en: 'Total Account', Icon: Wallet },
  { id: 'single_trade', fa: 'تک معامله', en: 'Single Trade', Icon: TrendingUp },
  { id: 'copy_trade', fa: 'کل کپی‌ترید', en: 'Copy-Trade', Icon: Bot },
  { id: 'specific_trader', fa: 'تریدر خاص', en: 'Specific Trader', Icon: UserCheck },
  { id: 'meme_coin', fa: 'میم‌کوین', en: 'Meme Coin', Icon: Flame },
  { id: 'radar_bot', fa: 'کل رادار', en: 'Radar Bot', Icon: Radar },
];

const TIMEFRAME_OPTIONS: Array<{
  id: ProfitCardTimeframe;
  fa: string;
  en: string;
  days?: number;
}> = [
  { id: '24h', fa: '۲۴ ساعته', en: '24H', days: 1 },
  { id: '7d', fa: '۷ روزه', en: '7D', days: 7 },
  { id: '30d', fa: '۳۰ روزه', en: '30D', days: 30 },
  { id: '90d', fa: '۳ ماهه', en: '3M', days: 90 },
  { id: '180d', fa: '۶ ماهه', en: '6M', days: 180 },
  { id: '365d', fa: 'یک‌ساله', en: '1Y', days: 365 },
  { id: 'custom', fa: 'بازه انتخابی', en: 'Custom' },
];

// Deterministic candlesticks for rich graphic backdrop
const BACKDROP_CANDLES = [
  { o: 0.14, c: 0.22, h: 0.27, l: 0.1 },
  { o: 0.22, c: 0.18, h: 0.26, l: 0.14 },
  { o: 0.18, c: 0.3, h: 0.34, l: 0.16 },
  { o: 0.3, c: 0.27, h: 0.35, l: 0.23 },
  { o: 0.27, c: 0.39, h: 0.44, l: 0.25 },
  { o: 0.39, c: 0.35, h: 0.43, l: 0.31 },
  { o: 0.35, c: 0.49, h: 0.55, l: 0.33 },
  { o: 0.49, c: 0.45, h: 0.53, l: 0.41 },
  { o: 0.45, c: 0.61, h: 0.67, l: 0.43 },
  { o: 0.61, c: 0.57, h: 0.65, l: 0.52 },
  { o: 0.57, c: 0.72, h: 0.78, l: 0.55 },
  { o: 0.72, c: 0.68, h: 0.76, l: 0.64 },
  { o: 0.68, c: 0.84, h: 0.9, l: 0.66 },
  { o: 0.84, c: 0.93, h: 0.98, l: 0.8 },
];

function buildRealQrMatrix(value: string): boolean[][] {
  try {
    const qr = QRCode.create(value || 'https://dollarino.app', { errorCorrectionLevel: 'M' });
    const size = qr.modules.size;
    const data = qr.modules.data;
    const mat: boolean[][] = [];
    for (let r = 0; r < size; r++) {
      const row: boolean[] = [];
      for (let c = 0; c < size; c++) {
        row.push(Boolean(data[r * size + c]));
      }
      mat.push(row);
    }
    return mat;
  } catch {
    return [[true]];
  }
}

function RealQrSvg({ value, className = 'w-16 h-16' }: { value: string; className?: string }) {
  const mat = useMemo(() => buildRealQrMatrix(value), [value]);
  const size = mat.length;
  const pad = 2;
  const vb = size + pad * 2;
  return (
    <svg
      viewBox={`0 0 ${vb} ${vb}`}
      shapeRendering="crispEdges"
      className={`${className} rounded-xl bg-white p-1 shadow-lg shrink-0`}
      aria-label="Scannable QR Code"
    >
      <rect width={vb} height={vb} fill="#ffffff" />
      {mat.map((row, r) =>
        row.map((on, c) =>
          on ? <rect key={`${r}-${c}`} x={c + pad} y={r + pad} width={1} height={1} fill="#0b1224" /> : null
        )
      )}
    </svg>
  );
}

/**
 * Large Authentic Official Notary-Style Account Mode Stamp (DEMO vs REAL)
 */
function OfficialAccountStamp({
  isReal,
  cardLang,
  compact = false,
}: {
  isReal: boolean;
  cardLang: 'fa' | 'en';
  compact?: boolean;
}) {
  const uid = useId().replace(/:/g, '');
  const primary = isReal ? '#34d399' : '#fbbf24';
  const secondary = isReal ? '#a7f3d0' : '#fde68a';
  const fillTint = isReal ? 'rgba(6, 78, 59, 0.42)' : 'rgba(120, 53, 15, 0.44)';
  const ribbonBg = isReal ? 'rgba(6, 95, 70, 0.92)' : 'rgba(146, 64, 14, 0.92)';
  const glowColor = isReal ? 'rgba(52, 211, 153, 0.48)' : 'rgba(251, 191, 36, 0.48)';

  return (
    <div
      className={`select-none pointer-events-none shrink-0 ${
        compact ? 'w-[138px] h-[138px]' : 'w-[158px] h-[158px] sm:w-[178px] sm:h-[178px]'
      }`}
      style={{
        transform: 'rotate(-13deg)',
        filter: `drop-shadow(0 0 18px ${glowColor})`,
      }}
      aria-label={isReal ? 'Real Verified Account Stamp' : 'Demo Account Stamp'}
    >
      <svg viewBox="0 0 220 220" className="w-full h-full overflow-visible">
        <defs>
          <path id={`arcTop-${uid}`} d="M 28,112 A 82,82 0 0,1 192,112" fill="none" />
          <path id={`arcBot-${uid}`} d="M 22,102 A 88,88 0 0,0 198,102" fill="none" />
          <linearGradient id={`ringGrad-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={secondary} />
            <stop offset="50%" stopColor={primary} />
            <stop offset="100%" stopColor={secondary} />
          </linearGradient>
        </defs>

        <circle cx="110" cy="110" r="98" fill={fillTint} />
        <circle cx="110" cy="110" r="98" fill="none" stroke={`url(#ringGrad-${uid})`} strokeWidth="4.2" />
        <circle
          cx="110"
          cy="110"
          r="90"
          fill="none"
          stroke={primary}
          strokeWidth="1.6"
          strokeDasharray="4.5 3.5"
          opacity="0.88"
        />
        <circle cx="110" cy="110" r="66" fill="none" stroke={primary} strokeWidth="1.8" opacity="0.72" />

        {Array.from({ length: 16 }).map((_, i) => {
          const ang = (i * Math.PI * 2) / 16;
          const x1 = 110 + Math.cos(ang) * 58;
          const y1 = 110 + Math.sin(ang) * 58;
          const x2 = 110 + Math.cos(ang) * 65;
          const y2 = 110 + Math.sin(ang) * 65;
          return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={primary} strokeWidth="1.2" opacity="0.55" />;
        })}

        <text
          fill={secondary}
          fontSize="10.2"
          fontWeight="900"
          letterSpacing="2.3"
          fontFamily="ui-monospace, system-ui, sans-serif"
        >
          <textPath href={`#arcTop-${uid}`} startOffset="50%" textAnchor="middle">
            {isReal ? 'DOLLARINO • AUTHENTIC LIVE' : 'DOLLARINO • DEMO SANDBOX'}
          </textPath>
        </text>

        <text
          fill={secondary}
          fontSize="9.4"
          fontWeight="800"
          letterSpacing="1.8"
          fontFamily="ui-monospace, system-ui, sans-serif"
        >
          <textPath href={`#arcBot-${uid}`} startOffset="50%" textAnchor="middle">
            {isReal ? '• VERIFIED ON-CHAIN SEAL •' : '• PRACTICE VAULT • NO REAL FUNDS •'}
          </textPath>
        </text>

        <text
          x="110"
          y="63"
          textAnchor="middle"
          fill={secondary}
          fontSize="15"
          fontWeight="900"
          letterSpacing="5"
        >
          {isReal ? '★ ★ ★' : '◆ ★ ◆'}
        </text>

        <text
          x="110"
          y="163"
          textAnchor="middle"
          fill={secondary}
          fontSize="10.2"
          fontWeight="900"
          letterSpacing="2.5"
          fontFamily="ui-monospace, sans-serif"
        >
          {isReal ? 'LIVE VAULT' : 'SIMULATION'}
        </text>

        <g>
          <rect
            x="4"
            y="74"
            width="212"
            height="72"
            rx="13"
            fill={ribbonBg}
            stroke={primary}
            strokeWidth="3.2"
          />
          <rect
            x="10"
            y="80"
            width="200"
            height="60"
            rx="9"
            fill="none"
            stroke={secondary}
            strokeWidth="1.1"
            strokeDasharray="3 2.5"
            opacity="0.7"
          />
          <text
            x="110"
            y="107"
            textAnchor="middle"
            fill="#ffffff"
            fontSize={cardLang === 'fa' ? '25' : '21'}
            fontWeight="900"
            fontFamily="Vazirmatn, system-ui, -apple-system, sans-serif"
          >
            {cardLang === 'fa'
              ? isReal
                ? 'حساب واقعی'
                : 'حساب دمو'
              : isReal
                ? 'REAL VAULT'
                : 'DEMO VAULT'}
          </text>
          <text
            x="110"
            y="128"
            textAnchor="middle"
            fill={secondary}
            fontSize="12"
            fontWeight="900"
            letterSpacing="2.2"
            fontFamily="ui-monospace, monospace"
          >
            {isReal ? 'REAL ACCOUNT' : 'DEMO ACCOUNT'}
          </text>
        </g>
      </svg>
    </div>
  );
}

function drawCanvasArcText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number,
  counterClockwise = false
) {
  const chars = text.split('');
  const totalAngle = endAngle - startAngle;
  const step = totalAngle / Math.max(1, chars.length - 1);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  chars.forEach((ch, idx) => {
    const angle = startAngle + idx * step;
    ctx.save();
    ctx.rotate(counterClockwise ? angle - Math.PI / 2 : angle + Math.PI / 2);
    ctx.fillText(ch, 0, counterClockwise ? radius : -radius);
    ctx.restore();
  });
  ctx.restore();
}

function drawCanvasOfficialStamp(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  isLive: boolean,
  cardLang: 'fa' | 'en'
) {
  const primary = isLive ? '#34d399' : '#fbbf24';
  const secondary = isLive ? '#a7f3d0' : '#fde68a';
  const fillTint = isLive ? 'rgba(6, 78, 59, 0.44)' : 'rgba(120, 53, 15, 0.46)';
  const ribbonBg = isLive ? 'rgba(6, 95, 70, 0.94)' : 'rgba(146, 64, 14, 0.94)';

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((-13 * Math.PI) / 180);

  ctx.shadowColor = isLive ? 'rgba(52,211,153,0.45)' : 'rgba(251,191,36,0.45)';
  ctx.shadowBlur = 24;
  ctx.fillStyle = fillTint;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;

  ctx.strokeStyle = primary;
  ctx.lineWidth = radius * 0.042;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();

  ctx.save();
  ctx.setLineDash([radius * 0.048, radius * 0.036]);
  ctx.lineWidth = radius * 0.017;
  ctx.strokeStyle = primary;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.91, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.lineWidth = radius * 0.018;
  ctx.strokeStyle = `${primary}bb`;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.67, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = secondary;
  ctx.font = `900 ${Math.round(radius * 0.105)}px ui-monospace, monospace`;
  drawCanvasArcText(
    ctx,
    isLive ? 'DOLLARINO • AUTHENTIC LIVE' : 'DOLLARINO • DEMO SANDBOX',
    0,
    0,
    radius * 0.79,
    -Math.PI * 0.84,
    -Math.PI * 0.16,
    false
  );

  ctx.font = `800 ${Math.round(radius * 0.098)}px ui-monospace, monospace`;
  drawCanvasArcText(
    ctx,
    isLive ? '• VERIFIED ON-CHAIN SEAL •' : '• PRACTICE VAULT • NO REAL FUNDS •',
    0,
    0,
    radius * 0.79,
    Math.PI * 0.84,
    Math.PI * 0.16,
    true
  );

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = secondary;
  ctx.font = `900 ${Math.round(radius * 0.16)}px system-ui, sans-serif`;
  ctx.fillText(isLive ? '★ ★ ★' : '◆ ★ ◆', 0, -radius * 0.48);

  ctx.font = `900 ${Math.round(radius * 0.105)}px ui-monospace, monospace`;
  ctx.fillText(isLive ? 'LIVE VAULT' : 'SIMULATION', 0, radius * 0.51);

  const rw = radius * 2.18;
  const rh = radius * 0.74;
  ctx.fillStyle = ribbonBg;
  ctx.strokeStyle = primary;
  ctx.lineWidth = radius * 0.036;
  ctx.beginPath();
  ctx.roundRect(-rw / 2, -rh / 2, rw, rh, radius * 0.13);
  ctx.fill();
  ctx.stroke();

  ctx.save();
  ctx.strokeStyle = secondary;
  ctx.lineWidth = radius * 0.012;
  ctx.setLineDash([radius * 0.035, radius * 0.025]);
  ctx.beginPath();
  ctx.roundRect(-rw / 2 + radius * 0.06, -rh / 2 + radius * 0.06, rw - radius * 0.12, rh - radius * 0.12, radius * 0.09);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#ffffff';
  ctx.font = `900 ${Math.round(radius * 0.24)}px Vazirmatn, system-ui, -apple-system, sans-serif`;
  ctx.fillText(
    cardLang === 'fa' ? (isLive ? 'حساب واقعی' : 'حساب دمو') : isLive ? 'REAL VAULT' : 'DEMO VAULT',
    0,
    -radius * 0.08
  );

  ctx.fillStyle = secondary;
  ctx.font = `900 ${Math.round(radius * 0.13)}px ui-monospace, monospace`;
  ctx.fillText(isLive ? 'REAL ACCOUNT' : 'DEMO ACCOUNT', 0, radius * 0.18);

  ctx.restore();
}

export function ProfitCardStudio({
  lang,
  session,
  positions,
  traders = [],
  initialCategory,
  initialPositionId,
  initialTraderId,
  onNotify,
  onOpenVerifyModal,
  onOpenPublicVerify,
}: {
  lang: Lang;
  session: WalletSessionState;
  positions: CopyPosition[];
  traders?: SmartTrader[];
  initialCategory?: ProfitCardCategory;
  initialPositionId?: string;
  initialTraderId?: string;
  onNotify?: (msg: string, level?: 'success' | 'warn' | 'danger' | 'info') => void;
  onOpenVerifyModal?: (code?: string) => void;
  onOpenPublicVerify?: (code?: string) => void;
}) {
  const isFa = lang === 'fa';
  const [category, setCategory] = useState<ProfitCardCategory>(initialCategory || 'account');
  const [timeframe, setTimeframe] = useState<ProfitCardTimeframe>('30d');
  const todayStr = new Date().toISOString().slice(0, 10);
  const thirtyAgoStr = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const [customFrom, setCustomFrom] = useState<string>(thirtyAgoStr);
  const [customTo, setCustomTo] = useState<string>(todayStr);
  const [cardLang, setCardLang] = useState<'fa' | 'en'>(lang);
  const [themeId, setThemeId] = useState<CardThemeId>('cosmic');
  const [layout, setLayout] = useState<CardLayout>('horizontal');
  const [selectedPosId, setSelectedPosId] = useState<string>(() => initialPositionId || positions[0]?.id || '');
  const [selectedTraderId, setSelectedTraderId] = useState<string>(
    () => initialTraderId || traders[0]?.id || positions.find((p) => p.traderId)?.traderId || ''
  );
  const [selectedMemeSymbol, setSelectedMemeSymbol] = useState<string>('');
  const [exporting, setExporting] = useState(false);
  const [copyingImg, setCopyingImg] = useState(false);
  const [hideAmounts, setHideAmounts] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [issuedCert, setIssuedCert] = useState<ProfitCardCertificate | null>(null);
  const [recentCerts, setRecentCerts] = useState<ProfitCardCertificate[]>([]);
  const [copiedField, setCopiedField] = useState<'code' | 'link' | 'img' | null>(null);

  const isRealAccount = session.executionMode === 'live_vault';
  const theme = CARD_THEMES.find((x) => x.id === themeId) || CARD_THEMES[0]!;

  useEffect(() => {
    void api
      .listProfitCards()
      .then((res) => setRecentCerts(res.certificates || []))
      .catch(() => {});
  }, [session.walletAddress]);

  // Unique trader choices (from traders prop + copied positions)
  const traderChoices = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    traders.forEach((tr) => map.set(tr.id, { id: tr.id, name: tr.name }));
    positions.forEach((p) => {
      if (p.traderId && p.traderName && !map.has(p.traderId)) {
        map.set(p.traderId, { id: p.traderId, name: p.traderName });
      }
    });
    return Array.from(map.values());
  }, [traders, positions]);

  // Unique token choices for Meme Coin mode
  const memeChoices = useMemo(() => {
    const set = new Set<string>();
    positions.forEach((p) => {
      if (p.tokenSymbol) set.add(p.tokenSymbol.toUpperCase());
    });
    if (set.size === 0) ['PEPE', 'WIF', 'BONK', 'BRETT', 'POPCAT'].forEach((s) => set.add(s));
    return Array.from(set);
  }, [positions]);

  useEffect(() => {
    if (!selectedPosId && positions[0]?.id) setSelectedPosId(positions[0].id);
  }, [positions, selectedPosId]);

  useEffect(() => {
    if (!selectedTraderId && traderChoices[0]?.id) setSelectedTraderId(traderChoices[0].id);
  }, [traderChoices, selectedTraderId]);

  useEffect(() => {
    if (!selectedMemeSymbol && memeChoices[0]) setSelectedMemeSymbol(memeChoices[0]);
  }, [memeChoices, selectedMemeSymbol]);

  const activeTraderObj = useMemo(
    () => traderChoices.find((tItem) => tItem.id === selectedTraderId) || traderChoices[0],
    [traderChoices, selectedTraderId]
  );

  const metrics = useMemo(() => {
    const vaultEquity =
      category === 'copy_trade' || category === 'specific_trader'
        ? Number((session.vaults?.copy?.totalEquityUsd ?? 0).toFixed(2))
        : category === 'radar_bot'
          ? Number(((session.vaults?.radar?.totalEquityUsd ?? 0) + (session.vaults?.compound?.totalEquityUsd ?? 0)).toFixed(2))
          : Number((session.vaultBalanceUsd + session.inPositionsUsd).toFixed(2));

    let scopedPositions = positions;
    if (category === 'copy_trade') {
      scopedPositions = positions.filter((p) => p.source !== 'quick_scalp' && p.source !== 'compound_hunter');
    } else if (category === 'radar_bot') {
      scopedPositions = positions.filter((p) => p.source === 'quick_scalp' || p.source === 'compound_hunter');
    } else if (category === 'specific_trader') {
      scopedPositions = positions.filter((p) => {
        if (activeTraderObj?.id && p.traderId === activeTraderObj.id) return true;
        if (activeTraderObj?.name && (p.traderName || '').toLowerCase() === activeTraderObj.name.toLowerCase()) return true;
        return false;
      });
    } else if (category === 'meme_coin') {
      const sym = (selectedMemeSymbol || '').toUpperCase();
      scopedPositions = sym ? positions.filter((p) => p.tokenSymbol.toUpperCase() === sym) : positions;
    }

    const tfMeta = TIMEFRAME_OPTIONS.find((x) => x.id === timeframe) || TIMEFRAME_OPTIONS[2]!;
    const tfTextFa =
      timeframe === 'custom' ? `${customFrom || '…'} تا ${customTo || '…'}` : tfMeta.fa;
    const tfTextEn =
      timeframe === 'custom' ? `${customFrom || '…'} → ${customTo || '…'}` : tfMeta.en;

    const nowMs = Date.now();
    const filterWindow = (list: CopyPosition[]) => {
      if (timeframe === 'custom') {
        const fromMs = customFrom ? new Date(`${customFrom}T00:00:00Z`).getTime() : 0;
        const toMs = customTo ? new Date(`${customTo}T23:59:59Z`).getTime() : nowMs;
        return list.filter((p) => {
          const ts = new Date(p.openedAt).getTime();
          return (!Number.isFinite(fromMs) || ts >= fromMs) && (!Number.isFinite(toMs) || ts <= toMs);
        });
      }
      const cutoff = nowMs - (tfMeta.days || 30) * 86_400_000;
      return list.filter((p) => new Date(p.openedAt).getTime() >= cutoff);
    };

    const netOf = (p: CopyPosition) => p.realizedPnlUsd + (p.status === 'open' ? p.unrealizedPnlUsd : 0);

    if (category === 'single_trade') {
      const p =
        positions.find((x) => x.id === selectedPosId) || scopedPositions[0] || positions[0];
      if (p) {
        const net = Number(netOf(p).toFixed(2));
        const roi = p.initialAmountUsd > 0 ? Number(((net / p.initialAmountUsd) * 100).toFixed(2)) : 0;
        return {
          titleFa: `تک معامله ${p.tokenSymbol} (${p.chain.toUpperCase()})`,
          titleEn: `SINGLE TRADE · ${p.tokenSymbol} (${p.chain.toUpperCase()})`,
          subtitleFa:
            p.source === 'compound_hunter'
              ? 'خزانه سود مرکب ۷۰/۲۰/۱۰'
              : p.source === 'quick_scalp'
                ? 'خزانه رادار دکس'
                : p.traderName
                  ? `کپی از تریدر ${p.traderName}`
                  : 'معامله مستقیم خزانه',
          subtitleEn:
            p.source === 'compound_hunter'
              ? 'Compound 70/20/10 Vault'
              : p.source === 'quick_scalp'
                ? 'Live DEX Radar Vault'
                : p.traderName
                  ? `Copied from ${p.traderName}`
                  : 'Direct Vault Trade',
          tfBadgeFa: tfTextFa,
          tfBadgeEn: tfTextEn,
          netPnlUsd: net,
          roiPct: roi,
          tradesCount: 1,
          winRate: net >= 0 ? 100 : 0,
          profitFactor: net >= 0 ? 9.9 : 0,
          bestSymbol: p.tokenSymbol,
          entryPrice: p.entryPriceUsd,
          currentPrice: p.currentPriceUsd,
          vaultEquity,
        };
      }
    }

    const list = filterWindow(scopedPositions);
    const netPnlUsd = Number(list.reduce((s, p) => s + netOf(p), 0).toFixed(2));
    const totalInvested = list.reduce((s, p) => s + Math.max(0, p.initialAmountUsd), 0);
    const baseCapital =
      category === 'meme_coin' || category === 'specific_trader'
        ? Math.max(10, totalInvested)
        : Math.max(10, vaultEquity - netPnlUsd, totalInvested);
    const roiPct = list.length > 0 ? Number(((netPnlUsd / baseCapital) * 100).toFixed(2)) : 0;
    const wins = list.filter((p) => netOf(p) > 0);
    const losses = list.filter((p) => netOf(p) < 0);
    const winRate = list.length > 0 ? Number(((wins.length / list.length) * 100).toFixed(2)) : 0;
    const grossW = wins.reduce((s, p) => s + Math.max(0, netOf(p)), 0);
    const grossL = Math.abs(losses.reduce((s, p) => s + Math.min(0, netOf(p)), 0));
    const profitFactor = grossL > 0 ? Number((grossW / grossL).toFixed(2)) : grossW > 0 ? 9.9 : 0;
    const best = list.slice().sort((a, b) => netOf(b) - netOf(a))[0];

    const titles: Record<ProfitCardCategory, { fa: string; en: string }> = {
      account: { fa: 'سود و زیان کل حساب دلارینو', en: 'TOTAL ACCOUNT PERFORMANCE' },
      single_trade: { fa: 'تک معامله', en: 'SINGLE TRADE' },
      copy_trade: { fa: 'عملکرد کل ربات کپی‌ترید', en: 'COPY-TRADE VAULT REPORT' },
      specific_trader: {
        fa: activeTraderObj?.name ? `عملکرد کپی تریدر: ${activeTraderObj.name}` : 'عملکرد تریدر کپی‌شده',
        en: activeTraderObj?.name ? `COPIED TRADER · ${activeTraderObj.name}` : 'COPIED TRADER REPORT',
      },
      meme_coin: {
        fa: selectedMemeSymbol ? `گزارش میم‌کوین ${selectedMemeSymbol}` : 'گزارش میم‌کوین‌ها',
        en: selectedMemeSymbol ? `MEME COIN · ${selectedMemeSymbol}` : 'MEME COIN REPORT',
      },
      radar_bot: { fa: 'عملکرد کل ربات رادار دکس', en: 'DEX RADAR BOT REPORT' },
    };

    return {
      titleFa: titles[category].fa,
      titleEn: titles[category].en,
      subtitleFa: isRealAccount
        ? `دوره ${tfTextFa} · حساب واقعی تأییدشده`
        : `دوره ${tfTextFa} · حساب آزمایشی دمو`,
      subtitleEn: isRealAccount
        ? `${tfTextEn} Window · Verified Live Account`
        : `${tfTextEn} Window · Demo Paper Account`,
      tfBadgeFa: tfTextFa,
      tfBadgeEn: tfTextEn,
      netPnlUsd,
      roiPct,
      tradesCount: list.length,
      winRate,
      profitFactor,
      bestSymbol: best?.tokenSymbol || selectedMemeSymbol || activeTraderObj?.name || '—',
      entryPrice: null as number | null,
      currentPrice: null as number | null,
      vaultEquity,
    };
  }, [
    category,
    timeframe,
    customFrom,
    customTo,
    selectedPosId,
    activeTraderObj,
    selectedMemeSymbol,
    positions,
    session,
    isRealAccount,
  ]);

  const ensureCertificate = async (): Promise<ProfitCardCertificate> => {
    if (
      issuedCert &&
      issuedCert.category === category &&
      issuedCert.timeframe === timeframe &&
      issuedCert.cardLang === cardLang &&
      Boolean(issuedCert.hideAmounts) === hideAmounts &&
      issuedCert.executionMode === session.executionMode
    ) {
      return issuedCert;
    }
    setIssuing(true);
    try {
      const res = await api.issueProfitCard({
        category,
        timeframe,
        customFrom: timeframe === 'custom' ? customFrom : undefined,
        customTo: timeframe === 'custom' ? customTo : undefined,
        positionId: category === 'single_trade' ? selectedPosId || positions[0]?.id : undefined,
        traderId: category === 'specific_trader' ? activeTraderObj?.id : undefined,
        traderName: category === 'specific_trader' ? activeTraderObj?.name : undefined,
        tokenSymbol: category === 'meme_coin' ? selectedMemeSymbol : undefined,
        cardLang,
        hideAmounts,
      });
      setIssuedCert(res.certificate);
      setRecentCerts((prev) => [res.certificate, ...prev.filter((c) => c.code !== res.certificate.code)].slice(0, 10));
      onNotify?.(
        t(
          lang,
          `گواهی رسمی اصالت کارت با کد ${res.certificate.code} و QR اختصاصی در سرور ثبت شد.`,
          `Official verification code ${res.certificate.code} & dedicated QR registered on server.`
        ),
        'success'
      );
      return res.certificate;
    } finally {
      setIssuing(false);
    }
  };

  const activeCode =
    issuedCert && issuedCert.executionMode === session.executionMode
      ? issuedCert.code
      : `${isRealAccount ? 'DLV-LIVE' : 'DLV-DEMO'}-PREVIEW`;
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://dollarino.app';
  const verifyUrl = `${origin}/?verify=${encodeURIComponent(activeCode)}`;

  const copyText = (kind: 'code' | 'link', val: string) => {
    navigator.clipboard?.writeText(val);
    setCopiedField(kind);
    window.setTimeout(() => setCopiedField(null), 1500);
    onNotify?.(
      kind === 'link'
        ? t(lang, 'لینک رسمی استعلام اصالت کارت کپی شد ✓', 'Official verification link copied ✓')
        : t(lang, 'کد رسمی اصالت کپی شد ✓', 'Official verification code copied ✓'),
      'info'
    );
  };

  const renderCardCanvas = async (): Promise<{
    canvas: HTMLCanvasElement;
    cert: ProfitCardCertificate;
    isLiveCert: boolean;
  }> => {
    const cert = await ensureCertificate();
    const certVerifyUrl = `${origin}/?verify=${encodeURIComponent(cert.code)}`;
    await document.fonts?.ready;
    const isHoriz = layout === 'horizontal';
    const W = isHoriz ? 1600 : 1080;
    const H = isHoriz ? 900 : 1920;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d')!;
    const isLiveCert = cert.executionMode === 'live_vault';
    const positive = cert.roiPct >= 0;
    const cFa = cardLang === 'fa';
    const hideUsd = Boolean(cert.hideAmounts ?? hideAmounts);

    // 1) Deep multi-stop luxury gradient backdrop
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, theme.bg0);
    bg.addColorStop(0.5, theme.bg1);
    bg.addColorStop(1, theme.bg2);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // 2) Volumetric aurora radial spotlights
    const orb1 = ctx.createRadialGradient(W * 0.78, H * 0.16, 20, W * 0.78, H * 0.16, W * 0.48);
    orb1.addColorStop(0, `${theme.glow}55`);
    orb1.addColorStop(1, 'transparent');
    ctx.fillStyle = orb1;
    ctx.fillRect(0, 0, W, H);

    const orb2 = ctx.createRadialGradient(W * 0.18, H * 0.86, 20, W * 0.18, H * 0.86, W * 0.44);
    orb2.addColorStop(0, positive ? 'rgba(16,185,129,0.24)' : 'rgba(244,63,94,0.22)');
    orb2.addColorStop(1, 'transparent');
    ctx.fillStyle = orb2;
    ctx.fillRect(0, 0, W, H);

    // 3) Diagonal brushed-glass holographic foil sheen
    ctx.save();
    const sheen = ctx.createLinearGradient(0, 0, W, H);
    sheen.addColorStop(0.32, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.49, 'rgba(255,255,255,0.065)');
    sheen.addColorStop(0.51, 'rgba(255,255,255,0.09)');
    sheen.addColorStop(0.68, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    // 4) Fine grid + guilloché concentric rings
    ctx.strokeStyle = 'rgba(255,255,255,0.045)';
    ctx.lineWidth = 1;
    for (let gx = 48; gx < W; gx += 64) {
      ctx.beginPath();
      ctx.moveTo(gx, 32);
      ctx.lineTo(gx, H - 32);
      ctx.stroke();
    }
    for (let gy = 48; gy < H; gy += 64) {
      ctx.beginPath();
      ctx.moveTo(32, gy);
      ctx.lineTo(W - 32, gy);
      ctx.stroke();
    }
    ctx.save();
    ctx.strokeStyle = `${theme.accent}22`;
    ctx.lineWidth = 1.4;
    [210, 310, 420].forEach((rr, idx) => {
      ctx.beginPath();
      ctx.setLineDash(idx === 1 ? [10, 8] : []);
      ctx.arc(W * 0.52, H * 0.5, isHoriz ? rr : rr * 1.15, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.restore();

    // 5) Watermark Logo
    let loadedLogo: HTMLImageElement | null = null;
    try {
      loadedLogo = await new Promise<HTMLImageElement>((resolve, reject) => {
        const im = new Image();
        im.crossOrigin = 'anonymous';
        im.onload = () => resolve(im);
        im.onerror = reject;
        im.src = '/logo.png';
      });
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = 0.16;
      const wmSize = isHoriz ? 720 : 860;
      ctx.translate(W * 0.52, H * 0.5);
      ctx.rotate((-7 * Math.PI) / 180);
      ctx.drawImage(loadedLogo, -wmSize / 2, -wmSize / 2, wmSize, wmSize);
      ctx.restore();
    } catch {
      // ignore
    }

    // 6) Candlesticks + Smooth Equity Curve Backdrop
    ctx.save();
    const chartX0 = 72;
    const chartW = W - 144;
    const chartBaseY = isHoriz ? 575 : 1090;
    const chartAmp = isHoriz ? 260 : 390;

    BACKDROP_CANDLES.forEach((cd, i) => {
      const cx = chartX0 + ((i + 0.5) / BACKDROP_CANDLES.length) * chartW;
      const val = (v: number) => (positive ? v : 1 - v * 0.72);
      const yHigh = chartBaseY - val(cd.h) * chartAmp;
      const yLow = chartBaseY - val(cd.l) * chartAmp;
      const yOpen = chartBaseY - val(cd.o) * chartAmp;
      const yClose = chartBaseY - val(cd.c) * chartAmp;
      const isBull = yClose < yOpen;
      ctx.strokeStyle = isBull ? 'rgba(52,211,153,0.20)' : 'rgba(251,113,133,0.16)';
      ctx.fillStyle = isBull ? 'rgba(52,211,153,0.14)' : 'rgba(251,113,133,0.12)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx, yHigh);
      ctx.lineTo(cx, yLow);
      ctx.stroke();
      const cw = isHoriz ? 28 : 22;
      ctx.beginPath();
      ctx.roundRect(cx - cw / 2, Math.min(yOpen, yClose), cw, Math.max(8, Math.abs(yClose - yOpen)), 5);
      ctx.fill();
    });
    ctx.restore();

    // 7) Outer Brushed Metallic Border
    const borderGrad = ctx.createLinearGradient(0, 0, W, H);
    borderGrad.addColorStop(0, `${theme.foil0}cc`);
    borderGrad.addColorStop(0.5, 'rgba(255,255,255,0.22)');
    borderGrad.addColorStop(1, `${theme.foil1}cc`);
    ctx.strokeStyle = borderGrad;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(24, 24, W - 48, H - 48, 44);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(38, 38, W - 76, H - 76, 34);
    ctx.stroke();

    // 8) Top Header
    if (loadedLogo) {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 42, 120, 0.85)';
      ctx.strokeStyle = `${theme.foil0}cc`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(72, 62, 86, 86, 24);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.roundRect(76, 66, 78, 78, 20);
      ctx.clip();
      ctx.globalCompositeOperation = 'screen';
      ctx.drawImage(loadedLogo, 74, 64, 82, 82);
      ctx.restore();
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 36px system-ui, -apple-system, sans-serif';
    ctx.fillText('DOLLARINO', 178, 100);
    ctx.fillStyle = theme.accent;
    ctx.font = '800 20px Vazirmatn, system-ui, sans-serif';
    const headerTitle = cFa ? cert.titleFa || metrics.titleFa : cert.titleEn || metrics.titleEn;
    ctx.fillText(headerTitle, 178, 134);

    // Wallet Pill Top-Right
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.strokeStyle = 'rgba(255,255,255,0.20)';
    ctx.lineWidth = 1.5;
    const wPillW = 350;
    ctx.beginPath();
    ctx.roundRect(W - wPillW - 72, 68, wPillW, 54, 16);
    ctx.fill();
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '800 19px ui-monospace, monospace';
    ctx.fillText(`WALLET · ${cert.walletShort}`, W - wPillW / 2 - 72, 102);

    // 9) HERO ROI PERCENTAGE
    ctx.textAlign = 'left';
    ctx.fillStyle = positive ? '#6ee7b7' : '#fda4af';
    ctx.font = `800 ${isHoriz ? 22 : 26}px Vazirmatn, system-ui, sans-serif`;
    ctx.fillText(
      cFa
        ? positive
          ? 'درصد سود تأییدشده (ROI)'
          : 'درصد زیان ثبت‌شده (ROI)'
        : positive
          ? 'VERIFIED PROFIT RETURN (ROI)'
          : 'VERIFIED LOSS REPORT (ROI)',
      76,
      isHoriz ? 216 : 326
    );

    const roiGrad = ctx.createLinearGradient(76, isHoriz ? 225 : 335, 76, isHoriz ? 385 : 515);
    if (positive) {
      roiGrad.addColorStop(0, '#d1fae5');
      roiGrad.addColorStop(0.55, '#34d399');
      roiGrad.addColorStop(1, '#22d3ee');
    } else {
      roiGrad.addColorStop(0, '#ffe4e6');
      roiGrad.addColorStop(0.55, '#fb7185');
      roiGrad.addColorStop(1, '#f59e0b');
    }
    ctx.save();
    ctx.shadowColor = positive ? 'rgba(52,211,153,0.45)' : 'rgba(251,113,133,0.45)';
    ctx.shadowBlur = 32;
    ctx.fillStyle = roiGrad;
    ctx.textBaseline = 'alphabetic';
    ctx.font = `900 ${isHoriz ? 148 : 156}px system-ui, -apple-system, sans-serif`;
    const roiStr = `${cert.roiPct >= 0 ? '+' : ''}${cert.roiPct.toFixed(2)}%`;
    ctx.fillText(roiStr, 72, isHoriz ? 368 : 495);
    ctx.restore();

    // ONLY draw Net PnL USD pill when NOT hiding dollar amounts (NO "•••••" placeholder!)
    if (!hideUsd) {
      const pnlLabel = `${cFa ? 'سود خالص:' : 'NET PNL:'} ${fmtSignedUsd(cert.pnlUsd)}`;
      ctx.font = `900 ${isHoriz ? 36 : 46}px Vazirmatn, system-ui, sans-serif`;
      const pnlW = ctx.measureText(pnlLabel).width + 52;
      const pnlY = isHoriz ? 396 : 548;
      ctx.fillStyle = positive ? 'rgba(16,185,129,0.18)' : 'rgba(244,63,94,0.18)';
      ctx.strokeStyle = positive ? 'rgba(52,211,153,0.55)' : 'rgba(251,113,133,0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(76, pnlY, pnlW, isHoriz ? 68 : 82, 20);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(pnlLabel, 102, pnlY + (isHoriz ? 47 : 58));
    }

    // Subtitle / Scope / Timeframe line
    ctx.fillStyle = '#cbd5e1';
    ctx.font = `700 ${isHoriz ? 22 : 26}px Vazirmatn, system-ui, sans-serif`;
    const pngSubLine = cFa
      ? cert.subtitleFa || metrics.subtitleFa
      : cert.subtitleEn || metrics.subtitleEn;
    ctx.fillText(pngSubLine, 78, isHoriz ? (hideUsd ? 440 : 504) : hideUsd ? 610 : 676);

    // 10) OFFICIAL STAMP
    drawCanvasOfficialStamp(
      ctx,
      isHoriz ? W - 260 : W / 2,
      isHoriz ? 330 : 865,
      isHoriz ? 148 : 150,
      isLiveCert,
      cardLang
    );

    // 11) 4 KPI TILES (when hideUsd is true, replace Vault Equity with Best Pair / Trader so ZERO dots appear!)
    const stats = [
      {
        k: cFa ? 'نرخ برد' : 'WIN RATE',
        v: `${Number(cert.winRatePct.toFixed(1))}%`,
        bar: cert.winRatePct / 100,
      },
      {
        k: cFa ? 'تعداد معاملات' : 'TOTAL TRADES',
        v: String(cert.totalTrades),
        bar: null,
      },
      {
        k: cFa ? 'فاکتور سود' : 'PROFIT FACTOR',
        v: `${cert.profitFactor ?? metrics.profitFactor}x`,
        bar: null,
      },
      hideUsd
        ? {
            k: cFa ? 'نماد / تریدر برتر' : 'TOP PAIR / TRADER',
            v: String(cert.traderName || cert.tokenSymbol || cert.bestSymbol || metrics.bestSymbol).slice(0, 12),
            bar: null,
          }
        : {
            k: cFa ? 'ارزش خزانه' : 'VAULT EQUITY',
            v: fmtUsd(cert.vaultEquityUsd, 2),
            bar: null,
          },
    ];

    const boxY = isHoriz ? 548 : 1068;
    const boxGap = 20;
    const cols = isHoriz ? 4 : 2;
    const qrCardW = isHoriz ? 186 : W - 152;
    const boxW = (W - 152 - (isHoriz ? qrCardW + boxGap : 0) - boxGap * (cols - 1)) / cols;
    const boxH = isHoriz ? 168 : 170;

    stats.forEach((st, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const bx = 76 + col * (boxW + boxGap);
      const by = boxY + row * (boxH + boxGap);

      ctx.fillStyle = 'rgba(7, 13, 30, 0.62)';
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, boxH, 24);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = theme.accent;
      ctx.fillRect(bx + 22, by, boxW - 44, 3);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#94a3b8';
      ctx.font = `800 ${isHoriz ? 16 : 22}px Vazirmatn, ui-monospace, sans-serif`;
      ctx.fillText(st.k, bx + 24, by + (isHoriz ? 46 : 54));

      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${isHoriz ? 36 : 44}px system-ui, sans-serif`;
      ctx.fillText(st.v, bx + 24, by + (isHoriz ? 108 : 120));

      if (st.bar !== null) {
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.beginPath();
        ctx.roundRect(bx + 24, by + boxH - 28, boxW - 48, 8, 4);
        ctx.fill();
        ctx.fillStyle = '#34d399';
        ctx.beginPath();
        ctx.roundRect(bx + 24, by + boxH - 28, Math.max(12, (boxW - 48) * Math.min(1, st.bar)), 8, 4);
        ctx.fill();
      }
    });

    // 12) REAL SCANNABLE QR CODE DOCK
    const qrMat = buildRealQrMatrix(certVerifyUrl);
    const qrModCount = qrMat.length;

    if (isHoriz) {
      const qCardX = W - qrCardW - 76;
      const qCardY = boxY;
      const qCardH = boxH;
      ctx.fillStyle = 'rgba(7, 13, 30, 0.76)';
      ctx.strokeStyle = `${theme.accent}70`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(qCardX, qCardY, qrCardW, qCardH, 24);
      ctx.fill();
      ctx.stroke();

      const qrInner = 118;
      const qx = qCardX + (qrCardW - qrInner) / 2;
      const qy = qCardY + 12;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.roundRect(qx, qy, qrInner, qrInner, 12);
      ctx.fill();
      const pad = 8;
      const cellPx = (qrInner - pad * 2) / qrModCount;
      ctx.fillStyle = '#091124';
      qrMat.forEach((row, r) => {
        row.forEach((on, c) => {
          if (on) {
            ctx.fillRect(qx + pad + c * cellPx, qy + pad + r * cellPx, Math.ceil(cellPx), Math.ceil(cellPx));
          }
        });
      });

      ctx.textAlign = 'center';
      ctx.fillStyle = isLiveCert ? '#6ee7b7' : '#fde68a';
      ctx.font = '900 13px Vazirmatn, ui-monospace, sans-serif';
      ctx.fillText(cFa ? 'اسکن برای استعلام' : 'SCAN TO VERIFY', qCardX + qrCardW / 2, qCardY + qCardH - 14);
    } else {
      const dockX = 76;
      const dockY = boxY + 2 * (boxH + boxGap) + 28;
      const dockW = W - 152;
      const dockH = 236;
      ctx.fillStyle = 'rgba(7, 13, 30, 0.76)';
      ctx.strokeStyle = `${theme.accent}70`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(dockX, dockY, dockW, dockH, 28);
      ctx.fill();
      ctx.stroke();

      const qrInner = 184;
      const qx = dockX + 26;
      const qy = dockY + (dockH - qrInner) / 2;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.roundRect(qx, qy, qrInner, qrInner, 16);
      ctx.fill();
      const pad = 12;
      const cellPx = (qrInner - pad * 2) / qrModCount;
      ctx.fillStyle = '#091124';
      qrMat.forEach((row, r) => {
        row.forEach((on, c) => {
          if (on) {
            ctx.fillRect(qx + pad + c * cellPx, qy + pad + r * cellPx, Math.ceil(cellPx), Math.ceil(cellPx));
          }
        });
      });

      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 28px Vazirmatn, system-ui, sans-serif';
      ctx.fillText(cFa ? 'اسکن QR برای استعلام عمومی' : 'SCAN QR TO VERIFY ONLINE', qx + qrInner + 32, dockY + 76);
      ctx.fillStyle = isLiveCert ? '#6ee7b7' : '#fcd34d';
      ctx.font = '900 32px ui-monospace, monospace';
      ctx.fillText(cert.code, qx + qrInner + 32, dockY + 130);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 21px ui-monospace, monospace';
      ctx.fillText(`SIG: ${cert.signatureHash.slice(0, 16)} · ANTI-FAKE`, qx + qrInner + 32, dockY + 178);
    }

    // 13) Footer Bar
    ctx.fillStyle = 'rgba(2, 6, 23, 0.65)';
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(76, H - 126, W - 152, 68, 20);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = isLiveCert ? '#6ee7b7' : '#fcd34d';
    ctx.font = `900 ${isHoriz ? 21 : 19}px ui-monospace, monospace`;
    ctx.fillText(
      isHoriz ? `VERIFY: ${cert.code}   ·   SIG: ${cert.signatureHash.slice(0, 14)}` : `VERIFY: ${cert.code}`,
      104,
      H - 85
    );

    ctx.textAlign = 'right';
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '800 18px ui-monospace, monospace';
    ctx.fillText(
      `${cert.issuedAt.slice(0, 10)}  ·  ${isLiveCert ? 'DOLLARINO REAL SEAL' : 'DOLLARINO DEMO SEAL'}`,
      W - 104,
      H - 85
    );

    return { canvas: cv, cert, isLiveCert };
  };

  const downloadPng = async () => {
    setExporting(true);
    try {
      const { canvas, cert, isLiveCert } = await renderCardCanvas();
      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.download = `dollarino-pnl-${cert.code}-${cardLang}-${layout}.png`;
      a.href = url;
      a.click();
      onNotify?.(
        t(
          lang,
          `کارت سود (${isLiveCert ? 'حساب واقعی' : 'حساب دمو'}) با QR اختصاصی و کد ${cert.code} دانلود شد.`,
          `Pro ${isLiveCert ? 'REAL' : 'DEMO'} PnL Card (${cert.code}) with scannable QR downloaded.`
        ),
        'success'
      );
    } finally {
      setExporting(false);
    }
  };

  const copyImageToClipboard = async () => {
    setCopyingImg(true);
    try {
      const { canvas, cert } = await renderCardCanvas();
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (blob && typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setCopiedField('img');
        window.setTimeout(() => setCopiedField(null), 1800);
        onNotify?.(
          t(lang, `تصویر 2K کارت سود (${cert.code}) در کلیپ‌بورد کپی شد.`, `2K PnL Card image (${cert.code}) copied.`),
          'success'
        );
      } else {
        const url = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.download = `dollarino-pnl-${cert.code}-${cardLang}-${layout}.png`;
        a.href = url;
        a.click();
        onNotify?.(
          t(lang, 'مرورگر کپی مستقیم تصویر را محدود کرده؛ فایل PNG دانلود شد.', 'Browser restricted image clipboard; PNG downloaded.'),
          'info'
        );
      }
    } finally {
      setCopyingImg(false);
    }
  };

  const positive = metrics.roiPct >= 0;
  const cFa = cardLang === 'fa';
  const cardTitle = cFa ? metrics.titleFa : metrics.titleEn;
  const cardSubtitle = cFa ? metrics.subtitleFa : metrics.subtitleEn;

  return (
    <div className="space-y-5">
      {/* Studio Controls Panel */}
      <div className="panel rounded-3xl p-4 sm:p-5 space-y-4 border hairline">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-amber-500/20 to-blue-500/20 border border-amber-500/40 text-amber-500 grid place-items-center shrink-0">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-black text-main">
                  {t(lang, 'استودیو حرفه‌ای کارت سود و QR رسمی دلارینو', 'Dollarino Official Profit Card & QR Studio')}
                </h2>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border inline-flex items-center gap-1 ${
                    isRealAccount
                      ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
                      : 'bg-amber-500/15 border-amber-500/45 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  {isRealAccount ? <Award className="w-3 h-3" /> : <FlaskConical className="w-3 h-3" />}
                  {isRealAccount
                    ? t(lang, 'مهر حساب واقعی (REAL)', 'REAL ACCOUNT STAMP')
                    : t(lang, 'مهر حساب دمو (DEMO)', 'DEMO ACCOUNT STAMP')}
                </span>
              </div>
              <p className="text-[11px] text-sub mt-0.5">
                {t(
                  lang,
                  'صدور کارت رسمی دوزبانه (فارسی/انگلیسی) با کد QR قابل اسکن، ۶ مدل عملکرد، ۷ بازه زمانی و صفحه استعلام عمومی ضدجعل.',
                  'Issue bilingual (FA/EN) verified cards with real scannable QR codes, 6 performance scopes, 7 timeframes & public verification page.'
                )}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
            {onOpenPublicVerify && (
              <button
                type="button"
                onClick={() => onOpenPublicVerify(issuedCert?.code || '')}
                className="btn-ghost px-2.5 sm:px-3 py-2.5 rounded-2xl text-[11px] sm:text-xs font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <QrCode className="w-4 h-4 text-emerald-500 shrink-0" />
                <span className="truncate">{t(lang, 'صفحه استعلام عمومی', 'Public Verify Page')}</span>
              </button>
            )}
            <button
              type="button"
              disabled={issuing}
              onClick={() => void ensureCertificate()}
              className="btn-gold px-2.5 sm:px-3.5 py-2.5 rounded-2xl text-[11px] sm:text-xs font-black inline-flex items-center justify-center gap-1.5 disabled:opacity-60 whitespace-nowrap"
            >
              {issuing ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <ShieldCheck className="w-4 h-4 shrink-0" />}
              <span className="truncate">{t(lang, 'صدور کد و QR رسمی', 'Issue Official QR')}</span>
            </button>
            <button
              type="button"
              onClick={() => void copyImageToClipboard()}
              disabled={copyingImg || exporting}
              className="btn-ghost px-2.5 sm:px-3.5 py-2.5 rounded-2xl text-[11px] sm:text-xs font-black inline-flex items-center justify-center gap-1.5 disabled:opacity-60 whitespace-nowrap"
            >
              {copyingImg ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : copiedField === 'img' ? (
                <Check className="w-4 h-4 text-emerald-500 shrink-0" />
              ) : (
                <ClipboardCopy className="w-4 h-4 text-blue-500 shrink-0" />
              )}
              <span className="truncate">{t(lang, 'کپی تصویر', 'Copy PNG')}</span>
            </button>
            <button
              type="button"
              onClick={() => void downloadPng()}
              disabled={exporting || copyingImg}
              className="btn-emerald px-3 sm:px-4 py-2.5 rounded-2xl text-[11px] sm:text-xs font-black inline-flex items-center justify-center gap-1.5 disabled:opacity-60 whitespace-nowrap"
            >
              {exporting ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <Download className="w-4 h-4 shrink-0" />}
              <span className="truncate">{t(lang, 'دانلود PNG 2K', 'Download 2K PNG')}</span>
            </button>
          </div>
        </div>

        {/* Row 1: 6 Card Models + 7 Timeframes */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {/* 6 Card Categories */}
          <div className="surface-soft rounded-2xl p-3 space-y-2.5 border hairline">
            <div className="text-[11px] font-extrabold text-dim flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-blue-500" />
              {t(lang, 'مدل کارت (۶ نوع عملکرد)', 'Card Model (6 Scopes)')}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {CATEGORY_OPTIONS.map((opt) => {
                const Icon = opt.Icon;
                const active = category === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setCategory(opt.id);
                      setIssuedCert(null);
                    }}
                    className={`px-2.5 py-2 rounded-xl text-[11px] font-extrabold inline-flex items-center justify-center gap-1.5 transition ${
                      active ? 'btn-gold' : 'panel text-main hover:border-blue-500/40'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{isFa ? opt.fa : opt.en}</span>
                  </button>
                );
              })}
            </div>

            {category === 'single_trade' && positions.length > 0 && (
              <CustomSelect
                fullWidth
                size="sm"
                value={selectedPosId}
                onChange={(next) => {
                  setSelectedPosId(next);
                  setIssuedCert(null);
                }}
                ariaLabel={t(lang, 'انتخاب معامله', 'Select Trade')}
                options={positions.map((p) => ({
                  value: p.id,
                  label: `${p.tokenSymbol} (${p.chain}) — ${fmtSignedUsd(p.realizedPnlUsd + p.unrealizedPnlUsd)}`,
                }))}
              />
            )}

            {category === 'specific_trader' && traderChoices.length > 0 && (
              <CustomSelect
                fullWidth
                size="sm"
                value={selectedTraderId}
                onChange={(next) => {
                  setSelectedTraderId(next);
                  setIssuedCert(null);
                }}
                ariaLabel={t(lang, 'انتخاب تریدر کپی‌شده', 'Select Copied Trader')}
                options={traderChoices.map((tr) => ({
                  value: tr.id,
                  label: tr.name,
                }))}
              />
            )}

            {category === 'meme_coin' && (
              <CustomSelect
                fullWidth
                size="sm"
                value={selectedMemeSymbol}
                onChange={(next) => {
                  setSelectedMemeSymbol(next);
                  setIssuedCert(null);
                }}
                ariaLabel={t(lang, 'انتخاب میم‌کوین', 'Select Meme Coin')}
                options={memeChoices.map((sym) => ({
                  value: sym,
                  label: `$${sym}`,
                }))}
              />
            )}
          </div>

          {/* 7 Timeframes */}
          <div className="surface-soft rounded-2xl p-3 space-y-2.5 border hairline">
            <div className="text-[11px] font-extrabold text-dim flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-emerald-500" />
              {t(lang, 'بازه زمانی عملکرد (۷ بازه)', 'Timeframe Window (7 Options)')}
            </div>
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1.5">
              {TIMEFRAME_OPTIONS.map((tf) => (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => {
                    setTimeframe(tf.id);
                    setIssuedCert(null);
                  }}
                  className={`px-2.5 py-2 sm:py-1.5 rounded-xl text-[11px] font-extrabold transition truncate ${
                    tf.id === 'custom' ? 'col-span-2 sm:col-span-1' : ''
                  } ${
                    timeframe === tf.id ? 'btn-emerald' : 'panel text-main hover:border-emerald-500/40'
                  }`}
                >
                  {isFa ? tf.fa : tf.en}
                </button>
              ))}
            </div>

            {timeframe === 'custom' && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <label className="text-[10px] font-bold text-dim min-w-0">
                  {t(lang, 'از تاریخ:', 'From:')}
                  <input
                    type="date"
                    value={customFrom}
                    onChange={(e) => {
                      setCustomFrom(e.target.value);
                      setIssuedCert(null);
                    }}
                    className="field w-full min-w-0 mt-1 px-2.5 py-1.5 text-xs font-mono"
                  />
                </label>
                <label className="text-[10px] font-bold text-dim min-w-0">
                  {t(lang, 'تا تاریخ:', 'To:')}
                  <input
                    type="date"
                    value={customTo}
                    onChange={(e) => {
                      setCustomTo(e.target.value);
                      setIssuedCert(null);
                    }}
                    className="field w-full min-w-0 mt-1 px-2.5 py-1.5 text-xs font-mono"
                  />
                </label>
              </div>
            )}
          </div>
        </div>

        {/* Row 2: Theme + Card Language + Format + Sliding Privacy Switch */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {/* 5 Luxury Graphic Themes */}
          <div className="surface-soft rounded-2xl p-3 space-y-2 border hairline">
            <div className="text-[11px] font-extrabold text-dim">{t(lang, 'تم گرافیکی لوکس', 'Luxury Graphic Theme')}</div>
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1.5">
              {CARD_THEMES.map((ct, idx) => (
                <button
                  key={ct.id}
                  type="button"
                  onClick={() => setThemeId(ct.id)}
                  className={`px-2.5 py-2 sm:py-1.5 rounded-xl text-[10.5px] font-extrabold inline-flex items-center justify-center sm:justify-start gap-1.5 border transition min-w-0 ${
                    idx === CARD_THEMES.length - 1 ? 'col-span-2 sm:col-span-1' : ''
                  } ${
                    themeId === ct.id ? 'border-[var(--gold)] bg-blue-500/15 text-main shadow-sm' : 'border-transparent panel text-dim'
                  }`}
                >
                  <span
                    className="w-3 h-3 rounded-full shrink-0 ring-1 ring-white/30"
                    style={{ background: `linear-gradient(135deg, ${ct.foil0}, ${ct.foil1})` }}
                  />
                  <span className="truncate">{isFa ? ct.labelFa : ct.labelEn}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Card Output Language (Persian / English) */}
          <div className="surface-soft rounded-2xl p-3 space-y-2 border hairline">
            <div className="text-[11px] font-extrabold text-dim flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-blue-500" />
              {t(lang, 'زبان روی کارت', 'Card Output Language')}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setCardLang('fa');
                  setIssuedCert(null);
                }}
                className={`py-2 rounded-xl text-xs font-extrabold transition ${
                  cardLang === 'fa' ? 'btn-gold' : 'panel text-main'
                }`}
              >
                فارسی (RTL)
              </button>
              <button
                type="button"
                onClick={() => {
                  setCardLang('en');
                  setIssuedCert(null);
                }}
                className={`py-2 rounded-xl text-xs font-extrabold transition ${
                  cardLang === 'en' ? 'btn-gold' : 'panel text-main'
                }`}
              >
                English (LTR)
              </button>
            </div>
          </div>

          {/* Layout + Sliding IosSwitch for Hide $ Amounts */}
          <div className="surface-soft rounded-2xl p-3 space-y-2.5 border hairline">
            <div className="text-[11px] font-extrabold text-dim">{t(lang, 'ابعاد و حریم خصوصی', 'Format & Privacy')}</div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setLayout('horizontal')}
                className={`py-2 rounded-xl text-[11px] font-extrabold transition ${
                  layout === 'horizontal' ? 'btn-gold' : 'panel text-main'
                }`}
              >
                {t(lang, 'افقی 16:9', '16:9 Post')}
              </button>
              <button
                type="button"
                onClick={() => setLayout('story')}
                className={`py-2 rounded-xl text-[11px] font-extrabold transition ${
                  layout === 'story' ? 'btn-gold' : 'panel text-main'
                }`}
              >
                {t(lang, 'عمودی 9:16', '9:16 Story')}
              </button>
            </div>

            {/* Sliding IosSwitch matching the rest of the site — completely omits $ amounts when ON */}
            <div className="py-1.5 px-2.5 rounded-xl panel border hairline flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-main">
                <EyeOff className="w-3.5 h-3.5 text-blue-500" />
                {t(lang, 'مخفی‌سازی مبالغ دلاری ($)', 'Hide Dollar Amounts ($)')}
              </span>
              <IosSwitch
                checked={hideAmounts}
                onChange={(val) => {
                  setHideAmounts(val);
                  setIssuedCert(null);
                }}
                accent="blue"
                size="sm"
                ariaLabel={t(lang, 'مخفی‌سازی مبالغ دلاری', 'Hide Dollar Amounts')}
              />
            </div>
          </div>
        </div>

        {/* Shareable Official Verification Bar */}
        {issuedCert && (
          <div className="rounded-2xl border-2 border-emerald-500/45 bg-emerald-500/8 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="text-xs font-black text-main flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                {t(lang, 'کد و لینک اختصاصی استعلام کارت آماده است:', 'Dedicated Verification Link & QR Ready:')}
              </div>
              <div className="text-[11px] font-mono text-sub break-all" dir="ltr">
                {verifyUrl}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => copyText('code', issuedCert.code)}
                className="px-3 py-1.5 rounded-xl panel border hairline text-[11px] font-mono font-black text-main inline-flex items-center gap-1.5"
              >
                {copiedField === 'code' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                {issuedCert.code}
              </button>
              <button
                type="button"
                onClick={() => copyText('link', verifyUrl)}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black inline-flex items-center gap-1.5"
              >
                {copiedField === 'link' ? <Check className="w-3.5 h-3.5" /> : <ExternalLink className="w-3.5 h-3.5" />}
                {t(lang, 'کپی لینک استعلام', 'Copy Verify Link')}
              </button>
              {(onOpenPublicVerify || onOpenVerifyModal) && (
                <button
                  type="button"
                  onClick={() => (onOpenPublicVerify || onOpenVerifyModal)?.(issuedCert.code)}
                  className="px-3 py-1.5 rounded-xl bg-blue-600/15 hover:bg-blue-600 hover:text-white border border-blue-500/40 text-blue-700 dark:text-sky-200 text-[11px] font-black inline-flex items-center gap-1.5 transition"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  {t(lang, 'باز کردن صفحه استعلام', 'Open Verify Page')}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* FLAGSHIP BILINGUAL PROFIT CARD PREVIEW                              */}
      {/* =================================================================== */}
      <div
        dir={cFa ? 'rtl' : 'ltr'}
        className={`mx-auto rounded-[32px] p-5 sm:p-8 text-white relative overflow-hidden shadow-[0_28px_80px_-18px_rgba(0,0,0,0.75)] ${
          layout === 'story' ? 'max-w-[430px]' : 'max-w-[880px]'
        }`}
        style={{
          background: `linear-gradient(135deg, ${theme.bg0} 0%, ${theme.bg1} 50%, ${theme.bg2} 100%)`,
          boxShadow: `0 28px 80px -18px rgba(0,0,0,0.78), inset 0 0 0 2px ${theme.accent}70, inset 0 1px 0 rgba(255,255,255,0.28)`,
        }}
      >
        <div
          className="absolute top-0 inset-x-12 h-[3px] rounded-full opacity-90 pointer-events-none"
          style={{
            background: `linear-gradient(90deg, transparent, ${theme.foil0}, ${theme.foil1}, transparent)`,
          }}
        />
        <div className="absolute inset-[10px] rounded-[24px] border border-white/12 pointer-events-none" />
        <span className="absolute top-5 start-5 w-4 h-4 border-t-2 border-s-2 rounded-tl-md opacity-70 pointer-events-none" style={{ borderColor: theme.foil0 }} />
        <span className="absolute top-5 end-5 w-4 h-4 border-t-2 border-e-2 rounded-tr-md opacity-70 pointer-events-none" style={{ borderColor: theme.foil1 }} />
        <span className="absolute bottom-5 start-5 w-4 h-4 border-b-2 border-s-2 rounded-bl-md opacity-70 pointer-events-none" style={{ borderColor: theme.foil1 }} />
        <span className="absolute bottom-5 end-5 w-4 h-4 border-b-2 border-e-2 rounded-br-md opacity-70 pointer-events-none" style={{ borderColor: theme.foil0 }} />

        <div
          className="absolute -top-28 -end-24 w-96 h-96 rounded-full blur-[95px] opacity-40 pointer-events-none"
          style={{ background: theme.glow }}
        />
        <div
          className="absolute -bottom-28 -start-24 w-80 h-80 rounded-full blur-[90px] opacity-30 pointer-events-none"
          style={{ background: positive ? '#10b981' : '#f43f5e' }}
        />

        {/* Architectural Grid + Candlesticks Backdrop */}
        <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 880 500" preserveAspectRatio="none">
          <defs>
            <pattern id="dl-card-grid-v2" width="44" height="44" patternUnits="userSpaceOnUse">
              <path d="M 44 0 L 0 0 0 44" fill="none" stroke="rgba(255,255,255,0.045)" strokeWidth="1" />
            </pattern>
            <linearGradient id="dl-equity-fill-v2" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor={positive ? '#34d399' : '#fb7185'} stopOpacity="0.18" />
              <stop offset="100%" stopColor={positive ? '#34d399' : '#fb7185'} stopOpacity="0" />
            </linearGradient>
          </defs>
          <rect width="880" height="500" fill="url(#dl-card-grid-v2)" />
          <g stroke={theme.accent} strokeOpacity="0.13" fill="none">
            <circle cx="445" cy="250" r="135" strokeWidth="1" />
            <circle cx="445" cy="250" r="195" strokeWidth="1.2" strokeDasharray="6 6" />
            <circle cx="445" cy="250" r="255" strokeWidth="1" />
          </g>
          <g opacity="0.22">
            {BACKDROP_CANDLES.map((cd, i) => {
              const cx = 42 + (i / (BACKDROP_CANDLES.length - 1)) * 796;
              const val = (v: number) => (positive ? v : 1 - v * 0.7);
              const yH = 420 - val(cd.h) * 260;
              const yL = 420 - val(cd.l) * 260;
              const yO = 420 - val(cd.o) * 260;
              const yC = 420 - val(cd.c) * 260;
              const col = yC < yO ? '#34d399' : '#fb7185';
              return (
                <g key={i}>
                  <line x1={cx} y1={yH} x2={cx} y2={yL} stroke={col} strokeWidth="2" />
                  <rect x={cx - 8} y={Math.min(yO, yC)} width="16" height={Math.max(6, Math.abs(yC - yO))} rx="3" fill={col} />
                </g>
              );
            })}
          </g>
          <path
            d={
              positive
                ? 'M 20 410 C 170 385, 290 330, 440 275 S 690 190, 860 95 L 860 460 L 20 460 Z'
                : 'M 20 180 C 190 215, 340 265, 510 315 S 710 355, 860 390 L 860 460 L 20 460 Z'
            }
            fill="url(#dl-equity-fill-v2)"
          />
          <path
            d={
              positive
                ? 'M 20 410 C 170 385, 290 330, 440 275 S 690 190, 860 95'
                : 'M 20 180 C 190 215, 340 265, 510 315 S 710 355, 860 390'
            }
            fill="none"
            stroke={positive ? '#34d399' : '#fb7185'}
            strokeOpacity="0.4"
            strokeWidth="3.2"
          />
        </svg>

        {/* Watermark Logo */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none select-none overflow-hidden">
          <img
            src="/logo.png"
            alt=""
            aria-hidden="true"
            className={`object-contain mix-blend-screen ${
              layout === 'story' ? 'w-[390px] h-[390px]' : 'w-[440px] h-[440px] sm:w-[500px] sm:h-[500px]'
            }`}
            style={{
              opacity: 0.145,
              transform: 'rotate(-7deg) scale(1.06)',
              WebkitMaskImage: 'radial-gradient(circle, rgba(0,0,0,1) 52%, rgba(0,0,0,0) 78%)',
              maskImage: 'radial-gradient(circle, rgba(0,0,0,1) 52%, rgba(0,0,0,0) 78%)',
            }}
          />
        </div>

        {/* Header */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl p-1.5 grid place-items-center shrink-0 border shadow-lg relative overflow-hidden"
              style={{
                background: `radial-gradient(circle at 30% 30%, ${theme.bg2}, ${theme.bg0})`,
                borderColor: `${theme.foil0}90`,
              }}
            >
              <img src="/logo.png" alt="Dollarino" className="w-full h-full object-contain mix-blend-screen scale-110" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-base sm:text-lg font-black tracking-[0.14em] uppercase text-white">DOLLARINO</span>
                <span
                  className="px-2 py-0.5 rounded-md text-[9px] font-black tracking-widest uppercase text-slate-950"
                  style={{ background: `linear-gradient(90deg, ${theme.foil0}, ${theme.foil1})` }}
                >
                  OFFICIAL
                </span>
              </div>
              <div className="text-[11px] text-white/85 font-bold mt-0.5 flex items-center gap-2 flex-wrap">
                <span className="font-mono text-white/70" dir="ltr">{shortAddr(session.walletAddress)}</span>
                <span className="opacity-45">•</span>
                <span>{cardTitle}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-3 py-1 rounded-xl bg-black/35 border border-white/15 text-[10.5px] font-bold text-white/90">
              {cFa ? metrics.tfBadgeFa : metrics.tfBadgeEn}
            </span>
            <span
              className={`px-3 py-1 rounded-xl border text-[11px] font-black inline-flex items-center gap-1.5 ${
                isRealAccount
                  ? 'bg-emerald-500/20 border-emerald-400/70 text-emerald-200'
                  : 'bg-amber-500/20 border-amber-400/70 text-amber-200'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {cFa ? (isRealAccount ? 'حساب واقعی' : 'حساب دمو') : isRealAccount ? 'REAL LIVE' : 'DEMO MODE'}
            </span>
          </div>
        </div>

        {/* Hero ROI % + Official Stamp */}
        <div
          className={`relative z-10 mt-6 flex items-center justify-between gap-5 ${
            layout === 'story' ? 'flex-col text-center' : 'flex-col sm:flex-row'
          }`}
        >
          <div className={`min-w-0 space-y-2 flex flex-col ${layout === 'story' ? 'w-full items-center text-center' : 'flex-1 items-start text-start'}`}>
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10.5px] font-extrabold ${
                positive
                  ? 'bg-emerald-500/14 border-emerald-400/35 text-emerald-100'
                  : 'bg-rose-500/14 border-rose-400/35 text-rose-100'
              }`}
            >
              {positive ? <TrendingUp className="w-3.5 h-3.5 text-emerald-300" /> : <TrendingDown className="w-3.5 h-3.5 text-rose-300" />}
              <span>
                {cFa
                  ? positive
                    ? 'درصد سود تأییدشده (ROI)'
                    : 'درصد زیان ثبت‌شده (ROI)'
                  : positive
                    ? 'Verified Profit Return (ROI)'
                    : 'Verified Loss Report (ROI)'}
              </span>
            </div>

            {/* PROMINENT ROI PERCENTAGE */}
            <div
              dir="ltr"
              className="num inline-block text-5xl sm:text-[72px] font-black tracking-tight leading-[1.2] pt-2 pb-1 px-0.5 bg-clip-text text-transparent"
              style={{
                backgroundImage: positive
                  ? 'linear-gradient(180deg, #d1fae5 0%, #34d399 55%, #22d3ee 100%)'
                  : 'linear-gradient(180deg, #ffe4e6 0%, #fb7185 55%, #f59e0b 100%)',
                filter: positive
                  ? 'drop-shadow(0 8px 26px rgba(52,211,153,0.42))'
                  : 'drop-shadow(0 8px 26px rgba(251,113,133,0.42))',
              }}
            >
              {metrics.roiPct >= 0 ? '+' : ''}
              {metrics.roiPct.toFixed(2)}%
            </div>

            {/* Dollar amounts completely OMITTED when hideAmounts is ON — NO dots! */}
            <div className={`flex items-center gap-2.5 flex-wrap pt-0.5 ${layout === 'story' ? 'justify-center' : ''}`}>
              {!hideAmounts && (
                <>
                  <div
                    dir="ltr"
                    className={`px-3.5 py-1.5 rounded-2xl border backdrop-blur-md text-lg sm:text-xl font-black num shadow-md ${
                      positive
                        ? 'bg-emerald-500/18 border-emerald-400/50 text-emerald-100'
                        : 'bg-rose-500/18 border-rose-400/50 text-rose-100'
                    }`}
                  >
                    {fmtSignedUsd(metrics.netPnlUsd)}
                  </div>
                  <TomanEq
                    usd={metrics.netPnlUsd}
                    signed
                    compact
                    lang={cardLang}
                    className="px-2.5 py-1.5 rounded-xl bg-black/40 border border-white/20 text-[11px] font-black text-emerald-200"
                  />
                </>
              )}

              {metrics.entryPrice !== null && metrics.currentPrice !== null ? (
                <span
                  className="text-[11px] font-mono text-white/85 bg-black/35 border border-white/15 px-3 py-1.5 rounded-xl"
                  dir="ltr"
                >
                  Entry {fmtTokenPrice(metrics.entryPrice)} → {fmtTokenPrice(metrics.currentPrice)}
                </span>
              ) : (
                <span className="text-[11px] font-extrabold text-white/85 bg-black/35 border border-white/15 px-3 py-1.5 rounded-xl inline-flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5 text-amber-300" />
                  <span>
                    {cFa ? `برترین: ${metrics.bestSymbol}` : `Top Pair: ${metrics.bestSymbol}`}
                  </span>
                </span>
              )}
            </div>

            <div className="text-[11.5px] text-white/75 font-semibold">{cardSubtitle}</div>
          </div>

          <div className="relative flex flex-col items-center justify-center py-1">
            <OfficialAccountStamp isReal={isRealAccount} cardLang={cardLang} compact={layout === 'story'} />
          </div>
        </div>

        {/* 4 KPI Tiles — NO "•••••" dots when hideAmounts is true */}
        <div
          className={`relative z-10 mt-6 grid gap-2.5 ${
            layout === 'story' ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4'
          }`}
        >
          {[
            {
              k: cFa ? 'نرخ برد' : 'WIN RATE',
              v: `${metrics.winRate}%`,
              Icon: Flame,
              progress: metrics.winRate,
            },
            {
              k: cFa ? 'تعداد معاملات' : 'TRADES',
              v: String(metrics.tradesCount),
              Icon: BarChart3,
              progress: null,
            },
            {
              k: cFa ? 'فاکتور سود' : 'PROFIT FACTOR',
              v: `${metrics.profitFactor}x`,
              Icon: Sparkles,
              progress: null,
            },
            hideAmounts
              ? {
                  k: cFa ? 'نماد / تریدر برتر' : 'TOP PAIR / TRADER',
                  v: metrics.bestSymbol,
                  Icon: Trophy,
                  progress: null,
                }
              : {
                  k: cFa ? 'ارزش کل خزانه' : 'VAULT EQUITY',
                  v: fmtUsd(metrics.vaultEquity, 2),
                  Icon: Wallet,
                  progress: null,
                },
          ].map(({ k, v, Icon, progress }) => (
            <div
              key={k}
              className="rounded-2xl bg-slate-950/48 backdrop-blur-md border border-white/16 p-3.5 relative overflow-hidden"
            >
              <span
                className="absolute top-0 inset-x-4 h-[2px] rounded-full opacity-80"
                style={{ background: `linear-gradient(90deg, transparent, ${theme.accent}, transparent)` }}
              />
              <div className="flex items-center justify-between gap-1 text-[10px] font-bold text-white/65">
                <span>{k}</span>
                <Icon className="w-3.5 h-3.5 opacity-80" style={{ color: theme.accent }} />
              </div>
              <div className="num text-lg sm:text-xl font-black text-white mt-1 truncate">{v}</div>
              {progress !== null && (
                <div className="mt-2 h-1.5 rounded-full bg-white/12 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-cyan-300"
                    style={{ width: `${Math.min(100, Math.max(6, progress))}%` }}
                  />
                </div>
              )}
            </div>
          ))}
        </div>

        {/* REAL SCANNABLE QR & VERIFICATION DOCK */}
        <div className="relative z-10 mt-5 rounded-2xl bg-slate-950/55 backdrop-blur-md border border-white/16 p-3 sm:p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <RealQrSvg value={verifyUrl} className="w-16 h-16 sm:w-20 sm:h-20" />
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-black text-white">
                <Fingerprint className="w-3.5 h-3.5" style={{ color: isRealAccount ? '#34d399' : '#fbbf24' }} />
                <span>
                  {cFa ? 'گواهی دیجیتال دارای کد QR اختصاصی قابل استعلام' : 'Cryptographically Verifiable QR Certificate'}
                </span>
              </div>
              <div
                className={`font-mono text-xs font-black tracking-wide break-all ${
                  isRealAccount ? 'text-emerald-300' : 'text-amber-300'
                }`}
                dir="ltr"
              >
                {activeCode}
              </div>
              <div className="text-[10px] font-mono text-white/60" dir="ltr">
                ISSUED: {new Date().toISOString().slice(0, 10)} · ANTI-FAKE SEALED
              </div>
            </div>
          </div>

          <div className="text-end text-[10.5px] space-y-0.5">
            <div
              className={`font-black tracking-wider uppercase inline-flex items-center gap-1.5 justify-end ${
                isRealAccount ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              {isRealAccount ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
              <span>
                {cFa
                  ? isRealAccount
                    ? 'مهر رسمی حساب واقعی دلارینو'
                    : 'مهر رسمی حساب دمو دلارینو'
                  : isRealAccount
                    ? 'DOLLARINO REAL LIVE SEAL'
                    : 'DOLLARINO DEMO PAPER SEAL'}
              </span>
            </div>
            <div className="text-white/60 font-mono text-[10px]" dir="ltr">
              SCAN QR · PUBLIC VERIFY
            </div>
          </div>
        </div>
      </div>

      {/* Recent Server-Registered Certificates */}
      {recentCerts.length > 0 && (
        <div className="panel rounded-2xl p-4 border hairline space-y-2.5">
          <div className="text-xs font-black text-main flex items-center gap-2">
            <Fingerprint className="w-4 h-4 text-emerald-500" />
            {t(lang, 'تاریخچه کارت‌های صادرشده قابل استعلام عمومی', 'Recently Issued Publicly Verifiable Certificates')}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {recentCerts.slice(0, 6).map((c) => (
              <div
                key={c.code}
                className="surface-soft rounded-xl p-2.5 border hairline flex items-center justify-between gap-2 text-[11px]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-mono font-black text-main" dir="ltr">{c.code}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-black ${
                        c.executionMode === 'live_vault'
                          ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {c.executionMode === 'live_vault' ? 'REAL' : 'DEMO'}
                    </span>
                    <span className="text-[10px] font-bold text-sub truncate">
                      {isFa ? c.titleFa || c.scope : c.titleEn || c.scope}
                    </span>
                  </div>
                  <div className="text-[10px] text-dim num mt-0.5">
                    ROI: {c.roiPct >= 0 ? '+' : ''}{c.roiPct}%
                    {!c.hideAmounts ? ` · ${fmtSignedUsd(c.pnlUsd)}` : ''} · {c.issuedAt.slice(0, 10)}
                  </div>
                </div>
                {(onOpenPublicVerify || onOpenVerifyModal) && (
                  <button
                    type="button"
                    onClick={() => (onOpenPublicVerify || onOpenVerifyModal)?.(c.code)}
                    className="px-2.5 py-1 rounded-lg panel border hairline text-[10px] font-extrabold text-blue-600 dark:text-sky-300 hover:border-blue-500 shrink-0"
                  >
                    {t(lang, 'استعلام عمومی', 'Public Verify')}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
