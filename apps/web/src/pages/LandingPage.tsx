import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Award,
  BadgeCheck,
  BookOpen,
  Bot,
  Brain,
  CheckCircle2,
  ChevronDown,
  Code2,
  Coins,
  Compass,
  Download,
  FileCheck2,
  Flame,
  Globe,
  Headphones,
  HelpCircle,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  Menu,
  Moon,
  PanelRight,
  Phone,
  Play,
  PowerOff,
  Rocket,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
  Trophy,
  UserCheck,
  Users,
  Vault,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { coinDisplayName, formatTomanEq } from '../lib/format';
import type { Lang } from '../lib/i18n';
import type { FounderProfile } from '../lib/types';
import { APP_VERSION } from '../lib/version';
import { usePwaInstall } from '../lib/pwa';
import type { LookId } from '../components/AppearanceModal';
import { DollarinoBrandMark } from '../components/BrandGraphics';
import { CoinIcon } from '../components/CoinIcon';
import { Sparkline } from '../components/DollarinoViz';
import { LandingLiveProofHub } from '../components/LandingLiveProofHub';
import { LiveTickerBar } from '../components/LiveTickerBar';
import { PromoBannerCarousel } from '../components/PromoBannerCarousel';
import { PwaInstallModal } from '../components/PwaInstallModal';

interface PublicCopyTrader {
  id: string;
  display_name: string;
  handle: string;
  specialty: string;
  win_rate: number;
  roi_30d_pct: number;
  max_drawdown_pct: number;
  followers_count: number;
  risk_level: string;
}

interface SnapshotCoin {
  symbol: string;
  base?: string;
  price: number;
  changePct24h: number;
  high24h?: number;
  low24h?: number;
  volume24hUsd?: number;
  funding?: string;
}

function fmtUsdPrice(px: number): string {
  if (!Number.isFinite(px) || px <= 0) return '$—';
  if (px >= 1000) return `$${px.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (px >= 1) return `$${px.toFixed(3)}`;
  if (px >= 0.01) return `$${px.toFixed(4)}`;
  return `$${px.toFixed(6)}`;
}

const INITIAL_TICKER_COINS: SnapshotCoin[] = [
  'BTCUSDT',
  'ETHUSDT',
  'SOLUSDT',
  'BNBUSDT',
  'XRPUSDT',
  'DOGEUSDT',
  'AVAXUSDT',
  'SUIUSDT',
  'TONUSDT',
  'LINKUSDT',
  'ADAUSDT',
  'NEARUSDT',
  'ARBUSDT',
  'PEPEUSDT',
  'TRXUSDT',
  'LTCUSDT',
].map((sym) => ({
  symbol: sym,
  base: sym.replace(/USDT$/, ''),
  price: 0,
  changePct24h: 0,
  funding: '0.0085%',
}));

export function LandingPage({
  lang,
  setLang,
  look,
  onToggleDaylight,
  onGoAuth,
  onOpenSupport,
}: {
  lang: Lang;
  setLang: (l: Lang) => void;
  look: LookId;
  onToggleDaylight: () => void;
  onGoAuth: (mode: 'login' | 'register') => void;
  onOpenSupport?: () => void;
}) {
  const isFa = lang === 'fa';
  const [iranIrt, setIranIrt] = useState<number>(290000);
  const [copyTraders, setCopyTraders] = useState<PublicCopyTrader[]>([]);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [heroCoin, setHeroCoin] = useState<string>('BTCUSDT');
  const [liveCandles, setLiveCandles] = useState<number[]>([]);
  const [liveCoins, setLiveCoins] = useState<SnapshotCoin[]>(INITIAL_TICKER_COINS);
  const [activePillar, setActivePillar] = useState<'simple' | 'myai' | 'copy' | 'ide' | 'sniper'>('simple');
  const [openFaq, setOpenFaq] = useState<number>(0);
  const [showProDetails, setShowProDetails] = useState(false);
  const [pwaOpen, setPwaOpen] = useState(false);
  const [founder, setFounder] = useState<FounderProfile | null>(null);
  const [communityInvite, setCommunityInvite] = useState<string>('');
  const [publicBotInfo, setPublicBotInfo] = useState<{
    botUsername: string;
    officialChannel: string;
    officialChannelInvite: string;
    signalsChannel: string;
    signalsChannelInvite: string;
    resultsChannel: string;
    resultsChannelInvite: string;
    communityGroupInvite: string;
    newsChannel: string;
    newsChannelInvite: string;
    telegramAuthEnabled: boolean;
  }>({
    botUsername: '',
    officialChannel: '',
    officialChannelInvite: '',
    signalsChannel: '',
    signalsChannelInvite: '',
    resultsChannel: '',
    resultsChannelInvite: '',
    communityGroupInvite: '',
    newsChannel: '',
    newsChannelInvite: '',
    telegramAuthEnabled: false,
  });
  const pwa = usePwaInstall();

  useEffect(() => {
    apiFetch<{ usdtIrt?: number }>('/api/public/usdt-irt-rate')
      .then((r) => {
        if (r.usdtIrt) setIranIrt(r.usdtIrt);
      })
      .catch(() => {});

    apiFetch<{ traders: PublicCopyTrader[] }>('/api/public/copy-traders')
      .then((r) => {
        if (r.traders?.length) setCopyTraders(r.traders);
      })
      .catch(() => {});

    apiFetch<{ founderProfile?: FounderProfile; communityGroupInvite?: string }>('/api/public/creator')
      .then((r) => {
        if (r.founderProfile) setFounder(r.founderProfile);
        if (r.communityGroupInvite) setCommunityInvite(r.communityGroupInvite);
      })
      .catch(() => {});

    apiFetch<{
      telegramBotUsername?: string;
      officialChannel?: string;
      officialChannelInvite?: string;
      signalsChannel?: string;
      signalsChannelInvite?: string;
      resultsChannel?: string;
      resultsChannelInvite?: string;
      communityGroupInvite?: string;
      newsChannel?: string;
      newsChannelInvite?: string;
      telegramAuthEnabled?: boolean;
    }>('/api/auth/providers')
      .then((r) => {
        setPublicBotInfo({
          botUsername: (r.telegramBotUsername || '').replace(/^@/, ''),
          officialChannel: r.officialChannel || '',
          officialChannelInvite: r.officialChannelInvite || '',
          signalsChannel: r.signalsChannel || '',
          signalsChannelInvite: r.signalsChannelInvite || '',
          resultsChannel: r.resultsChannel || '',
          resultsChannelInvite: r.resultsChannelInvite || '',
          communityGroupInvite: r.communityGroupInvite || '',
          newsChannel: r.newsChannel || '',
          newsChannelInvite: r.newsChannelInvite || '',
          telegramAuthEnabled: Boolean(r.telegramAuthEnabled),
        });
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    apiFetch<{
      candles?: Array<{ close: number }>;
      markets?: Array<{
        symbol: string;
        base?: string;
        lastPrice: number;
        changePct24h: number;
        high24h?: number;
        low24h?: number;
        volume24hUsd?: number;
        fundingRate?: string;
      }>;
    }>(`/api/public/market-snapshot?symbol=${heroCoin}`)
      .then((r) => {
        if (r.candles?.length) {
          setLiveCandles(r.candles.slice(-24).map((c) => Number(c.close)).filter((n) => n > 0));
        }
        if (r.markets?.length) {
          setLiveCoins(
            r.markets.map((m) => ({
              symbol: m.symbol,
              base: m.base || m.symbol.replace(/USDT$/, ''),
              price: Number(m.lastPrice),
              changePct24h: Number(m.changePct24h || 0),
              high24h: Number(m.high24h || 0),
              low24h: Number(m.low24h || 0),
              volume24hUsd: Number(m.volume24hUsd || 0),
              funding: m.fundingRate ?? '0.0085%',
            }))
          );
        }
      })
      .catch(() => {});
  }, [heroCoin]);

  const scrollTo = (id: string) => {
    setMobileMenu(false);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSelectTickerCoin = (sym: string) => {
    setHeroCoin(sym);
    scrollTo('live-markets');
  };

  const activeCoin = liveCoins.find((c) => c.symbol === heroCoin) ?? liveCoins[0]!;
  const activeCoinLabel = coinDisplayName(activeCoin.base || activeCoin.symbol.replace(/USDT$/, ''), isFa);

  const pillars = [
    {
      id: 'simple' as const,
      badge: isFa ? 'پیشنهادی برای تازه‌کارها' : 'BEST FOR BEGINNERS',
      title: isFa ? '۱. دستیار هوشمند دلارینو (تحلیل خودکار و ساده)' : '1. Smart Dollarino AI Assistant',
      shortTitle: isFa ? 'دستیار هوشمند' : 'Smart Assistant',
      audience: isFa ? 'مناسب کسی که هیچ‌چیز از نمودار بلد نیست' : 'For total beginners who don’t read charts yet',
      icon: Bot,
      color: '#10b981',
      desc: isFa
        ? 'مثل یک همکار باهوش، به جای شما قیمت‌ها را بررسی می‌کند. در شروع خاموش است تا فقط وقتی خودتان اجازه دادید کار کند و همیشه از قبل حد سود و حد ضرر می‌گذارد تا جلوی ضرر بزرگ گرفته شود.'
        : 'Watches market prices 24/7 for you. Starts OFF until you switch it on, and automatically sets profit targets and safety stop-loss on every position.',
      bullets: isFa
        ? [
            'تا خودت دکمه «شروع» را نزنی حتی یک معامله هم باز نمی‌کند',
            'همیشه قبل از ورود مشخص می‌کند کجا با سود خارج شود و کجا جلوی ضرر را بگیرد',
            'می‌توانی اول با پول تمرینی رایگان ببینی دقیقاً چطور کار می‌کند',
          ]
        : [
            'Never trades until you intentionally turn it on',
            'Sets clear profit goals and automatic loss-protection limits on every entry',
            'Test every move with free practice money first before using real funds',
          ],
    },
    {
      id: 'myai' as const,
      badge: isFa ? 'توضیح به زبان خودت' : 'ASK IN PLAIN WORDS',
      title: isFa ? '۲. دستیار شخصی (با حرف زدن یا عکس یادش بده)' : '2. Your Personal AI Helper',
      shortTitle: isFa ? 'دستیار شخصی من' : 'My Own AI',
      audience: isFa ? 'مناسب کسی که می‌خواهد ایده‌های خودش را بسازد' : 'For users who want to guide AI in plain language',
      icon: Brain,
      color: '#1652f0',
      desc: isFa
        ? 'بدون بلد بودن برنامه‌نویسی، به فارسی ساده به آن بگو چطور معامله کند یا حتی عکس یک نمودار را بفرست تا برایت توضیح بدهد الان وقت خرید است یا صبر کردن.'
        : 'Tell it what to watch in plain English or Persian — or upload a chart screenshot — and it explains the trend and sets up structured trade plans for you.',
      bullets: isFa
        ? [
            'هر سوالی درباره ارزها داری به زبان ساده بپرس یا عکس نمودار بفرست',
            'قوانین خودت را برایش بنویس تا فقط طبق نظر خودت عمل کند',
            'گزارش‌های لحظه‌ای به تلگرام یا داخل سایت برایت ارسال می‌شود',
          ]
        : [
            'Ask plain questions or upload chart screenshots for instant explanations',
            'Set your own rules in everyday words — no coding required',
            'Receive clear updates directly in the app or Telegram',
          ],
    },
    {
      id: 'copy' as const,
      badge: isFa ? 'دنبال کردن افراد حرفه‌ای' : 'FOLLOW EXPERIENCED TRADERS',
      title: isFa ? '۳. کپی از تریدرهای موفق (خودکار ولی با سقف امن)' : '3. Copy Experienced Traders Automatically',
      shortTitle: isFa ? 'کپی از حرفه‌ای‌ها' : 'Copy Traders',
      audience: isFa ? 'مناسب کسی که می‌خواهد کنار حرفه‌ای‌ها یاد بگیرد' : 'For users who prefer mirroring vetted traders',
      icon: Trophy,
      color: '#f59e0b',
      desc: isFa
        ? 'به جای حدس زدن، تریدرهای تاییدشده را می‌بینی، سابقه واقعی و امتیاز ریسک‌شان را چک می‌کنی و فقط مبلغ مشخصی برای کپی کردن می‌گذاری تا هیچ‌وقت بیشتر از سقف دلخواهت ریسک نکنی.'
        : 'Browse verified traders, check their real history and risk score, and set a fixed budget box so you never risk more than you choose.',
      bullets: isFa
        ? [
            'سابقه سود و ضرر و امتیاز ریسک هر تریدر قبل از انتخاب کاملاً مشخص است',
            'می‌توانی سقف پول و سقف ضرر روزانه مشخص کنی تا کاملاً امن بماند',
            'ارزهای مشکوک و تقلبی به صورت خودکار فیلتر و رد می‌شوند',
          ]
        : [
            'View transparent past performance and risk level before following anyone',
            'Set strict isolated budget and daily stop limits per trader',
            'Automatic scam-token protection blocks suspicious coins',
          ],
    },
    {
      id: 'sniper' as const,
      badge: isFa ? 'پیدا کردن ارزهای تازه' : 'SPOT FRESH OPPORTUNITIES',
      title: isFa ? '۴. یابنده ارزهای جدید (با سپر ضدکلاهبرداری)' : '4. New Coin Finder with Scam Shield',
      shortTitle: isFa ? 'شکار ارزهای تازه' : 'New Coin Finder',
      audience: isFa ? 'مناسب کسانی که دنبال فرصت‌های جدید با فیلتر امن هستند' : 'For finding trending tokens while filtering scams',
      icon: Flame,
      color: '#f97316',
      desc: isFa
        ? 'ارزهایی که تازه وارد بازار می‌شوند و تقاضای بالا دارند را زیر نظر می‌گیرد؛ ولی قبل از هر کاری قراردادش را چک می‌کند تا تقلبی، قفل‌نشده یا کلاهبرداری نباشد.'
        : 'Watches newly launched trending coins and automatically runs multi-source safety checks to filter out scam contracts or fake tokens before acting.',
      bullets: isFa
        ? [
            'بررسی خودکار کلاهبرداری (تایید امنیت ۰ تا ۹۵ قبل از خرید)',
            'جلوگیری از خرید ارزهایی که اجازه فروش ندارند یا خیلی کم‌حجم هستند',
            'ارسال هشدار سریع به تلگرام و پنل وب قبل از هر تصمیم',
          ]
        : [
            'Checks token safety (0–95 score) before touching new coins',
            'Blocks tokens with sell traps or dangerously low liquidity',
            'Instant alerts straight to web and Telegram',
          ],
    },
    {
      id: 'ide' as const,
      badge: isFa ? 'برای وقتی حرفه‌ای‌تر شدی' : 'GROW WHEN READY',
      title: isFa ? '۵. اتاق ابزار و نمودار پیشرفته (وقتی راه افتادی)' : '5. Pro Charts & Custom Strategy Lab',
      shortTitle: isFa ? 'نمودار و ابزار پیشرفته' : 'Pro Charts & Lab',
      audience: isFa ? 'مناسب وقتی که چند هفته تمرین کردی و ابزار کامل‌تر می‌خواهی' : 'For when you’ve practiced and want full control',
      icon: Code2,
      color: '#8b5cf6',
      desc: isFa
        ? 'اگر بعدها خواستی مثل تریدرهای حرفه‌ای خودت نمودار بکشی، استراتژی آماده اجرا کنی یا حتی کد خودت (Pine Script / Python) را روی داده‌های واقعی امتحان کنی، همه‌چیز همین‌جا آماده است.'
        : 'When you’re ready to level up, explore full TradingView charts, ready-made strategies, and Pine Script / Python backtesting on live market candles.',
      bullets: isFa
        ? [
            'چند استراتژی آماده و تست‌شده که فقط با یک کلیک تست ۷ یا ۳۰ روزه می‌گیرند',
            'نمایش دقیق نقطه خرید، حد سود و حد ضرر روی نمودار زنده',
            'قابل استفاده هم برای معامله دستی ساده و هم خودکار ۲۴ ساعته',
          ]
        : [
            'Ready-made tested strategies you can preview with 1 click',
            'Visual entry, profit target & safety lines directly on live charts',
            'Works for both simple manual trades and 24/7 automation',
          ],
    },
  ];

  const selectedPillar = pillars.find((p) => p.id === activePillar) ?? pillars[0]!;

  return (
    <div dir={isFa ? 'rtl' : 'ltr'} className="min-h-screen app-shell relative overflow-x-clip pb-16 sm:pb-0">
      {/* Subtle Clean Background Grid */}
      <div className="pointer-events-none fixed inset-x-0 top-0 h-[560px] z-0 overflow-hidden">
        <div
          className={`absolute inset-0 ${look === 'paper' ? 'opacity-15' : 'opacity-20'}`}
          style={{
            backgroundImage: 'radial-gradient(color-mix(in srgb, var(--text) 12%, transparent) 1px, transparent 1px)',
            backgroundSize: '28px 28px',
            maskImage: 'linear-gradient(to bottom, #000 10%, transparent 90%)',
          }}
        />
      </div>

      {/* Sticky Floating Pill Navbar — Simple, Uncluttered Links */}
      <header className="sticky top-0 z-40 px-2.5 sm:px-5 pt-2.5 sm:pt-3">
        <div
          className="mx-auto max-w-7xl panel rounded-full px-3 sm:px-4 py-2 flex items-center gap-1.5 shadow-xl lg:backdrop-blur-2xl"
          style={{ background: 'color-mix(in srgb, var(--panel) 92%, transparent)' }}
        >
          <button type="button" onClick={() => scrollTo('top')} className="flex items-center gap-2 shrink-0 min-w-0">
            <DollarinoBrandMark size={36} glow />
            <span className="leading-none text-start">
              <span dir="ltr" className="block font-display font-black text-sm sm:text-base text-main">
                Dollarino<span style={{ color: 'var(--gold)' }}>.</span>
              </span>
              <span className="hidden xl:block text-[10px] font-bold text-dim">
                {isFa ? 'ترید هوشمند و ساده برای همه' : 'Simple & Safe Crypto Assistant'}
              </span>
            </span>
          </button>

          <nav className="hidden lg:flex items-center gap-1 mx-auto text-[11.5px] font-bold text-dim">
            {[
              ['crypto-101', isFa ? 'ارز دیجیتال چیه؟' : 'Crypto in 1 Min'],
              ['how-it-works', isFa ? '۳ قدم شروع' : 'How It Works'],
              ['pillars', isFa ? 'ابزارهای کمک‌یار' : 'Tools'],
              ['pricing', isFa ? 'هزینه و امنیت' : 'Cost & Safety'],
              ['digital-proof', isFa ? 'نتایج واقعی' : 'Real Results'],
              ['faq', isFa ? 'سوالات ساده' : 'FAQ'],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => scrollTo(id!)}
                className="px-2.5 py-1.5 rounded-full hover:text-main hover:bg-[var(--soft)] transition whitespace-nowrap"
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="ms-auto flex items-center gap-1 shrink-0">
            {onOpenSupport && (
              <button
                type="button"
                onClick={onOpenSupport}
                title={isFa ? 'پشتیبانی و راهنما' : 'Support'}
                className="hidden md:inline-flex items-center gap-1 h-8 px-2.5 rounded-full btn-ghost text-[11px] font-bold"
              >
                <Headphones className="w-3.5 h-3.5 text-jade" />
                <span className="hidden xl:inline">{isFa ? 'پشتیبانی' : 'Help'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setLang(isFa ? 'en' : 'fa')}
              className="hidden sm:inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1.5 rounded-full btn-ghost"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>{isFa ? 'EN' : 'فارسی'}</span>
            </button>
            <button
              type="button"
              onClick={onToggleDaylight}
              title={isFa ? 'تغییر حالت روز و شب' : 'Day / Night'}
              className="inline-flex items-center justify-center h-8 w-8 sm:h-8 sm:w-auto sm:px-2.5 gap-1 rounded-full btn-ghost text-[11px] font-bold"
            >
              {look === 'paper' ? (
                <>
                  <Moon className="h-3.5 w-3.5 text-[var(--gold)]" />
                  <span className="hidden xl:inline">{isFa ? 'شب' : 'Night'}</span>
                </>
              ) : (
                <>
                  <Sun className="h-3.5 w-3.5 text-[#f59e0b]" />
                  <span className="hidden xl:inline">{isFa ? 'روز' : 'Day'}</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => onGoAuth('login')}
              className="hidden sm:inline-flex btn-ghost px-3 py-1.5 rounded-full text-[11px] font-bold"
            >
              {isFa ? 'ورود' : 'Sign In'}
            </button>
            <button
              type="button"
              onClick={() => onGoAuth('register')}
              className="btn-gold inline-flex items-center gap-1 text-[11px] font-black px-3.5 sm:px-4 py-2 rounded-full shrink-0"
            >
              <span className="sm:hidden">{isFa ? 'شروع' : 'Start'}</span>
              <span className="hidden sm:inline">{isFa ? 'شروع رایگان' : 'Start Free'}</span>
              <ArrowLeft className={`h-3.5 w-3.5 ${isFa ? '' : 'rotate-180'}`} />
            </button>
            <button
              type="button"
              onClick={() => setMobileMenu((v) => !v)}
              className="lg:hidden h-8 w-8 grid place-items-center rounded-full btn-ghost"
              aria-label="Menu"
            >
              {mobileMenu ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {mobileMenu && (
          <div className="panel rounded-3xl mt-2 p-3 lg:hidden max-w-6xl mx-auto space-y-1.5">
            <div className="flex items-center justify-between px-2 pb-1.5 border-b hairline sm:hidden">
              <span className="text-[11px] font-bold text-dim">{isFa ? 'زبان صفحه' : 'Language'}</span>
              <button
                type="button"
                onClick={() => setLang(isFa ? 'en' : 'fa')}
                className="inline-flex items-center gap-1 text-[11px] font-bold px-3 py-1 rounded-full btn-ghost"
              >
                <Globe className="h-3.5 w-3.5" />
                <span>{isFa ? 'English' : 'فارسی'}</span>
              </button>
            </div>
            {[
              ['crypto-101', isFa ? 'ارز دیجیتال و ترید به زبان ساده' : 'What Is Crypto & Trading?'],
              ['how-it-works', isFa ? '۳ قدم ساده برای شروع' : 'Start in 3 Easy Steps'],
              ['pillars', isFa ? '۵ روش معامله (مبتدی تا حرفه‌ای)' : '5 Ways Dollarino Helps'],
              ['pricing', isFa ? 'هزینه، حساب آزمایشی و امنیت' : 'Pricing & Wallet Safety'],
              ['digital-proof', isFa ? 'نتایج واقعی و استعلام قبل ثبت‌نام' : 'Real Results & Public Audit'],
              ['trust-founder', isFa ? 'معرفی سازنده و ضمانت‌ها' : 'Creator & Safety Guarantees'],
              ['faq', isFa ? 'سوالات رایج تازه‌کارها' : 'Beginner FAQ'],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => scrollTo(id!)}
                className="block w-full text-start px-4 py-2.5 rounded-2xl text-xs font-bold hover:bg-[var(--soft)]"
              >
                {label}
              </button>
            ))}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setMobileMenu(false);
                  onGoAuth('login');
                }}
                className="btn-ghost py-2.5 rounded-2xl font-bold text-xs"
              >
                {isFa ? 'قبلاً حساب دارم (ورود)' : 'Sign In'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenu(false);
                  onGoAuth('register');
                }}
                className="btn-gold py-2.5 rounded-2xl font-black text-xs"
              >
                {isFa ? 'شروع رایگان (دمو)' : 'Start Free Demo'}
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Live Top Ticker Bar */}
      <LiveTickerBar
        items={liveCoins}
        selectedSymbol={heroCoin}
        onSelectCoin={handleSelectTickerCoin}
        className="relative z-10 mt-3 border-y hairline bg-[color:color-mix(in_srgb,var(--panel)_75%,transparent)] backdrop-blur-md"
      />

      {/* Main Content */}
      <main id="top" className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 space-y-14 sm:space-y-18 py-7 sm:py-11">
        {/* 1. BEGINNER-FIRST HERO SECTION */}
        <section className="relative rounded-[34px] panel p-6 sm:p-9 lg:p-10 border hairline overflow-hidden">
          <img
            src="/logo-hd.webp"
            alt=""
            aria-hidden="true"
            className="pointer-events-none select-none absolute -top-12 end-[-60px] w-[360px] h-[360px] sm:w-[440px] sm:h-[440px] object-contain opacity-[0.05]"
          />

          <div className="relative z-10 grid grid-cols-1 lg:grid-cols-[1.06fr_0.94fr] gap-8 xl:gap-10 items-center">
            <div className="text-center lg:text-start reveal-up space-y-5">
              {/* Friendly Zero-Jargon Welcome Pill */}
              <div className="flex flex-wrap items-center justify-center lg:justify-start gap-2.5">
                <div className="inline-flex items-center gap-2.5 surface-soft rounded-2xl px-3.5 py-2 border hairline shadow-sm">
                  <DollarinoBrandMark size={38} glow />
                  <div className="text-start">
                    <span className="text-[11px] font-black text-[var(--gold)] block">
                      {isFa ? 'پلتفرم هوشمند دلارینو' : 'DOLLARINO SMART PLATFORM'}
                    </span>
                    <span className="text-xs font-bold text-main">
                      {isFa ? 'ساخته‌شده برای همه؛ حتی اگر هیچ‌چیز بلد نیستی' : 'Built for Everyone — Even Total Beginners'}
                    </span>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/15 text-[#059669] dark:text-[#34D399] text-[11px] font-black">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>{isFa ? 'شروع با پول تمرینی رایگان (بدون ریسک)' : 'Risk-Free Practice Mode Included'}</span>
                </span>
              </div>

              <h1 className="font-display font-bold tracking-tight leading-[1.38] text-[clamp(24px,3.6vw,38px)] text-main">
                {isFa ? (
                  <>
                    ترید ارز دیجیتال به زبان ساده
                    <br />
                    <span style={{ color: 'var(--gold)' }}>اول رایگان تمرین کن،</span>
                    <br />
                    بعد با <span className="mark-lime inline-block">دستیار هوشمند</span>{' '}
                    <span className="whitespace-nowrap">پیش برو</span>
                  </>
                ) : (
                  <>
                    Crypto Trading Made <span className="mark-lime">Simple</span>
                    <br />
                    <span style={{ color: 'var(--gold)' }}>Practice Free First,</span>
                    <br />
                    Trade Safely With AI Help
                  </>
                )}
              </h1>

              <p className="text-sm sm:text-[15.5px] leading-[1.9] text-dim max-w-xl mx-auto lg:mx-0">
                {isFa ? (
                  <>
                    نیازی نیست نمودارهای پیچیده بلد باشی یا شبانه‌روز پای گوشی بشینی. در دلارینو اول با{' '}
                    <strong className="text-main">۱۰,۰۰۰ دلار پول آزمایشی رایگان</strong> همه‌چیز را شبیه یک بازی یاد می‌گیری. هر وقت هم آماده شدی، پول واقعی همیشه در{' '}
                    <strong className="text-main">کیف‌پول شخصی خودت (Trust Wallet)</strong> می‌ماند و دست هیچ‌کس نمی‌افتد.
                  </>
                ) : (
                  'No complicated charts or prior knowledge needed. Start with $10,000 in free practice money to see how trading works with zero risk. When you feel ready, your real funds always stay inside your own personal Trust Wallet — never held by us.'
                )}
              </p>

              {/* 3 Clear Everyday Reassurances */}
              <div className="flex flex-wrap items-center justify-center lg:justify-start gap-2 pt-0.5">
                {[
                  { icon: Sparkles, color: '#059669', label: isFa ? '۱۰,۰۰۰ دلار پول تمرینی رایگان' : '$10,000 Free Practice Balance' },
                  { icon: Lock, color: '#1652f0', label: isFa ? 'پولت پیش خودت می‌ماند (بدون واریز به ما)' : 'Your Money Stays in Your Own Wallet' },
                  { icon: PowerOff, color: '#f59e0b', label: isFa ? 'اشتراک ندارد · ۳ معامله سودده اول رایگان' : '$0 Subscription · First 3 Wins Free' },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <span
                      key={item.label}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full surface-soft border hairline text-[11px] font-bold text-main"
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" style={{ color: item.color }} />
                      <span>{item.label}</span>
                    </span>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-center lg:justify-start gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => onGoAuth('register')}
                  className="btn-lime inline-flex items-center gap-2 font-black px-6 py-3.5 rounded-2xl text-sm shadow-lg"
                >
                  <Zap className="h-[18px] w-[18px]" />
                  <span>{isFa ? 'شروع رایگان با پول آزمایشی' : 'Start Free With Practice Money'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onGoAuth('login')}
                  className="btn-gold inline-flex items-center gap-2 font-black px-5 py-3.5 rounded-2xl text-sm"
                >
                  <span>{isFa ? 'ورود به حساب قبلی' : 'Sign In'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => scrollTo('crypto-101')}
                  className="btn-ghost inline-flex items-center gap-1.5 font-bold px-4 py-3.5 rounded-2xl text-xs sm:text-sm"
                >
                  <HelpCircle className="h-4 w-4 text-jade" />
                  <span>{isFa ? 'ارز دیجیتال یعنی چی؟' : 'What Is Crypto?'}</span>
                </button>
              </div>
            </div>

            {/* Right Column: Live Market Preview + 4 Beginner-Friendly Helpers */}
            <div className="surface-soft rounded-[28px] p-4 sm:p-5 border hairline space-y-4 shadow-xl">
              <div className="relative rounded-2xl overflow-hidden border hairline h-40 sm:h-44">
                <img
                  src="/images/landing-supercharts-pine.webp"
                  alt="Dollarino Live Trading Assistant & Chart"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#060d1f] via-[#060d1f]/75 to-[#060d1f]/15 flex items-end justify-between p-3.5 gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <img src="/logo-sm.webp" alt="" className="w-7 h-7 object-contain shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[10px] font-black text-[var(--gold)]">
                        {isFa ? 'نمای واقعی داخل برنامه' : 'INSIDE YOUR WORKSPACE'}
                      </p>
                      <p className="text-xs font-bold text-white leading-snug">
                        {isFa
                          ? 'دستیار هوشمند جای دقیق خرید، حد سود و حد ضرر را روی نمودار می‌گذارد'
                          : 'Smart assistant marks entry, profit goal & safety stop directly on the chart'}
                      </p>
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-emerald-500/25 text-emerald-300 text-[10px] font-black shrink-0">
                    {isFa ? 'زنده ۲۴/۷' : '24/7 LIVE'}
                  </span>
                </div>
              </div>

              <div className="ios-wallet-card rounded-[22px] p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <CoinIcon symbol={activeCoin.symbol} size={32} />
                    <div>
                      <p className="font-display font-bold text-sm">
                        {activeCoinLabel} <span dir="ltr" className="text-[11px] opacity-75">({activeCoin.base || activeCoin.symbol.replace(/USDT$/, '')})</span>
                      </p>
                      <p className="text-[10.5px] text-white/75">
                        {isFa ? 'قیمت زنده در جهان همین الان' : 'Live world market price right now'}
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-1">
                    {(['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'TONUSDT'] as const).map((sym) => (
                      <button
                        key={sym}
                        type="button"
                        onClick={() => setHeroCoin(sym)}
                        className={`px-2 py-1 rounded-lg text-[10px] font-black transition ${
                          heroCoin === sym ? 'bg-white !text-slate-950 shadow-sm' : 'bg-white/10 text-white/80 hover:bg-white/20'
                        }`}
                      >
                        {sym.replace('USDT', '')}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-end justify-between gap-3">
                  <div>
                    <p dir="ltr" className="font-num font-black text-2xl">{fmtUsdPrice(activeCoin.price)}</p>
                    <p className="text-[11px] text-white/85">
                      {isFa && activeCoin.price > 0
                        ? `حدود ${formatTomanEq(activeCoin.price, iranIrt)} تومان`
                        : `${activeCoin.changePct24h >= 0 ? '+' : ''}${activeCoin.changePct24h.toFixed(2)}% in 24h`}
                    </p>
                  </div>
                  {liveCandles.length > 4 && (
                    <div className="w-36 h-14">
                      <Sparkline
                        values={liveCandles}
                        color={activeCoin.changePct24h >= 0 ? '#10d9a3' : '#f43f5e'}
                        height={54}
                      />
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                {[
                  {
                    pillar: 'simple' as const,
                    icon: Bot,
                    color: '#10b981',
                    title: isFa ? 'تمرین و ترید با هوش مصنوعی' : 'Practice & Trade with AI',
                    sub: isFa ? 'با پول مجازی رایگان شروع کن' : 'Start with free practice money',
                  },
                  {
                    pillar: 'myai' as const,
                    icon: Brain,
                    color: '#1652f0',
                    title: isFa ? 'سوال و عکس از نمودار' : 'Ask AI or Send Chart Photo',
                    sub: isFa ? 'توضیح ساده به فارسی و انگلیسی' : 'Plain answers in seconds',
                  },
                  {
                    pillar: 'copy' as const,
                    icon: Trophy,
                    color: '#f59e0b',
                    title: isFa ? 'کپی از افراد حرفه‌ای' : 'Copy Pro Traders',
                    sub: isFa ? 'کار حرفه‌ای‌ها را خودکار تکرار کن' : 'Mirror experienced strategies',
                  },
                  {
                    pillar: 'sniper' as const,
                    icon: ShieldCheck,
                    color: '#f97316',
                    title: isFa ? 'تشخیص ارز تقلبی' : 'Scam Coin Shield',
                    sub: isFa ? 'بررسی امنیت قبل از هر خرید' : 'Checks safety before buying',
                  },
                ].map((tile) => {
                  const Icon = tile.icon;
                  return (
                    <button
                      key={tile.title}
                      type="button"
                      onClick={() => {
                        setActivePillar(tile.pillar);
                        scrollTo('pillars');
                      }}
                      className="panel hover:border-[var(--gold)] border border-transparent rounded-xl p-2.5 text-start transition space-y-0.5"
                    >
                      <div className="flex items-center gap-1.5 font-black text-main">
                        <Icon className="w-3.5 h-3.5 shrink-0" style={{ color: tile.color }} />
                        <span className="truncate">{tile.title}</span>
                      </div>
                      <p className="text-[10px] text-dim truncate">{tile.sub}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* 2. CRYPTO & TRADING FOR COMPLETE BEGINNERS (AGE 10+ FRIENDLY) */}
        <section id="crypto-101" className="space-y-6">
          <div className="text-center max-w-3xl mx-auto space-y-2.5">
            <span className="inline-flex items-center gap-1.5 badge-signal px-3.5 py-1 rounded-full text-[11px] font-black">
              <BookOpen className="w-3.5 h-3.5 text-jade" />
              <span>{isFa ? 'راهنمای ۱ دقیقه‌ای برای تازه‌کارها' : '1-MINUTE BEGINNER GUIDE'}</span>
            </span>
            <h2 className="font-display font-bold text-2xl sm:text-4xl text-main">
              {isFa ? 'اصلاً ارز دیجیتال و ترید یعنی چی؟ (به زبان کاملاً ساده)' : 'What Are Crypto & Trading? Explained in 60 Seconds'}
            </h2>
            <p className="text-xs sm:text-sm text-dim leading-relaxed">
              {isFa
                ? 'حتی اگر تا امروز هیچ‌وقت ارز دیجیتال نخریده‌اید یا فقط اسمش را شنیده‌اید، این ۳ کارت ساده کل ماجرا را برایتان روشن می‌کند:'
                : 'Even if you have never bought a digital coin in your life, these 3 simple everyday examples explain everything:'}
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-4 text-xs">
            {[
              {
                icon: Coins,
                color: '#f59e0b',
                badge: isFa ? '۱. ارز دیجیتال چیه؟' : '1. WHAT IS CRYPTO?',
                title: isFa ? 'مثل طلا یا دلار، ولی اینترنتی' : 'Like Digital Gold or Online Money',
                desc: isFa
                  ? 'ارز دیجیتال (مثل بیت‌کوین) یک پول اینترنتی است که روی موبایل نگه داشته می‌شود. هیچ بانکی وسط نیست و قیمتش شبانه‌روز در کل دنیا به خاطر خرید و فروش مردم تغییر می‌کند.'
                  : 'Cryptocurrency (like Bitcoin) is digital money held on your phone. There is no bank in the middle, and its price moves up and down 24/7 as people buy and sell globally.',
              },
              {
                icon: TrendingUp,
                color: '#1652f0',
                badge: isFa ? '۲. ترید کردن یعنی چی؟' : '2. WHAT IS TRADING?',
                title: isFa ? 'ارزان بخر، گران بفروش — ولی کار سختیه!' : 'Buy Low, Sell Higher — Hard Alone!',
                desc: isFa
                  ? 'ترید یعنی وقتی قیمت یک ارز پایین آمد بخری و وقتی بالاتر رفت بفروشی. اما چون بازار ۲۴ ساعته بیدار است و قیمت‌ها سریع بالا و پایین می‌روند، دیدن زمان درست بدون تجربه یا ربات خیلی سخت است.'
                  : 'Trading means buying when a coin dips and selling when it rises. Doing this alone is tough because markets never sleep and prices move quickly while you work or rest.',
              },
              {
                icon: Bot,
                color: '#10b981',
                badge: isFa ? '۳. دلارینو چه کمکی می‌کنه؟' : '3. HOW DOLLARINO HELPS',
                title: isFa ? 'دستیار باهوش کنار تو + تمرین بی‌خطر' : 'Your Smart Co-Pilot + Risk-Free Practice',
                desc: isFa
                  ? 'دلارینو جای تو ۲۴ ساعته بازار را نگاه می‌کند و با قانون‌های ایمن معامله می‌کند. اولش با پول تمرینی رایگان یاد می‌گیری؛ بعد اگر خواستی، پول واقعی همیشه داخل کیف‌پول شخصی خودت می‌ماند.'
                  : 'Dollarino watches prices 24/7 and uses strict safety limits. You learn first with free fake demo money — and if you go live later, your money always stays inside your own Trust Wallet.',
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div key={card.badge} className="panel panel-hover rounded-[26px] p-5 sm:p-6 space-y-3 border hairline">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="w-11 h-11 rounded-2xl grid place-items-center shrink-0"
                      style={{ background: `color-mix(in srgb, ${card.color} 16%, transparent)`, color: card.color }}
                    >
                      <Icon className="w-5 h-5" />
                    </span>
                    <span className="text-[10px] font-black text-[var(--gold)]">{card.badge}</span>
                  </div>
                  <h3 className="font-display font-bold text-base sm:text-lg text-main">{card.title}</h3>
                  <p className="text-dim leading-[1.8] text-xs">{card.desc}</p>
                </div>
              );
            })}
          </div>

          {/* 4-Word Mini Glossary */}
          <div className="panel rounded-[26px] p-4 sm:p-5 border hairline space-y-3">
            <p className="text-xs font-black text-main flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--gold)] shrink-0" />
              <span>{isFa ? '۴ کلمه‌ای که همین الان باید بلد باشی (خیلی ساده):' : '4 Simple Words You’ll See Everywhere Here:'}</span>
            </p>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              {(isFa
                ? [
                    ['بیت‌کوین و تتر (USDT)', 'بیت‌کوین معروف‌ترین ارز دیجیتال است؛ تتر مثل دلار دیجیتال است و قیمتش همیشه حدود ۱ دلار می‌ماند.'],
                    ['کیف‌پول (Trust Wallet)', 'مثل کیف‌پول توی جیبت، فقط در گوشی! پولت آنجاست و کلیدش فقط دست خودت است.'],
                    ['حالت آزمایشی (Demo / Paper)', '۱۰,۰۰۰ دلار پول مجازی برای تمرین است. نه پولی از تو کم می‌شود، نه سودش واقعی است؛ فقط برای یادگیری است.'],
                    ['حد ضرر (Stop Loss)', 'یک ترمز خودکار است! یعنی اگر قیمت برخلاف پیش‌بینی پایین آمد، سیستم خودش معامله را می‌بندد تا کل پولت از بین نرود.'],
                  ]
                : [
                    ['Bitcoin & Tether (USDT)', 'Bitcoin is the most famous coin; USDT is a digital dollar that stays equal to ~$1 USD.'],
                    ['Wallet (Trust Wallet)', 'Your personal digital wallet app on your phone. Only you hold its secret key.'],
                    ['Practice Mode (Demo)', '$10,000 in fake play money so you can test and learn safely without spending a cent.'],
                    ['Safety Limit (Stop Loss)', 'An automatic brake that closes a trade early if the price drops, protecting your balance.'],
                  ]
              ).map(([term, def]) => (
                <div key={term} className="surface-soft rounded-2xl p-3.5 border hairline space-y-1">
                  <p className="font-black text-main">{term}</p>
                  <p className="text-[11px] text-dim leading-relaxed">{def}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 3. HOW IT WORKS IN 3 SIMPLE STEPS */}
        <section id="how-it-works" className="panel rounded-[30px] p-6 sm:p-8 border hairline space-y-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
            <div className="space-y-1.5">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 text-[#059669] dark:text-[#34D399] text-[11px] font-black">
                <Play className="w-3.5 h-3.5" />
                <span>{isFa ? 'شروع در کمتر از ۱ دقیقه' : 'START IN UNDER 1 MINUTE'}</span>
              </span>
              <h2 className="font-display font-bold text-2xl sm:text-3xl text-main">
                {isFa ? 'از صفر تا اولین معامله تمرینی در ۳ قدم ساده' : 'From Zero to Your First Practice Trade in 3 Simple Steps'}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onGoAuth('register')}
              className="btn-emerald px-5 py-3 rounded-2xl text-xs font-black shrink-0 self-start md:self-auto"
            >
              {isFa ? 'ساخت حساب رایگان الان ←' : 'Create Free Account Now →'}
            </button>
          </div>

          <div className="grid md:grid-cols-3 gap-4 text-xs">
            {[
              {
                num: '۱',
                title: isFa ? 'یک حساب رایگان بساز (۲۰ ثانیه)' : '1. Create a Free Account (20 Seconds)',
                desc: isFa
                  ? 'فقط یک نام کاربری، ایمیل و رمز بگذار — یا با تلگرام و جیمیل وارد شو. هیچ شماره کارتی و هیچ واریزی لازم نیست.'
                  : 'Pick a username, email & password — or sign in with Google or Telegram. Zero credit card or deposit required.',
              },
              {
                num: '۲',
                title: isFa ? 'با ۱۰,۰۰۰ دلار پول مجازی بازی و تمرین کن' : '2. Practice Risk-Free With $10,000 Play Money',
                desc: isFa
                  ? 'ببین چطور دستیار هوشمند یا کپی از تریدرها عمل می‌کند. هر اشتباهی هم بکنی، یک ریال ضرر واقعی نمی‌کنی و دکمه ریست پول مجازی همیشه هست!'
                  : 'Test the smart assistant or copy trading using virtual money. Make mistakes freely and reset your demo anytime.',
              },
              {
                num: '۳',
                title: isFa ? 'وقتی آماده بودی، کیف‌پول خودت را وصل کن' : '3. Connect Your Own Wallet Only When Ready',
                desc: isFa
                  ? 'هر وقت خودت حس کردی آماده معامله واقعی هستی (حتی با ۱۰ دلار)، Trust Wallet شخصی‌ات را وصل کن. ۳ معامله سودده اول رایگان است و بعدش فقط ۳٪ از سود.'
                  : 'Whenever you feel ready for real trading (even from $10), connect your personal Trust Wallet. First 3 wins are 0% fee!',
              },
            ].map((s) => (
              <div key={s.num} className="surface-soft rounded-[24px] p-5 border hairline space-y-2.5">
                <span className="w-9 h-9 rounded-2xl btn-gold grid place-items-center text-sm font-black">{s.num}</span>
                <h3 className="font-display font-bold text-base text-main">{s.title}</h3>
                <p className="text-dim leading-relaxed">{s.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 4. WHY USERS FEEL SAFE — 6 CLEAR CAPABILITY CARDS */}
        <section id="capabilities" className="space-y-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <span className="inline-flex items-center gap-1.5 badge-signal px-3.5 py-1 rounded-full text-[11px] font-black">
                <Sparkles className="w-3.5 h-3.5 text-jade" />
                <span>{isFa ? 'امکانات کامل ولی ساده' : 'EVERYTHING YOU NEED, KEPT SIMPLE'}</span>
              </span>
              <h2 className="font-display font-bold text-2xl sm:text-4xl text-main">
                {isFa ? 'چرا دلارینو کار را برای مبتدی‌ها راحت و امن کرده؟' : 'Why Dollarino Is Easy & Safe for Everyday Users'}
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-dim max-w-md leading-relaxed">
              {isFa
                ? 'به جای صفحه‌های ترسناک و اعداد گیج‌کننده، همه‌چیز با دکمه‌های واضح و توضیح فارسی ساده آماده شده و ماهانه هم هیچ پولی نمی‌گیرد.'
                : 'Clean buttons, simple explanations, zero monthly subscription, and built-in safety guards on every trade.'}
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            {[
              {
                icon: PowerOff,
                badge: isFa ? 'ایمنی کامل در شروع' : 'SAFE BY DEFAULT',
                color: '#f59e0b',
                title: isFa ? 'ربات‌ها بدون اجازه تو کار نمی‌کنند' : 'Everything Starts OFF Until You Say Go',
                desc: isFa
                  ? 'برخلاف ربات‌هایی که ناگهان کل پول را معامله می‌کنند، در دلارینو تمام موتورها در شروع خاموش هستند و روی هر کدام یک علامت راهنمای ساده (؟) گذاشته شده است.'
                  : 'Nothing runs behind your back. All 5 assistants start switched OFF, and each one has a simple built-in guide telling you what it does.',
              },
              {
                icon: Wallet,
                badge: isFa ? 'پولت دست خودت است' : 'YOUR WALLET ONLY',
                color: '#059669',
                title: isFa ? 'واریز پول به حساب شرکت نداریم' : 'We Never Hold Your Real Money',
                desc: isFa
                  ? 'در حالت واقعی، پول توی اپلیکیشن Trust Wallet گوشی خودت می‌ماند؛ هیچ‌کس جز خودت امکان برداشت یا انتقال به حساب دیگر را ندارد.'
                  : 'For live trading, funds stay inside your own Trust Wallet app. Nobody else can ever withdraw your funds.',
              },
              {
                icon: Bot,
                badge: isFa ? 'همه‌فن‌حریف ولی ساده' : 'AI HELPER 24/7',
                color: '#1652f0',
                title: isFa ? 'چت با هوش مصنوعی + تحلیل عکس نمودار' : 'Ask AI Questions or Send Chart Screenshots',
                desc: isFa
                  ? 'هر سوالی داشتی به فارسی ساده بپرس یا عکس هر نموداری را بفرست؛ بهت می‌گوید وضعیت الان بازار چیست و اگر بخواهی چطور با حد ضرر وارد شوی.'
                  : 'Chat in everyday language or drop a chart picture to get a plain breakdown of trend, entry zone, and safety stop.',
              },
              {
                icon: ShieldAlert,
                badge: isFa ? 'ضدکلاهبرداری خودکار' : 'SCAM PROTECTION',
                color: '#f97316',
                title: isFa ? 'بررسی امنیت ارزها قبل از خرید' : 'Automatic Fake-Coin & Scam Shield',
                desc: isFa
                  ? 'خیلی از کلاهبردارها ارزهایی می‌سازند که فقط می‌شود خرید ولی نمی‌شود فروخت! دلارینو قبل از ورود قرارداد ارز را اسکن می‌کند تا گیر نیفتی.'
                  : 'Scam tokens often block selling after you buy. Dollarino scans coin contracts automatically before allowing trades.',
              },
              {
                icon: Send,
                badge: isFa ? 'تلگرام + سایت یکپارچه' : 'TELEGRAM + WEB SYNC',
                color: '#0ea5e9',
                title: isFa ? 'مدیریت کامل حتی از داخل تلگرام' : 'Control Everything Right From Telegram',
                desc: isFa
                  ? 'لازم نیست همیشه داخل سایت باشی؛ داخل ربات تلگرام دلارینو هم می‌توانی ربات را روشن و خاموش کنی، موجودی ببینی و اخبار مهم را دریافت کنی.'
                  : 'Toggle bots, view open trades, ask AI, and get clean alerts directly inside our official Telegram bot.',
              },
              {
                icon: PanelRight,
                badge: isFa ? 'اکستنشن + کارنامه شفاف' : 'EXTENSION + REPORTS',
                color: '#8b5cf6',
                title: isFa ? 'افزونه مرورگر + خروجی گزارش اکسل و کارت سود' : 'Browser Panel + Excel Reports & PnL Cards',
                desc: isFa
                  ? 'تمام سود و ضررها در صفحه گزارش مالی به شکل جدول ساده و قابل دانلود (CSV) ثبت می‌شود و برای سودهایت هم می‌توانی کارت تصویری قابل استعلام بگیری.'
                  : 'Track every profit and fee in one simple Report tab with Excel CSV export and verifiable result cards.',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="panel panel-hover rounded-[26px] p-5 space-y-3 border hairline">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="w-10 h-10 rounded-2xl grid place-items-center shrink-0"
                      style={{ background: `color-mix(in srgb, ${item.color} 16%, transparent)`, color: item.color }}
                    >
                      <Icon className="w-5 h-5" />
                    </span>
                    <span className="text-[10px] font-black text-dim">{item.badge}</span>
                  </div>
                  <h3 className="font-display font-bold text-base text-main leading-snug">{item.title}</h3>
                  <p className="text-dim leading-relaxed text-[11.5px]">{item.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Promo Banners */}
        <section className="reveal-up">
          <PromoBannerCarousel lang={lang} placement="LANDING" onGuestAction={() => onGoAuth('register')} />
        </section>

        {/* 5. INTERACTIVE 5-METHOD SHOWCASE */}
        <section id="pillars" className="space-y-6">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <span className="inline-flex items-center gap-1.5 badge-signal px-3.5 py-1 rounded-full text-[11px] font-black">
              <Sparkles className="w-3.5 h-3.5 text-jade" />
              <span>{isFa ? 'انتخاب روش دلخواه شما' : 'CHOOSE YOUR COMFORT LEVEL'}</span>
            </span>
            <h2 className="font-display font-bold text-2xl sm:text-4xl text-main">
              {isFa ? '۵ روشی که دلارینو می‌تواند کمکت کند' : '5 Simple Ways Dollarino Helps You Trade'}
            </h2>
            <p className="text-xs sm:text-sm text-dim">
              {isFa
                ? 'روی هر گزینه بزن تا توضیح ساده‌اش را ببینی؛ تازه‌کارها معمولاً با گزینه اول (دستیار هوشمند) یا سوم (کپی‌ترید) شروع می‌کنند.'
                : 'Tap any option to see how it works. Total beginners usually start with #1 (Smart Assistant) or #3 (Copy Traders).'}
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            {pillars.map((p) => {
              const Icon = p.icon;
              const active = activePillar === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setActivePillar(p.id)}
                  className={`rounded-2xl p-3 text-start transition flex items-center gap-2.5 border ${
                    active ? 'btn-gold border-transparent shadow-lg' : 'panel border-transparent hover:border-[var(--line-strong)] text-main'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" style={{ color: active ? '#fff' : p.color }} />
                  <div className="min-w-0">
                    <p className="text-[11.5px] font-black truncate">{p.shortTitle}</p>
                    <p className={`text-[9.5px] truncate ${active ? 'text-white/85' : 'text-dim'}`}>{p.badge}</p>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="panel glow-card-anim rounded-[30px] p-6 sm:p-8 grid md:grid-cols-[1.15fr_0.85fr] gap-6 items-center">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 badge-signal px-3 py-1 rounded-full text-[11px] font-black">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{selectedPillar.badge}</span>
                </span>
                <span className="text-[11px] font-bold text-jade">{selectedPillar.audience}</span>
              </div>
              <h3 className="font-display font-bold text-xl sm:text-3xl text-main">{selectedPillar.title}</h3>
              <p className="text-xs sm:text-sm text-dim leading-relaxed">{selectedPillar.desc}</p>
              <ul className="space-y-2 text-xs text-sub">
                {selectedPillar.bullets.map((b) => (
                  <li key={b} className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-jade shrink-0" />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
              <div className="pt-2 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => onGoAuth('register')}
                  className="btn-emerald px-5 py-3 rounded-2xl text-xs font-black"
                >
                  {isFa ? 'امتحان رایگان این روش' : 'Try This Method Free'}
                </button>
                {publicBotInfo.botUsername && (
                  <a
                    href={`https://t.me/${publicBotInfo.botUsername}`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-ghost px-5 py-3 rounded-2xl text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5 text-brand" />
                    <span>{isFa ? `ربات تلگرام @${publicBotInfo.botUsername}` : `Bot @${publicBotInfo.botUsername}`}</span>
                  </a>
                )}
              </div>
            </div>

            <div className="surface-soft rounded-[26px] p-5 space-y-3 border hairline">
              <p className="text-xs font-black text-main">
                {isFa ? 'مسیر استاندارد داخل حساب کاربری:' : 'What Happens Inside Your Account:'}
              </p>
              {[
                {
                  n: '۱',
                  t: isFa ? 'حالت ساده یا حرفه‌ای را انتخاب می‌کنی' : 'Pick Simple or Pro Layout',
                  d: isFa
                    ? 'برای تازه‌کارها «حالت ساده» با دکمه‌های بزرگ و توضیحات کامل روشن است.'
                    : 'Beginners get a clean Simple Mode with clear labels and zero clutter.',
                },
                {
                  n: '۲',
                  t: isFa ? 'با پول مجازی (۱۰,۰۰۰ دلار) تست می‌گیری' : 'Test With $10,000 Play Money',
                  d: isFa
                    ? 'مبلغ معامله و ریسک را روی پول آزمایشی می‌چینی تا با خیال راحت نتیجه را ببینی.'
                    : 'Watch how positions open, manage risk, and close with zero financial risk.',
                },
                {
                  n: '۳',
                  t: isFa ? 'فقط وقتی خودت خواستی واقعی می‌شود' : 'Switch to Real Only When You Decide',
                  d: isFa
                    ? 'تا حالت «دمو» روی «واقعی» نرود و کیف‌پول Trust Wallet وصل نشود، معامله واقعی انجام نمی‌شود.'
                    : 'Live trades stay locked until you personally connect Trust Wallet and accept rules.',
                },
              ].map((step) => (
                <div key={step.n} className="panel rounded-2xl p-3 flex items-start gap-3">
                  <span className="w-7 h-7 rounded-xl btn-gold grid place-items-center text-xs font-black shrink-0">{step.n}</span>
                  <div>
                    <p className="text-xs font-black text-main">{step.t}</p>
                    <p className="text-[11px] text-dim mt-0.5 leading-relaxed">{step.d}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 6. ZERO SUBSCRIPTION + 3 FREE WINS + 3% PROFIT SHARE */}
        <section id="pricing" className="space-y-6">
          <div className="panel rounded-[30px] p-6 sm:p-8 border hairline grid lg:grid-cols-[1.15fr_0.85fr] gap-6 items-center relative overflow-hidden">
            <img
              src="/logo-hd.webp"
              alt=""
              aria-hidden="true"
              className="pointer-events-none select-none absolute -top-10 -left-10 w-52 h-52 object-contain opacity-[0.04]"
            />
            <div className="relative z-10 space-y-4">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 text-[#059669] dark:text-[#34D399] text-[11px] font-black">
                <Sparkles className="w-3.5 h-3.5" />
                <span>{isFa ? 'بدون اشتراک ماهانه · ۱۰۰٪ رایگان برای شروع' : '$0 SUBSCRIPTION · 100% FREE TO START'}</span>
              </span>
              <h2 className="font-display font-bold text-2xl sm:text-4xl text-main">
                {isFa
                  ? 'تمرین دمو همیشه رایگان · در حالت واقعی ۳ سود اول ۰٪ و بعدش فقط ۳٪ از سود!'
                  : 'Free Demo Forever · First 3 Live Wins 0% · Then Just 3% From Net Profit'}
              </h2>
              <p className="text-xs sm:text-sm text-dim leading-relaxed">
                {isFa
                  ? `برای ثبت‌نام و استفاده از تمام امکانات آموزشی، نمودارها، هوش مصنوعی و حساب آزمایشی (از ۵۰ تا ۱۰ میلیون دلار پول مجازی) هیچ پولی نمی‌دهید. نرخ لحظه‌ای هر دلار تتر امروز: ${iranIrt.toLocaleString('en-US')} تومان.`
                  : 'Sign up free with zero monthly fee. Practice endlessly on the custom demo ($50–$10M). When you trade live in your own Trust Wallet, your first 3 profitable trades are completely free — after that, only 3% applies strictly to profitable trades.'}
              </p>
              <div className="grid sm:grid-cols-3 gap-2.5 text-xs">
                <div className="surface-soft rounded-2xl p-3.5 border hairline">
                  <p className="font-black text-main">{isFa ? 'تمرین با پول آزمایشی' : 'Practice Mode (Demo)'}</p>
                  <p className="text-[11px] text-jade font-black mt-1">{isFa ? 'کاملاً رایگان ($0)' : '100% Free Forever'}</p>
                </div>
                <div className="surface-soft rounded-2xl p-3.5 border hairline">
                  <p className="font-black text-[#059669] dark:text-[#34D399]">{isFa ? '۳ سود اول واقعی = ۰٪' : 'First 3 Real Wins = 0%'}</p>
                  <p className="text-[11px] text-dim mt-1">{isFa ? 'سپس ۹۷٪ سود برای تو (فقط ۳٪ از سود)' : 'Then keep 97% of net profits'}</p>
                </div>
                <div className="surface-soft rounded-2xl p-3.5 border hairline">
                  <p className="font-black text-main">{isFa ? 'شروع واقعی از ۱۰ دلار' : 'Live Min $10 USD'}</p>
                  <p className="text-[11px] text-dim mt-1">{isFa ? 'فقط اگر ضرر کنی کارمزد صفر است' : 'No profit = $0 fee charged'}</p>
                </div>
              </div>
              <div className="rounded-2xl p-3.5 bg-emerald-500/10 border border-emerald-500/30 text-xs leading-relaxed">
                <p className="font-black text-[#059669] dark:text-[#34D399] mb-1">
                  {isFa ? 'یعنی چی؟ به زبان ساده:' : 'In Plain Words:'}
                </p>
                <p className="text-main">
                  {isFa
                    ? 'اگر معامله‌ای سود ندهد، دلارینو هیچ کارمزدی از شما نمی‌گیرد! یعنی منفعت ما دقیقاً در این است که سیستم فقط معاملات باکیفیت و کم‌ریسک پیدا کند و ۹۷٪ سود واقعی هم همیشه مال خودت بماند.'
                    : 'If a trade doesn’t earn a net profit, you pay $0 platform fee. We only earn 3% when you actually win — so our goal matches yours.'}
                </p>
              </div>
              <div className="pt-1 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => onGoAuth('register')}
                  className="btn-emerald px-6 py-3 rounded-2xl text-xs font-black"
                >
                  {isFa ? 'ساخت حساب رایگان با ۱۰,۰۰۰ دلار دمو' : 'Create Free Account ($10k Demo)'}
                </button>
              </div>
            </div>
            <div className="relative z-10 flex flex-col items-center justify-center gap-3">
              <img
                src="/images/transparent/rocket-profit-3d.webp"
                alt="Dollarino Profit Sharing"
                loading="lazy"
                decoding="async"
                className="h-44 w-44 sm:h-48 sm:w-48 object-contain drop-shadow-2xl"
              />
              <span className="text-[11px] font-bold text-dim text-center">
                {isFa
                  ? 'حداقل موجودی برای شروع واقعی (۱۰ دلار) ≈ ' + Math.round(10 * iranIrt).toLocaleString('fa-IR') + ' تومان'
                  : '10 USD Live Minimum ≈ ' + Math.round(10 * iranIrt).toLocaleString('en-US') + ' IRT'}
              </span>
            </div>
          </div>
        </section>

        {/* 7. VERIFY EVERYTHING BEFORE SIGNING UP (LIVE PROOF + SIGNALS + AUDIT) */}
        <section className="space-y-3">
          <div className="panel rounded-[26px] p-5 border hairline flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <span className="text-[10.5px] font-black text-jade uppercase">
                {isFa ? 'شفافیت واقعی قبل از عضویت' : 'CHECK BEFORE JOINING'}
              </span>
              <h2 className="font-display font-bold text-lg sm:text-xl text-main">
                {isFa
                  ? 'لازم نیست چشم‌بسته اعتماد کنی — همین الان نتایج واقعی و سیگنال‌ها را چک کن'
                  : 'Don’t Take Our Word For It — Check Live Backtests, Signals & Audits Here'}
              </h2>
              <p className="text-xs text-dim">
                {isFa
                  ? 'پایین‌تر آمار لحظه‌ای ربات‌ها، خروجی استعلام ۳۰ روزه و آخرین سیگنال‌ها بدون نیاز به ثبت‌نام باز است.'
                  : 'Inspect live strategy tests, 30-day wallet verification, and recent public signal results without logging in.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => scrollTo('trust-founder')}
              className="btn-ghost px-4 py-2.5 rounded-xl text-xs font-black shrink-0"
            >
              {isFa ? 'مشاهده هویت سازنده ↓' : 'Meet the Founder ↓'}
            </button>
          </div>

          <LandingLiveProofHub
            lang={lang}
            onGoAuth={onGoAuth}
            publicBotInfo={publicBotInfo}
          />
        </section>

        {/* 8. LIVE MARKETS EXPLORER */}
        <section id="live-markets" className="space-y-4">
          <div className="panel rounded-[28px] p-5 sm:p-6 border hairline space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-black tracking-[0.16em] uppercase" style={{ color: 'var(--gold)' }}>
                  {isFa ? 'قیمت زنده بازار ارزهای دیجیتال' : 'LIVE CRYPTO PRICES'}
                </p>
                <h2 className="font-display font-bold text-xl sm:text-2xl text-main mt-0.5">
                  {isFa ? 'قیمت لحظه‌ای معروف‌ترین ارزهای دنیا' : 'Live Prices of Popular Cryptocurrencies'}
                </h2>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="px-3 py-1.5 rounded-xl surface-soft border hairline font-bold text-main">
                  {isFa ? `تتر زنده: ${iranIrt.toLocaleString('en-US')} تومان` : `Live USDT/IRT: ${iranIrt.toLocaleString('en-US')}`}
                </span>
                <button
                  type="button"
                  onClick={() => onGoAuth('register')}
                  className="btn-gold px-4 py-2 rounded-xl text-xs font-black"
                >
                  {isFa ? 'تست خرید و فروش تمرینی' : 'Try Practice Trade'}
                </button>
              </div>
            </div>

            <div className="surface-soft rounded-2xl p-4 border-2 border-[var(--gold)]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <CoinIcon symbol={activeCoin.symbol} size={42} />
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-display font-black text-lg text-main">{activeCoinLabel}</span>
                    <span dir="ltr" className="text-xs font-bold text-dim">{activeCoin.symbol}</span>
                    <span
                      dir="ltr"
                      className={`px-2 py-0.5 rounded-full text-[11px] font-black ${
                        activeCoin.changePct24h >= 0 ? 'bg-emerald-500/15 text-jade' : 'bg-rose-500/15 text-loss'
                      }`}
                    >
                      {activeCoin.changePct24h >= 0 ? '+' : ''}
                      {activeCoin.changePct24h.toFixed(2)}%
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs mt-1">
                    <span dir="ltr" className="font-num font-black text-base text-main">{fmtUsdPrice(activeCoin.price)}</span>
                    {isFa && activeCoin.price > 0 && (
                      <span className="text-dim tabular">{formatTomanEq(activeCoin.price, iranIrt)} تومان</span>
                    )}
                    {Number(activeCoin.high24h || 0) > 0 && (
                      <span dir="ltr" className="text-[11px] text-dim">
                        24h High: {fmtUsdPrice(Number(activeCoin.high24h))} · Low: {fmtUsdPrice(Number(activeCoin.low24h || activeCoin.price))}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                {liveCandles.length > 4 && (
                  <div className="w-28 h-10 hidden sm:block">
                    <Sparkline
                      values={liveCandles}
                      color={activeCoin.changePct24h >= 0 ? '#10d9a3' : '#f43f5e'}
                      height={38}
                    />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => onGoAuth('register')}
                  className="btn-emerald px-4 py-2.5 rounded-xl text-xs font-black inline-flex items-center gap-1.5"
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>{isFa ? `شروع تمرین با ${activeCoinLabel}` : `Practice ${activeCoin.base || activeCoin.symbol}`}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
              {liveCoins.slice(0, 8).map((c) => {
                const up = c.changePct24h >= 0;
                const active = c.symbol === activeCoin.symbol;
                return (
                  <button
                    key={c.symbol}
                    type="button"
                    onClick={() => setHeroCoin(c.symbol)}
                    className={`rounded-2xl p-2.5 text-start transition border ${
                      active
                        ? 'bg-[color:color-mix(in_srgb,var(--gold)_14%,transparent)] border-[var(--gold)]'
                        : 'surface-soft hairline hover:border-[var(--line-strong)]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <CoinIcon symbol={c.symbol} size={18} />
                      <span dir="ltr" className="text-xs font-black text-main truncate">
                        {c.base || c.symbol.replace(/USDT$/, '')}
                      </span>
                    </div>
                    <p dir="ltr" className="font-num font-bold text-xs text-sub mt-1.5 truncate">
                      {fmtUsdPrice(c.price)}
                    </p>
                    <p dir="ltr" className={`font-num text-[10px] font-black ${up ? 'text-jade' : 'text-loss'}`}>
                      {up ? '+' : ''}
                      {c.changePct24h.toFixed(2)}%
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* 9. VERIFIED COPY TRADERS + SAFETY SHIELDS */}
        <section id="smart-v2" className="space-y-6">
          <div className="grid lg:grid-cols-2 gap-5">
            <div className="panel glow-card-anim rounded-[30px] overflow-hidden flex flex-col justify-between border border-amber-500/25">
              <div>
                <div className="relative h-44 sm:h-48 overflow-hidden">
                  <img
                    src="/images/smart-wallet-radar.webp"
                    alt="Copy Experienced Crypto Traders"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#081022] via-[#081022]/40 to-transparent flex items-end p-5">
                    <div>
                      <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-black">
                        {isFa ? 'کپی‌ترید ساده با سقف ضرر' : 'SIMPLE COPY TRADING WITH LIMITS'}
                      </span>
                      <h3 className="font-display font-bold text-lg sm:text-xl text-white mt-1.5">
                        {isFa ? 'دنبال کردن خودکار تریدرهای حرفه‌ای' : 'Mirror Experienced Traders Automatically'}
                      </h3>
                    </div>
                  </div>
                </div>

                <div className="p-5 sm:p-6 space-y-3 text-xs">
                  <p className="text-dim leading-relaxed">
                    {isFa
                      ? 'اگر حوصله یا وقت تحلیل ندارید، کافی است یکی از تریدرهای تاییدشده یا ولت‌های موفق را انتخاب کنید و مبلغ مشخصی برایش بگذارید. هر معامله جدیدش با رعایت حد سود و ضرر برایتان تکرار می‌شود.'
                      : 'Pick a verified trader or successful wallet and assign a strict budget limit. New positions mirror automatically with stop-loss and take-profit limits.'}
                  </p>
                  <div className="grid sm:grid-cols-2 gap-2">
                    {[
                      {
                        icon: Vault,
                        title: isFa ? 'بودجه جدا + سقف ضرر' : 'Separate Budget & Loss Cap',
                        desc: isFa ? 'بیشتر از بودجه تعیین‌شده معامله نمی‌شود.' : 'Never exceeds the exact budget you set.',
                      },
                      {
                        icon: Trophy,
                        title: isFa ? 'آمار ۷ روزه قبل از انتخاب' : '7-Day Preview Before Following',
                        desc: isFa ? 'می‌توانی عملکرد گذشته‌اش را شبیه‌سازی ببینی.' : 'Preview historical performance before copying.',
                      },
                    ].map((f) => {
                      const FIcon = f.icon;
                      return (
                        <div key={f.title} className="surface-soft rounded-2xl p-3 space-y-1">
                          <div className="flex items-center gap-1.5 font-black text-main">
                            <FIcon className="w-3.5 h-3.5 text-[var(--gold)] shrink-0" />
                            <span>{f.title}</span>
                          </div>
                          <p className="text-[11px] text-dim leading-relaxed">{f.desc}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
              <div className="px-5 sm:px-6 pb-5">
                <button
                  type="button"
                  onClick={() => onGoAuth('register')}
                  className="btn-gold w-full py-3 rounded-2xl text-xs font-black"
                >
                  {isFa ? 'مشاهده لیست تریدرها (رایگان)' : 'Browse Verified Traders Free'}
                </button>
              </div>
            </div>

            <div className="panel glow-card-anim rounded-[30px] overflow-hidden flex flex-col justify-between border border-emerald-500/25">
              <div>
                <div className="relative h-44 sm:h-48 overflow-hidden">
                  <img
                    src="/images/antirug-shield-dapp.webp"
                    alt="Anti-Scam Shield and Trust Wallet"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#081022] via-[#081022]/40 to-transparent flex items-end p-5">
                    <div>
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-black">
                        {isFa ? 'سپر ضدکلاهبرداری + Trust Wallet' : 'SCAM SHIELD + TRUST WALLET'}
                      </span>
                      <h3 className="font-display font-bold text-lg sm:text-xl text-white mt-1.5">
                        {isFa ? 'سپر امنیتی ضدکلاهبرداری + معامله مستقیم از کیف‌پول' : 'Live Scam-Token Shield + Direct Wallet Swaps'}
                      </h3>
                    </div>
                  </div>
                </div>

                <div className="p-5 sm:p-6 space-y-3 text-xs">
                  <p className="text-dim leading-relaxed">
                    {isFa
                      ? 'قبل از خرید هر ارز جدید، سیستم قراردادش را از چند منبع جهانی بررسی می‌کند تا ارز تقلبی یا غیرقابل فروش نباشد؛ سپس معامله مستقیماً از داخل Trust Wallet خودت انجام می‌شود.'
                      : 'Before any new token buy, contracts are scanned across security engines so you avoid honeypot traps, then traded straight through your personal Trust Wallet.'}
                  </p>
                  <div className="grid sm:grid-cols-2 gap-2">
                    {[
                      {
                        icon: ShieldAlert,
                        title: isFa ? 'نمره امنیت ۰ تا ۹۵' : '0–95 Safety Score',
                        desc: isFa ? 'اخطار خودکار روی ارزهای مشکوک و تقلبی.' : 'Instant warning flags on suspicious tokens.',
                      },
                      {
                        icon: Send,
                        title: isFa ? 'باز شدن مستقیم در Trust Wallet' : '1-Tap Trust Wallet Launch',
                        desc: isFa ? 'کلید و پول همیشه نزد خودتان می‌ماند.' : 'Your keys and funds stay strictly yours.',
                      },
                    ].map((f) => {
                      const FIcon = f.icon;
                      return (
                        <div key={f.title} className="surface-soft rounded-2xl p-3 space-y-1">
                          <div className="flex items-center gap-1.5 font-black text-main">
                            <FIcon className="w-3.5 h-3.5 text-jade shrink-0" />
                            <span>{f.title}</span>
                          </div>
                          <p className="text-[11px] text-dim leading-relaxed">{f.desc}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
              <div className="px-5 sm:px-6 pb-5">
                <button
                  type="button"
                  onClick={() => onGoAuth('register')}
                  className="btn-emerald w-full py-3 rounded-2xl text-xs font-black"
                >
                  {isFa ? 'تست رایگان سپر امنیت ارزها' : 'Try Safety Scanner Free'}
                </button>
              </div>
            </div>
          </div>

          {copyTraders.length > 0 && (
            <div className="grid md:grid-cols-3 gap-4">
              {copyTraders.map((t) => (
                <div key={t.id} className="panel panel-hover rounded-[26px] p-5 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <h3 className="font-display font-bold text-base text-main">{t.display_name}</h3>
                        <CheckCircle2 className="w-4 h-4 text-brand shrink-0" />
                      </div>
                      <p className="text-[11px] text-dim mt-0.5">{t.specialty} · <span dir="ltr">{t.handle}</span></p>
                    </div>
                    <span className="badge-signal px-2.5 py-0.5 rounded-full text-[10px] font-black">
                      {isFa ? 'تاییدشده' : 'VERIFIED'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center text-xs">
                    <div className="surface-soft rounded-2xl p-2.5">
                      <p dir="ltr" className="font-num font-black text-jade">+{t.roi_30d_pct}%</p>
                      <p className="text-[10px] text-dim">{isFa ? 'سود ۳۰ روزه' : '30d Return'}</p>
                    </div>
                    <div className="surface-soft rounded-2xl p-2.5">
                      <p dir="ltr" className="font-num font-black text-main">{t.win_rate}%</p>
                      <p className="text-[10px] text-dim">{isFa ? 'درصد موفقیت' : 'Win Rate'}</p>
                    </div>
                    <div className="surface-soft rounded-2xl p-2.5">
                      <p dir="ltr" className="font-num font-black text-sub">{t.followers_count}</p>
                      <p className="text-[10px] text-dim">{isFa ? 'دنبال‌کننده' : 'Followers'}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onGoAuth('register')}
                    className="btn-ghost w-full py-2.5 rounded-xl text-xs font-black inline-flex items-center justify-center gap-1.5"
                  >
                    <Users className="w-3.5 h-3.5 text-brand" />
                    <span>{isFa ? 'کپی خودکار معاملات' : 'Copy Trader'}</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* COLLAPSIBLE PRO ROADMAP & TECHNICAL DETAILS (Keep default page airy for beginners) */}
        <section id="roadmap" className="panel rounded-[26px] border hairline overflow-hidden">
          <button
            type="button"
            onClick={() => setShowProDetails((v) => !v)}
            className="w-full p-5 sm:p-6 flex items-center justify-between gap-3 text-start hover:bg-[var(--soft)]/40 transition"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-2xl surface-soft border hairline grid place-items-center shrink-0">
                <Compass className="w-5 h-5 text-[var(--gold)]" />
              </span>
              <div className="min-w-0">
                <p className="font-display font-bold text-sm sm:text-base text-main">
                  {isFa
                    ? 'جزئیات فنی و نقشه راه پروژه (اختیاری — مخصوص کاربران علاقه‌مند و حرفه‌ای)'
                    : 'Technical Architecture & Delivery Roadmap (Optional — For Pro Users)'}
                </p>
                <p className="text-[11px] text-dim truncate">
                  {isFa
                    ? 'مشاهده جزئیات فنی نسخه‌ها، شبکه‌های بلاک‌چین پشتیبانی‌شده و برنامه‌های آینده'
                    : 'Expand to inspect multi-chain protocols, TradingView Pine v6 runtime & V12 roadmap'}
                </p>
              </div>
            </div>
            <ChevronDown className={`w-5 h-5 text-dim shrink-0 transition-transform ${showProDetails ? 'rotate-180' : ''}`} />
          </button>

          {showProDetails && (
            <div className="p-5 sm:p-6 pt-0 space-y-4 border-t hairline">
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs pt-4">
                {[
                  {
                    phase: 'PHASE 01 · V10 – V11.5',
                    status: isFa ? 'تکمیل و فعال ✓' : 'COMPLETED ✓',
                    done: true,
                    title: isFa ? 'حذف اشتراک و مدل ۳٪' : 'Zero Subscriptions & 3% Profit Model',
                    items: isFa
                      ? ['حذف کامل اشتراک ماهانه', '۳ معامله سودده اول ۰٪ کارمزد', 'اکوسیستم تلگرام ۱+۷+۱', 'شبیه‌ساز دمو $50 تا $10M']
                      : ['$0 monthly subscription', 'First 3 live wins at 0% fee', '1+7+1 Telegram bot network', 'Custom $50–$10M Paper Simulator'],
                  },
                  {
                    phase: 'PHASE 02 · V11.6 – V11.7.2',
                    status: isFa ? 'تکمیل و فعال ✓' : 'COMPLETED ✓',
                    done: true,
                    title: isFa ? 'کپی‌ترید V2، اکستنشن و کارت سود' : 'Smart Copy V2, Extension & PnL Cards',
                    items: isFa
                      ? ['کپی‌ترید ولت‌ها + سپر ضدراگ زنده', 'اکستنشن پنل کناری کروم/فایرفاکس/اج', 'کارت سود ۱۶:۹ و ۹:۱۶ با تایید QR', 'ورود Trust Wallet DApp + گوگل + تلگرام']
                      : ['Whale Copy V2 + GoPlus/RugCheck shield', 'Chrome / Firefox / Edge Side Panel', 'Signed 16:9 & 9:16 PNG Cards', 'Trust DApp + Google + Telegram auth'],
                  },
                  {
                    phase: `PHASE 03 · V${APP_VERSION} (NOW)`,
                    status: isFa ? 'نسخه فعلی (فعال) ✓' : 'LIVE NOW ✓',
                    done: true,
                    title: isFa ? 'سوپرچارت، پورتفوی چندزنجیره و گزارش CSV' : 'Supercharts, Multi-Chain & CSV Reports',
                    items: isFa
                      ? ['پیش‌فرض خاموش ۵ موتور + راهنمای تعاملی', 'اسکنر رمزارزهای برتر + توکن‌های DEX روی EVM, Solana, TON, TRON', 'سوپرچارت TradingView + Pine v6 + Hyperliquid', 'گزارش جامع مالی و خروجی اکسل CSV']
                      : ['5 Default-OFF engines + guides', 'Multi-chain DEX tokens + Top Perp/Spot markets across EVM, Solana, TON & TRON', 'TradingView Supercharts + Pine v6 + Hyperliquid', 'Unified Trade Reports + CSV/JSON Export'],
                  },
                  {
                    phase: 'PHASE 04 · V12 VISION',
                    status: isFa ? 'در مسیر توسعه 🚀' : 'UPCOMING 🚀',
                    done: false,
                    title: isFa ? 'آربیتراژ DEX و خزانه چندامضایی' : 'Cross-DEX Arbitrage & Multi-Sig Vaults',
                    items: isFa
                      ? ['خزانه غیرامانی با محدودیت سقف امضای هوشمند', 'رادار آربیتراژ لحظه‌ای میان Perp DEX و Spot', 'اشتراک‌گذاری استراتژی‌های تاییدشده Pine v6', 'اپلیکیشن موبایل بومی اندروید']
                      : ['Session-key capped smart vaults', 'Real-time Perp/DEX spread radar', 'Shareable verified Pine v6 presets', 'Compiled native Android APK push alerts'],
                  },
                ].map((rm) => (
                  <div
                    key={rm.phase}
                    className={`surface-soft rounded-[22px] p-4 border space-y-2.5 ${
                      rm.done ? 'border-emerald-500/30' : 'border-amber-500/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-black text-dim">{rm.phase}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[9.5px] font-black ${
                          rm.done ? 'bg-emerald-500/15 text-jade' : 'bg-amber-500/15 text-[var(--gold)]'
                        }`}
                      >
                        {rm.status}
                      </span>
                    </div>
                    <h4 className="font-display font-bold text-sm text-main">{rm.title}</h4>
                    <ul className="space-y-1 text-[11px] text-dim">
                      {rm.items.map((it) => (
                        <li key={it} className="flex items-start gap-1.5">
                          {rm.done ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-jade shrink-0 mt-0.5" />
                          ) : (
                            <Rocket className="w-3.5 h-3.5 text-[var(--gold)] shrink-0 mt-0.5" />
                          )}
                          <span>{it}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* 10. FOUNDER VERIFICATION & ANTI-PONZI TRANSPARENCY */}
        {(founder?.showPublic ?? true) && (
          <section id="trust-founder" className="space-y-6">
            <div className="text-center max-w-3xl mx-auto space-y-2.5">
              <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-emerald-500/15 text-[#059669] dark:text-[#34D399] text-[10px] font-black tracking-wide uppercase">
                <BadgeCheck className="w-3.5 h-3.5" />
                <span>{isFa ? 'هویت واقعی سازنده · ۶ دلیل که اینجا کلاهبرداری نیست' : 'REAL FOUNDER IDENTITY · ZERO-SCAM GUARANTEES'}</span>
              </span>
              <h2 className="font-display font-bold text-2xl sm:text-4xl text-main">
                {isFa ? 'قبل از ثبت‌نام، سازنده و تضمین‌های امنیتی ما را بشناسید' : 'Meet the Founder & Our 6 Safety Promises'}
              </h2>
              <p className="text-xs sm:text-sm text-dim leading-relaxed">
                {isFa
                  ? 'برخلاف سایت‌های ناشناس، سازنده پروژه هویت، راه ارتباط مستقیم و ۶ تضمین فنی نگهداری پول در کیف‌پول شخصی خودتان را شفاف منتشر کرده است.'
                  : 'Unlike anonymous schemes, Dollarino publishes full founder contacts and 6 clear proofs explaining why your money stays safe in your own wallet.'}
              </p>
            </div>

            <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-5 items-stretch">
              <div className="panel rounded-[30px] p-6 sm:p-7 border hairline flex flex-col justify-between gap-5">
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-4">
                    {founder?.photoUrl ? (
                      <img
                        src={founder.photoUrl}
                        alt={isFa ? founder.fullNameFa : founder.fullNameEn}
                        className="w-20 h-20 sm:w-24 sm:h-24 rounded-[24px] object-cover border-2 border-[var(--gold)] shadow-lg shrink-0"
                      />
                    ) : (
                      <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-[24px] surface-soft border hairline flex flex-col items-center justify-center shrink-0">
                        <DollarinoBrandMark size={60} glow />
                      </div>
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display font-black text-xl sm:text-2xl text-main">
                          {isFa ? (founder?.fullNameFa || 'آوید کیا') : (founder?.fullNameEn || 'Avid Kiya')}
                        </h3>
                        <span className="badge-signal px-2.5 py-0.5 rounded-full text-[10px] font-black inline-flex items-center gap-1">
                          <UserCheck className="w-3 h-3" />
                          <span>{isFa ? 'سازنده و مالک مستقل' : 'VERIFIED FOUNDER'}</span>
                        </span>
                      </div>
                      <p className="text-xs font-bold text-[var(--gold)]">
                        {isFa
                          ? (founder?.roleFa || 'طراح، برنامه‌نویس و بنیان‌گذار ۱۰۰٪ مستقل دلارینو')
                          : (founder?.roleEn || '100% Independent Founder & Solo Full-Stack Architect')}
                      </p>
                      {founder?.verificationId && (
                        <span dir="ltr" className="inline-block px-2.5 py-0.5 rounded-lg surface-soft border hairline font-mono font-bold text-[11px] text-main">
                          ID: {founder.verificationId}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="rounded-2xl p-4 bg-emerald-500/10 border border-emerald-500/25 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-black text-[#059669] dark:text-[#34D399]">
                      <Award className="w-4 h-4 shrink-0" />
                      <span>{isFa ? 'پروژه ۱۰۰٪ مستقل (طراحی صفر تا صد)' : '100% Independent Solo-Built Project'}</span>
                    </div>
                    <p className="text-xs text-main leading-relaxed">
                      {isFa
                        ? (founder?.independenceFa || 'تمامی بخش‌های دلارینو از صفر تا صد توسط یک نفر (آوید کیا) طراحی و برنامه‌نویسی شده و زیرمجموعه هیچ شرکت واسطه یا شبکه هرمی نیست.')
                        : (founder?.independenceEn || 'Designed, engineered, and operated 0-to-100 solely by Avid Kiya without any third-party cover or intermediary.')}
                    </p>
                  </div>

                  <p className="text-xs text-sub leading-relaxed">
                    {isFa
                      ? (founder?.bioFa || 'طراح کل سیستم وب، هوش مصنوعی، بخش امنیتی و ربات تلگرام دلارینو با یک هدف ساده: اینکه افراد عادی بدون نیاز به دانش پیچیده یا سپردن پولشان دست دیگران، هوشمندانه و امن معامله کنند.')
                      : (founder?.bioEn || 'Creator of the entire Dollarino web app, AI assistants, security layer, and Telegram bot — built so anyone can trade smarter while keeping 100% custody of their funds.')}
                  </p>

                  <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
                    {founder?.email && (
                      <a
                        href={`mailto:${founder.email}`}
                        dir="ltr"
                        className="surface-soft rounded-2xl p-3 border hairline flex items-center gap-2.5 hover:border-[var(--gold)] transition min-w-0"
                      >
                        <Mail className="w-4 h-4 text-[var(--gold)] shrink-0" />
                        <div className="min-w-0">
                          <span className="text-[10px] text-dim block">Email</span>
                          <span className="font-bold text-main truncate block">{founder.email}</span>
                        </div>
                      </a>
                    )}
                    {founder?.phone && (
                      <div dir="ltr" className="surface-soft rounded-2xl p-3 border hairline flex items-center gap-2.5 min-w-0">
                        <Phone className="w-4 h-4 text-jade shrink-0" />
                        <div className="min-w-0">
                          <span className="text-[10px] text-dim block">Contact</span>
                          <span className="font-mono font-bold text-main truncate block">{founder.phone}</span>
                        </div>
                      </div>
                    )}
                    {(isFa ? founder?.addressFa : founder?.addressEn) && (
                      <div className="surface-soft rounded-2xl p-3 border hairline flex items-start gap-2.5 sm:col-span-2 min-w-0">
                        <MapPin className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <span className="text-[10px] text-dim block">{isFa ? 'نشانی قابل استعلام' : 'Verifiable Address'}</span>
                          <span className="font-bold text-main leading-relaxed block">
                            {isFa ? founder?.addressFa : founder?.addressEn}
                          </span>
                        </div>
                      </div>
                    )}
                    {(founder?.telegramUrl || founder?.telegram) && (
                      <a
                        href={founder?.telegramUrl || `https://t.me/${String(founder?.telegram || '').replace(/^@/, '')}`}
                        target="_blank"
                        rel="noreferrer"
                        dir="ltr"
                        className="surface-soft rounded-2xl p-3 border hairline flex items-center gap-2.5 hover:border-[var(--gold)] transition min-w-0"
                      >
                        <Send className="w-4 h-4 text-[#0EA5E9] shrink-0" />
                        <div className="min-w-0">
                          <span className="text-[10px] text-dim block">Telegram</span>
                          <span className="font-bold text-main truncate block">{founder?.telegram || founder?.telegramUrl}</span>
                        </div>
                      </a>
                    )}
                    {(communityInvite || publicBotInfo.communityGroupInvite) && (
                      <a
                        href={publicBotInfo.communityGroupInvite || communityInvite}
                        target="_blank"
                        rel="noreferrer"
                        className="surface-soft rounded-2xl p-3 border border-indigo-500/35 flex items-center gap-2.5 hover:border-[var(--gold)] transition min-w-0"
                      >
                        <Users className="w-4 h-4 text-brand shrink-0" />
                        <div className="min-w-0">
                          <span className="text-[10px] text-dim block">{isFa ? 'گروه کاربران دلارینو' : 'Community Group'}</span>
                          <span className="font-bold text-main truncate block">{isFa ? 'پرسش و پاسخ و تبادل تجربه' : 'Join Traders Community'}</span>
                        </div>
                      </a>
                    )}
                  </div>
                </div>

                <div className="surface-soft rounded-2xl p-4 border hairline space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-black text-main">
                    <FileCheck2 className="w-4 h-4 text-[var(--gold)]" />
                    <span>{isFa ? 'هدف اصلی دلارینو چیه؟' : 'Why We Built Dollarino'}</span>
                  </div>
                  <p className="text-xs text-sub leading-relaxed">
                    {isFa
                      ? (founder?.missionFa || 'هدف ما این است که هر کسی — حتی بدون دانش فنی یا پول اشتراک — بتواند اول رایگان با پول مجازی یاد بگیرد و بعد اگر خواست در کیف‌پول شخصی خودش امن معامله کند.')
                      : (founder?.missionEn || 'Our mission is to let anyone — with zero prior trading skills or upfront subscriptions — practice safely for free and trade strictly from their own wallet when ready.')}
                  </p>
                </div>
              </div>

              <div className="panel rounded-[30px] p-6 sm:p-7 border hairline flex flex-col justify-between gap-5">
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <span className="text-[10px] font-black uppercase tracking-wider text-[#059669] dark:text-[#34D399]">
                        {isFa ? 'ضمانت امنیتی شفاف' : 'ARCHITECTURAL TRUST PROOF'}
                      </span>
                      <h3 className="font-display font-black text-xl text-main mt-0.5">
                        {isFa ? '۶ دلیل قطعی که دلارینو پانزی و کلاهبرداری نیست' : '6 Clear Proofs Dollarino Is Zero-Ponzi'}
                      </h3>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-emerald-500/15 text-[#059669] dark:text-[#34D399] text-[10px] font-black">
                      {isFa ? 'پول دست خودت' : 'SELF-CUSTODY'}
                    </span>
                  </div>

                  <p className="text-xs text-dim leading-relaxed">
                    {isFa
                      ? (founder?.antiPonziFa || 'دلارینو پول کاربران را جمع نمی‌کند، سود ثابت روزانه وعده نمی‌دهد و طرح هرمی ندارد؛ سرمایه در کیف‌پول شخصی خود کاربر است و هر معامله با مجوز غیرقابل برداشت اجرا می‌شود.')
                      : (founder?.antiPonziEn || 'Dollarino never pools user deposits, promises fixed yields, or runs MLM tiers. Funds remain in your own personal Trust Wallet.')}
                  </p>

                  <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
                    {(isFa
                      ? [
                          ['۱. پولی به حساب ما نمی‌ریزید', 'سرمایه شما در کیف‌پول شخصی Trust Wallet گوشی خودتان می‌ماند و به حساب شرکت واریز نمی‌شود.'],
                          ['۲. بدون سود تضمینی و بدون هرمی', 'هیچ وعده دروغین «روزی ۲ درصد سود تضمینی» نداریم؛ همه‌چیز سود و زیان واقعی بازار است.'],
                          ['۳. اجازه برداشت پول وجود ندارد', 'اتصال کیف‌پول فقط اجازه معامله با حد ضرر دارد و انتقال پول به جیب دیگری از پایه مسدود است.'],
                          ['۴. ۳ برد اول رایگان · فقط ۳٪ از سود', 'اگر سود نکنی کارمزد صفر است؛ ما فقط وقتی کارمزد داریم که معامله واقعی شما سود بدهد.'],
                          ['۵. سپر بررسی ارزهای تقلبی', 'قبل از هر خرید، سیستم قرارداد ارز را چک می‌کند تا در دام ارزهای فریز و کلاهبرداری نیفتی.'],
                          ['۶. همه‌چیز قبل ورود قابل استعلام است', 'هویت سازنده، نتایج زنده و استعلام ۳۰ روزه بدون ثبت‌نام برای عموم باز است.'],
                        ]
                      : [
                          ['1. Zero Pooled Deposits', 'Your funds stay in your personal Trust Wallet — never transferred into company accounts.'],
                          ['2. No Fake Fixed Yields / No MLM', 'Zero fake guaranteed daily payouts; only transparent real market results.'],
                          ['3. Zero Withdrawal Access', 'Permissions strictly allow setting orders & stops — withdrawing your coins is blocked.'],
                          ['4. 3 Free Wins · 3% Profit Only', 'First 3 live wins are 0% fee; afterwards you pay 3% only on profitable trades.'],
                          ['5. Real-Time Scam Token Shield', 'Contracts are checked automatically before trades execute.'],
                          ['6. Verifiable Before Signing Up', 'Founder identity, live backtests & 30-day audit sheet are open publicly.'],
                        ]
                    ).map(([title, desc]) => (
                      <div key={title} className="surface-soft rounded-2xl p-3.5 border hairline space-y-1">
                        <p className="font-black text-main text-xs">{title}</p>
                        <p className="text-[11px] text-dim leading-relaxed">{desc}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="pt-1 flex flex-wrap items-center justify-between gap-2.5 border-t hairline">
                  <span className="text-[11px] font-bold text-dim">
                    {isFa
                      ? 'ابتدا با ۱۰,۰۰۰ دلار پول آزمایشی رایگان تست کن؛ بدون نیاز به واریز!'
                      : 'Test free with $10,000 demo money first — zero deposit required!'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onGoAuth('register')}
                    className="btn-emerald px-5 py-2.5 rounded-2xl text-xs font-black shrink-0"
                  >
                    {isFa ? 'شروع تمرین رایگان ←' : 'Start Free Demo →'}
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* 11. BEGINNER-FRIENDLY FAQ & APP DOWNLOADS */}
        <section id="faq" className="grid lg:grid-cols-[0.9fr_1.1fr] gap-6 items-start">
          <div className="panel rounded-[28px] p-6 space-y-4">
            <span className="inline-flex items-center gap-1.5 badge-signal px-3 py-1 rounded-full text-[10px] font-black">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{isFa ? 'نصب سریع و پشتیبانی ۲۴/۷' : 'INSTALL & LIVE HELP'}</span>
            </span>
            <h3 className="font-display font-bold text-2xl text-main">
              {isFa ? 'همه‌جا همراهت هستیم: وب، تلگرام، موبایل و مرورگر' : 'Use Everywhere: Web, Telegram, Phone & Browser'}
            </h3>
            <p className="text-xs sm:text-sm text-dim leading-relaxed">
              {isFa
                ? 'چه با گوشی موبایل باشی، چه لپ‌تاپ یا داخل تلگرام، حسابت همیشه هماهنگ است. هر زمان هم سوالی داشتی، از چت پشتیبانی همین صفحه بپرس.'
                : 'Your demo balance, trades, and AI assistant stay synced across web, PWA mobile app, Telegram bot, and browser extension.'}
            </p>
            <div className="flex flex-wrap gap-2.5">
              {onOpenSupport && (
                <button
                  type="button"
                  onClick={onOpenSupport}
                  className="btn-emerald px-5 py-3 rounded-2xl text-xs font-black inline-flex items-center gap-1.5"
                >
                  <Headphones className="w-4 h-4" />
                  <span>{isFa ? 'سوال دارم (چت پشتیبانی)' : 'Ask Support'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setPwaOpen(true)}
                className="btn-ghost px-4 py-3 rounded-2xl text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                <span>{pwa.canPromptNatively ? (isFa ? 'نصب اپلیکیشن' : 'Install App') : isFa ? 'نصب روی گوشی (PWA)' : 'Install App (PWA)'}</span>
              </button>
              <a
                href="/downloads/dollarino-extension.zip"
                download={`dollarino-extension-chrome-v${APP_VERSION}.zip`}
                className="btn-cobalt px-4 py-3 rounded-2xl text-xs font-black inline-flex items-center gap-1.5"
              >
                <PanelRight className="w-4 h-4" />
                <span>{isFa ? 'افزونه کروم' : 'Chrome Extension'}</span>
              </a>
              <a
                href="/downloads/dollarino-extension-firefox.zip"
                download={`dollarino-extension-firefox-v${APP_VERSION}.zip`}
                className="btn-ghost px-3.5 py-3 rounded-2xl text-xs font-black inline-flex items-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                <span>{isFa ? 'فایرفاکس' : 'Firefox'}</span>
              </a>
              <a
                href="/downloads/dollarino-extension-edge.zip"
                download={`dollarino-extension-edge-v${APP_VERSION}.zip`}
                className="btn-ghost px-3.5 py-3 rounded-2xl text-xs font-black inline-flex items-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                <span>{isFa ? 'اج (Edge)' : 'Edge'}</span>
              </a>
            </div>
          </div>

          <div className="panel rounded-[28px] p-5 space-y-2.5">
            <h3 className="font-display font-bold text-lg text-main px-1 pb-1">
              {isFa ? 'سوالاتی که احتمالاً همین الان در ذهنت هست' : 'Common Questions Answered Simply'}
            </h3>
            {(isFa
              ? [
                  [
                    'من هیچ‌چیزی از ارز دیجیتال بلد نیستم؛ باز هم می‌توانم استفاده کنم؟',
                    'دقیقاً برای همین ساخته شده! به محض ثبت‌نام رایگان، ۱۰,۰۰۰ دلار پول آزمایشی (غیرواقعی) می‌گیرید و وارد «حالت ساده» می‌شوید. می‌توانید با خیال راحت کلیک کنید، از هوش مصنوعی سوال بپرسید و ببینید چطور ربات بدون نیاز به دانش قبلی معامله می‌کند.',
                  ],
                  [
                    'آیا برای شروع باید پول واریز کنم یا کارت بانکی بدهم؟',
                    'نه! ثبت‌نام، تست ربات‌ها، نمودارها و چت هوش مصنوعی ۱۰۰٪ رایگان است. حتی اگر بعدها بخواهید واقعی کار کنید، هیچ پولی به حساب دلارینو نمی‌ریزید — پول در کیف‌پول Trust Wallet گوشی خودتان می‌ماند.',
                  ],
                  [
                    'اگر ربات معامله اشتباه بزند چی؟ ممکن است پولم یک‌دفعه صفر شود؟',
                    'در دلارینو همه موتورها در ابتدا خاموش‌اند تا هیچ کاری بدون اجازه شما نشود. علاوه بر این، می‌توانید سقف بودجه معامله، حد ضرر خودکار و حداکثر ضرر روزانه بگذارید تا جلوی ضرر بزرگ گرفته شود.',
                  ],
                  [
                    'اگر معامله‌ای سود ندهد هم کارمزد ۳٪ می‌گیرید؟',
                    'خیر! کارمزد اشتراک ماهانه صفر است. در حالت واقعی ۳ معامله سودده اول رایگان است و پس از آن فقط ۳٪ از سود واقعی محاسبه می‌شود (اگر سود نکنید هزینه سرور صفر است و ۹۷٪ سود مال خودتان است).',
                  ],
                  [
                    'از کجا مطمئن شوم آمار و سودها واقعی است و ساختگی نیست؟',
                    'در همین صفحه (قبل از ثبت‌نام) بخش «نتایج واقعی و استعلام ۳۰ روزه» باز است. می‌توانید کد کیف‌پول یا کارت سود را وارد کنید تا سابقه واقعی معاملات از سرور چک شود و مشخصات سازنده پروژه هم کاملاً شفاف ثبت شده است.',
                  ],
                  [
                    'اگر با تلگرام وارد شوم یا اپلیکیشن بخواهم چطور کار می‌کند؟',
                    'ربات رسمی تلگرام همه‌چیز را داخل تلگرام به زبان ساده در اختیارتان می‌گذارد و با یک کلیک هم حسابتان را به سایت متصل می‌کند؛ نسخه وب‌اپ موبایل (PWA) و افزونه مرورگر هم رایگان آماده نصب است.',
                  ],
                ]
              : [
                  [
                    'I know zero about crypto trading — can I still use Dollarino?',
                    'Yes! Right after free signup you start in Simple Mode with $10,000 in practice money (not real money). Ask the AI helper in plain words and watch how trades work risk-free before ever touching real money.',
                  ],
                  [
                    'Do I need a credit card or deposit to start?',
                    'No! Signup, practice trading, charts, and AI chat are 100% free. Even when trading live later, you never deposit funds to Dollarino — your money stays in your own Trust Wallet.',
                  ],
                  [
                    'Can the bot trade without permission or wipe out my balance?',
                    'All 5 trading assistants start OFF by default until you switch one on. Plus every position uses automatic Stop-Loss protection and you can set strict daily loss caps.',
                  ],
                  [
                    'Do I pay the 3% fee if a trade loses money?',
                    'Never! There is $0 monthly fee. First 3 profitable live trades are 0% fee, and after that we only take 3% from realized net profits (you keep 97%).',
                  ],
                  [
                    'How can I verify results before creating an account?',
                    'Check the Live Backtests, Public Signals preview, and 30-day Wallet Audit section right above on this page — everything is inspectable without registering.',
                  ],
                  [
                    'Can I control my account from Telegram or my phone?',
                    'Yes! Our Telegram bot mirrors Simple Mode, lets you check balances and toggle bots in 1 tap, and syncs instantly with the web & mobile app.',
                  ],
                ]
            ).map(([q, a], i) => (
              <div key={q} className="surface-soft rounded-2xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setOpenFaq(openFaq === i ? -1 : i)}
                  className="w-full px-4 py-3 flex items-center justify-between text-start text-xs sm:text-sm font-bold text-main gap-2"
                >
                  <span>{q}</span>
                  <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${openFaq === i ? 'rotate-180' : ''}`} />
                </button>
                {openFaq === i && <p className="px-4 pb-3.5 text-xs text-dim leading-relaxed">{a}</p>}
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* Branded Footer */}
      <footer className="border-t hairline py-10 px-4 text-center text-xs text-dim space-y-3 relative overflow-hidden">
        <img
          src="/logo-hd.webp"
          alt=""
          aria-hidden="true"
          className="pointer-events-none select-none mx-auto mb-1 w-14 h-14 object-contain opacity-85"
        />
        <div className="flex items-center justify-center gap-2">
          <span className="font-display font-black text-sm text-main">
            {isFa ? 'دلارینو — پلتفرم ساده و هوشمند ترید ارز دیجیتال' : 'Dollarino — Simple & Safe Crypto Trading Assistant'}
          </span>
        </div>
        <p className="opacity-85">
          {isFa
            ? `تمرین رایگان با پول مجازی + دستیار هوشمند ۲۴/۷ + نگهداری پول در کیف‌پول شخصی Trust Wallet${publicBotInfo.botUsername ? ` · ربات تلگرام @${publicBotInfo.botUsername}` : ''}`
            : `Free Practice Mode · 24/7 AI Assistant · Self-Custodial Trust Wallet${publicBotInfo.botUsername ? ` · @${publicBotInfo.botUsername}` : ''}`}
        </p>
        {(publicBotInfo.botUsername ||
          publicBotInfo.officialChannelInvite ||
          publicBotInfo.signalsChannelInvite ||
          publicBotInfo.resultsChannelInvite ||
          publicBotInfo.communityGroupInvite ||
          publicBotInfo.newsChannelInvite) && (
          <div className="flex flex-wrap items-center justify-center gap-2 max-w-3xl mx-auto">
            {publicBotInfo.botUsername && (
              <a
                href={`https://t.me/${publicBotInfo.botUsername}`}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 rounded-xl surface-soft border hairline text-[11px] font-bold text-main hover:border-[var(--gold)]"
              >
                🤖 {isFa ? 'ربات رسمی دلارینو' : 'Official Bot'} (@{publicBotInfo.botUsername})
              </a>
            )}
            {publicBotInfo.officialChannelInvite && (
              <a
                href={publicBotInfo.officialChannelInvite}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 rounded-xl surface-soft border hairline text-[11px] font-bold text-main hover:border-[var(--gold)]"
              >
                🌟 {isFa ? 'چنل رسمی و اصلی' : 'Official Main'}
              </a>
            )}
            {publicBotInfo.signalsChannelInvite && (
              <a
                href={publicBotInfo.signalsChannelInvite}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 rounded-xl surface-soft border hairline text-[11px] font-bold text-main hover:border-[var(--gold)]"
              >
                01. {isFa ? 'سیگنال دلارینو' : 'Signals'}
              </a>
            )}
            {publicBotInfo.resultsChannelInvite && (
              <a
                href={publicBotInfo.resultsChannelInvite}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 rounded-xl surface-soft border hairline text-[11px] font-bold text-main hover:border-[var(--gold)]"
              >
                02. {isFa ? 'نتایج سیگنال' : 'Results'}
              </a>
            )}
            {publicBotInfo.communityGroupInvite && (
              <a
                href={publicBotInfo.communityGroupInvite}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 rounded-xl surface-soft border hairline text-[11px] font-bold text-main hover:border-[var(--gold)]"
              >
                03. {isFa ? 'گروه کاربران' : 'Community'}
              </a>
            )}
            {publicBotInfo.newsChannelInvite && (
              <a
                href={publicBotInfo.newsChannelInvite}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 rounded-xl surface-soft border hairline text-[11px] font-bold text-main hover:border-[var(--gold)]"
              >
                07. {isFa ? 'اخبار دلارینو' : 'News'}
              </a>
            )}
          </div>
        )}
        <div className="inline-flex flex-wrap items-center justify-center gap-3 px-4 py-2.5 rounded-2xl surface-soft border hairline text-[11px]">
          <span className="font-black text-main">
            {isFa
              ? `طراحی و توسعه ۰ تا ۱۰۰: ${founder?.fullNameFa || 'آوید کیا'} (${founder?.fullNameEn || 'Avid Kiya'})`
              : `Created & Engineered 0-to-100 by ${founder?.fullNameEn || 'Avid Kiya'}`}
          </span>
          {(founder?.telegramUrl || founder?.instagramUrl || founder?.twitterUrl) && <span className="opacity-40">|</span>}
          {founder?.telegramUrl && (
            <a href={founder.telegramUrl} target="_blank" rel="noreferrer" dir="ltr" className="font-bold text-[var(--gold)] hover:underline">
              Telegram: {founder.telegram || founder.telegramUrl}
            </a>
          )}
          {founder?.instagramUrl && (
            <a href={founder.instagramUrl} target="_blank" rel="noreferrer" dir="ltr" className="font-bold text-jade hover:underline">
              Instagram: {founder.instagram || founder.instagramUrl}
            </a>
          )}
          {founder?.twitterUrl && (
            <a href={founder.twitterUrl} target="_blank" rel="noreferrer" dir="ltr" className="font-bold text-brand hover:underline">
              X (Twitter): {founder.twitter || founder.twitterUrl}
            </a>
          )}
        </div>
      </footer>

      {pwaOpen && <PwaInstallModal lang={lang} onClose={() => setPwaOpen(false)} />}
    </div>
  );
}
