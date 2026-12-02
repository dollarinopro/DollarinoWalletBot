import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  Compass,
  Crown,
  Flame,
  Globe,
  HelpCircle,
  KeyRound,
  Layers,
  Lock,
  Moon,
  Play,
  Radar,
  Rocket,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
  Users,
  Wallet,
  Zap,
} from 'lucide-react';
import type { Lang } from '../i18n';
import {
  platformApi,
  type AuthUserProfile,
  type FeatureDocItem,
  type SubscriptionPlanItem,
} from '../lib/platformApi';
import { ChainLogo, DollarinoBrandMark, WalletLogo } from '../components/BrandLogos';
import { LiveTickerBar, type LiveTickerItem } from '../components/LiveTickerBar';

const ICON_MAP: Record<string, typeof Wallet> = {
  wallet: Wallet,
  copy_trade: Users,
  radar: Radar,
  compound: TrendingUp,
  security: ShieldCheck,
  ai: Bot,
  auth: Lock,
  sparkles: Sparkles,
};

const CATEGORY_LABELS: Array<{ id: string; fa: string; en: string }> = [
  { id: 'all', fa: 'همه امکانات', en: 'All Features' },
  { id: 'wallet', fa: 'کیف‌پول و خزانه', en: 'Smart Vaults' },
  { id: 'copy_trade', fa: 'کپی‌ترید ۲۴/۷', en: 'Copy Trade' },
  { id: 'radar', fa: 'رادار میم‌کوین', en: 'DEX Radar' },
  { id: 'compound', fa: 'سود مرکب', en: 'Compound' },
  { id: 'security', fa: 'سپر امنیت', en: 'Security' },
  { id: 'ai', fa: 'همکار AI', en: 'AI Engine' },
  { id: 'auth_subs', fa: 'ورود و اشتراک', en: 'Auth & Billing' },
];

interface TutorialStep {
  step: number;
  id: string;
  icon: typeof Wallet;
  accent: string;
  titleFa: string;
  titleEn: string;
  subtitleFa: string;
  subtitleEn: string;
  summaryFa: string;
  summaryEn: string;
  checklistFa: string[];
  checklistEn: string[];
  tipFa: string;
  tipEn: string;
  ctaType: 'demo' | 'auth' | 'subscribe';
  ctaFa: string;
  ctaEn: string;
}

const ZERO_TO_100_STEPS: TutorialStep[] = [
  {
    step: 1,
    id: 'step-start',
    icon: Rocket,
    accent: 'from-blue-600 to-sky-500',
    titleFa: 'ثبت‌نام یا ورود رایگان و شروع با $1,000 دمو',
    titleEn: 'Free Sign Up / Login & $1,000 Demo Access',
    subtitleFa: 'مرحله ۰ تا ۱۵ — بدون ریسک و بدون نیاز به کارت یا کلید خصوصی',
    subtitleEn: '0% -> 15% · Zero risk, no private keys required',
    summaryFa:
      'با زدن دکمه «ثبت‌نام / ورود (رایگان)» در چند ثانیه با تلگرام، جیمیل (کد تایید یا گوگل) یا کیف‌پول وارد شوید تا بلافاصله حالت «دموی زنده» با $1,000 موجودی مجازی و قیمت‌های واقعی بازار برای شما باز شود.',
    summaryEn:
      'Click "Sign Up / Login (Free)" to register in seconds via Telegram, Gmail OTP, Google, or Web3 wallet — immediately unlocking the $1,000 live-parity Demo terminal.',
    checklistFa: [
      'روی دکمه «ثبت‌نام / ورود (رایگان)» بزنید و حساب خود را بسازید.',
      'بلافاصله به محیط کامل دمو با $1,000 موجودی آزمایشی و داده‌های واقعی بازار دسترسی می‌گیرید.',
      'در بخش تنظیمات می‌توانید تایید دو مرحله‌ای Google Authenticator (2FA) را فعال کنید.',
    ],
    checklistEn: [
      'Click "Sign Up / Login (Free)" and sign in via Gmail OTP, Telegram, or Web3 wallet.',
      'Unlock the full $1,000 live-parity Demo sandbox immediately after signing in.',
      'Enable optional Google Authenticator (TOTP 2FA) in Settings -> Account Security.',
    ],
    tipFa: 'زبان سایت در اولین ورود خودکار با سیستم شما تنظیم می‌شود و هر زمان با دکمه FA/EN قابل تغییر است.',
    tipEn: 'Language auto-detects from your browser/Telegram on first visit and stays switchable anytime.',
    ctaType: 'auth',
    ctaFa: 'ثبت‌نام / ورود (رایگان)',
    ctaEn: 'Sign Up / Login (Free)',
  },
  {
    step: 2,
    id: 'step-wallet',
    icon: Wallet,
    accent: 'from-emerald-600 to-teal-500',
    titleFa: 'اتصال امن کیف‌پول واقعی (Non-Custodial)',
    titleEn: 'Connect Your Real Wallet (Non-Custodial)',
    subtitleFa: 'مرحله ۱۵ تا ۳۵ — دارایی همیشه در ولت خودتان می‌ماند',
    subtitleEn: '15% -> 35% · Your funds never leave your personal wallet',
    summaryFa:
      'کیف‌پول شخصی خود (Trust Wallet، MetaMask، Phantom، TronLink یا OKX) را به برنامه متصل کنید و فقط یک پیام متنی بدون کارمزد گس را امضا کنید تا مالکیت تایید و موجودی واقعی شما در شبکه‌های SOL، ETH، BSC، BASE و TRON رایگان نمایش داده شود.',
    summaryEn:
      'Connect Trust Wallet, MetaMask, Phantom, TronLink, or OKX and sign one gas-free ownership message. Real multi-chain balances sync automatically — completely free with zero private-key sharing.',
    checklistFa: [
      'در هدر بالای برنامه روی کارت کیف‌پول بزنید و شبکه/کیف‌پول خود را انتخاب کنید.',
      'امضای پیام تایید مالکیت (بدون تراکنش مالی و بدون کارمزد) را تایید کنید.',
      'موجودی واقعی توکن‌های شما رایگان و لحظه‌ای در صفحه اصلی نمایش داده می‌شود.',
    ],
    checklistEn: [
      'Click the Wallet badge in the top bar and choose Trust Wallet, MetaMask, Phantom, or TronLink.',
      'Approve the zero-gas ownership signature challenge inside your wallet app.',
      'View live on-chain balances across Solana, Ethereum, BSC, Base & TRON for free.',
    ],
    tipFa: 'اتصال کیف‌پول واقعی و مشاهده موجودی آن‌چین برای همیشه رایگان است و نیاز به اشتراک ندارد.',
    tipEn: 'Connecting real wallets and inspecting live balances is 100% free forever.',
    ctaType: 'auth',
    ctaFa: 'ورود و اتصال کیف‌پول',
    ctaEn: 'Sign In & Link Wallet',
  },
  {
    step: 3,
    id: 'step-vault',
    icon: Layers,
    accent: 'from-indigo-600 to-blue-500',
    titleFa: '۲ خزانه مجزا + استراتژی هوشمند سود مرکب (۷۰/۲۰/۱۰)',
    titleEn: '2 Isolated Sub-Vaults + 70/20/10 Compound Profit Strategy',
    subtitleFa: 'مرحله ۳۵ تا ۵۵ — کنترل کامل سرمایه و استراتژی رشد سود',
    subtitleEn: '35% -> 55% · Strict budget caps & automated compounding',
    summaryFa:
      'در دلارینو هیچ رباتی به کل کیف‌پول شما دسترسی بی‌حساب ندارد! ۲ خزانه مجزا برای کپی‌ترید و رادار میم‌کوین تعریف شده و «سود مرکب» به‌عنوان یک قابلیت و استراتژی هوشمند رشد (۷۰٪ ذخیره امن / ۲۰٪ ربات / ۱۰٪ فرصت‌های ویژه) روی سودهای شما عمل می‌کند.',
    summaryEn:
      'No bot ever gets unlimited access to your wallet. Copy-Trading and DEX Radar each run in their own isolated sub-vault, while the 70/20/10 Compound Strategy automatically reinvests and protects your trading profits.',
    checklistFa: [
      'از صفحه خزانه، موجودی دمو را به عدد دلخواه تنظیم یا بین ساب‌ولت‌ها جابه‌جا کنید.',
      'در تنظیمات، سیاست جلوگیری از خرید تکراری، لغزش مجاز (Slippage) و محافظ Anti-MEV را تنظیم کنید.',
      'در حالت دمو تمام کارمزد دکس، اسلیپیج و گس شبکه دقیقاً مثل حساب واقعی محاسبه می‌شود.',
    ],
    checklistEn: [
      'Set your custom Demo balance or transfer funds across Copy & Radar sub-vaults.',
      'Tune Slippage tolerance, Daily Loss Cap, and Anti-MEV protection in Settings.',
      'Paper Demo mirrors live DEX slippage, swap fees, and network gas identically.',
    ],
    tipFa: 'با «دکمه توقف اضطراری (Kill Switch)» در هر لحظه می‌توانید همه ربات‌ها را یکجا متوقف کنید.',
    tipEn: 'Hit the global Kill Switch anytime to pause all bots and protect capital immediately.',
    ctaType: 'demo',
    ctaFa: 'تست خزانه در دمو',
    ctaEn: 'Try Smart Vault in Demo',
  },
  {
    step: 4,
    id: 'step-copy-radar',
    icon: Radar,
    accent: 'from-cyan-600 to-blue-600',
    titleFa: 'شبیه‌ساز ۳۰ روزه، کپی‌ترید نهنگ‌ها و رادار دکس',
    titleEn: '30-Day Simulator, Whale Copy-Trade & DEX Radar',
    subtitleFa: 'مرحله ۵۵ تا ۷۵ — شکار فرصت‌ها قبل از بقیه',
    subtitleEn: '55% -> 75% · Backtest first, then copy or scalp with precision',
    summaryFa:
      'در بخش تریدرها عملکرد کیف‌پول‌های هوشمند آنتی-MEV را بررسی و با «شبیه‌ساز ۷ و ۳۰ روزه» قبل از ورود سود/ضرر احتمالی را ببینید. سپس با تنظیم حد ضرر (SL)، ۳ حد سود پله‌ای (3-TP) و Trailing Stop کپی‌ترید را روشن کنید یا در «رادار دکس» روی میم‌کوین‌های تازه با امتیاز امنیت بالا کوییک‌اسکالپ بزنید.',
    summaryEn:
      'Filter Anti-MEV smart wallets, run the 7D/30D strategy simulator, and launch Copy-Trade rules with Stop-Loss, 3-Tier Take-Profit & Trailing Stop — or snipe fresh high-score tokens in DEX Radar.',
    checklistFa: [
      'وارد تب «تریدرها» شوید، فیلتر Anti-MEV را بزنید و جزئیات هر تریدر را باز کنید.',
      'مبلغ هر معامله، حد ضرر و ۳ تارگت سود را تنظیم یا از «سبد هوشمند چند تریدر» استفاده کنید.',
      'در تب «رادار دکس» چارت زنده توکن‌ها را ببینید و با یک کلیک Quick Scalp انجام دهید.',
    ],
    checklistEn: [
      'Open Traders tab, filter Copyable Anti-MEV wallets, and run the 30D simulator.',
      'Configure per-trade size, SL, 3-TP targets, or launch a diversified Smart Bundle.',
      'Use DEX Radar live charts and Quick Scalp modal with automatic safety scoring.',
    ],
    tipFa: 'گزینه «Auto-Breakeven بعد از TP1» بعد از رسیدن به اولین سود، حد ضرر را روی نقطه ورود قفل می‌کند!',
    tipEn: 'Enable "Auto-Breakeven after TP1" so trades become risk-free after the first profit target!',
    ctaType: 'demo',
    ctaFa: 'مشاهده تریدرها و رادار',
    ctaEn: 'Explore Traders & Radar',
  },
  {
    step: 5,
    id: 'step-ai-shield',
    icon: ShieldCheck,
    accent: 'from-violet-600 to-purple-500',
    titleFa: 'سپر امنیت آنتی‌راگ و همکار هوشمند چند AI',
    titleEn: 'Anti-Rug Security Shield & Multi-AI Coworker',
    subtitleFa: 'مرحله ۷۵ تا ۹۰ — جلوگیری از ورود به توکن‌های اسکم',
    subtitleEn: '75% -> 90% · Automated honeypot & contract verification',
    summaryFa:
      'قبل از خرید هر توکن، سپر امنیت قرارداد هوشمند را برای هانی‌پات (Honeypot)، مالیات غیرعادی خرید/فروش، قفل بودن نقدینگی و رهاسازی مالکیت بررسی می‌کند. علاوه بر آن، همکار AI و شورای چند مدل هوشمند پورتفوی شما را پایش و در سود مرکب بهینه‌سازی می‌کنند.',
    summaryEn:
      'Every token contract is screened for honeypots, hidden buy/sell taxes, mint authority, and locked liquidity. Meanwhile, the AI Coworker & Multi-AI Council analyze trades and optimize Compound settings.',
    checklistFa: [
      'در تب «سپر امنیت» آدرس هر توکن را وارد یا اسکن دسته‌ای (Batch Scan) انجام دهید.',
      'در تب «همکار AI» تحلیل زنده پوزیشن‌های باز و گزارش نگهبان خواب امن (Sleep-Safe) را ببینید.',
      'در تنظیمات می‌توانید کلید OpenAI، DeepSeek، Anthropic یا Gemini خودتان (BYOAI) را متصل کنید.',
    ],
    checklistEn: [
      'Paste any token address in Security Shield for instant safety & rug-risk breakdown.',
      'Check AI Coworker for portfolio diagnostics and Sleep-Safe Guardian reports.',
      'Optionally connect your own OpenAI, DeepSeek, Anthropic, or Gemini key in Settings.',
    ],
    tipFa: 'سپر امنیت به‌صورت خودکار جلوی کپی شدن توکن‌های مشکوک با امتیاز پایین را می‌گیرد.',
    tipEn: 'Security Shield automatically blocks copy entries whose safety score falls below your threshold.',
    ctaType: 'demo',
    ctaFa: 'تست سپر امنیت و AI',
    ctaEn: 'Test Shield & AI',
  },
  {
    step: 6,
    id: 'step-pro-live',
    icon: Crown,
    accent: 'from-amber-500 to-orange-500',
    titleFa: 'خرید اشتراک با درگاه مستقیم و روشن کردن ربات واقعی ۲۴/۷',
    titleEn: 'Activate Pro via Direct Gateway & Run 24/7 Live Bots',
    subtitleFa: 'مرحله ۹۰ تا ۱۰۰ — پرداخت مستقیم کیف‌پول به کیف‌پول بدون ارسال هش',
    subtitleEn: '90% -> 100% · Direct wallet payment with auto on-chain confirmation',
    summaryFa:
      'پس از اطمینان از استراتژی خود در دمو، اشتراک ۱ ماهه ($10)، ۳ ماهه ($25)، ۶ ماهه ($45) یا ۱ ساله ($80) را انتخاب کنید. پرداخت به‌صورت مستقیم از کیف‌پول شما به کیف‌پول مدیر انجام و به‌طور خودکار روی بلاکچین تشخیص داده می‌شود — بدون نیاز به کپی کردن کد هش! بلافاصله ربات‌های واقعی ۲۴/۷ فعال می‌شوند.',
    summaryEn:
      'Once confident in Demo, choose a 1M ($10), 3M ($25), 6M ($45), or 1Y ($80) plan. Pay directly from your connected wallet with USDT, USDC, ETH, BNB, SOL, or TRX — the gateway auto-verifies on-chain with zero tx-hash input.',
    checklistFa: [
      'پلن مورد نظر (یا کد تخفیف/هدیه) را در پنجره اشتراک انتخاب کنید.',
      'شبکه و توکن دلخواه را برگزینید و انتقال را داخل کیف‌پول خود تایید (امضا) کنید.',
      'در چند ثانیه اشتراک فعال می‌شود و کلید حالت LIVE + ربات‌های ۲۴/۷ باز می‌گردد.',
    ],
    checklistEn: [
      'Pick a plan (1M to 1Y) or redeem a promo/gift code in the Subscription modal.',
      'Choose your preferred chain & token, then approve the transfer inside your wallet.',
      'Auto-verification activates your Pro subscription within seconds — turn on Live Bots!',
    ],
    tipFa: 'پلن ۶ ماهه ($45) معادل ماهانه فقط $7.50 و پلن ۱ ساله ($80) ماهانه فقط $6.67 هزینه دارد!',
    tipEn: 'Save 33% on the 1-Year plan ($6.67/mo) — one good automated trade covers the whole year.',
    ctaType: 'subscribe',
    ctaFa: 'انتخاب پلن و فعال‌سازی Pro',
    ctaEn: 'Choose Plan & Go Live',
  },
];

const FAQS = [
  {
    qFa: 'آیا دلارینو به کلید خصوصی یا ۱۲ کلمه بازیابی (Seed Phrase) من دسترسی دارد؟',
    qEn: 'Does Dollarino ever ask for my private key or seed phrase?',
    aFa: 'خیر، هرگز! دلارینو ۱۰۰٪ Non-Custodial است. در زمان اتصال کیف‌پول فقط امضای پیام متنی بدون کارمزد (برای تایید مالکیت) انجام می‌شود و هر تراکنش در اختیار و کنترل کامل کیف‌پول شخصی خودتان است.',
    aEn: 'Never. Dollarino is 100% non-custodial. Wallet connection uses a zero-gas ownership signature only, and your funds always remain in your own personal wallet.',
  },
  {
    qFa: 'چه بخش‌هایی رایگان هستند و چه زمانی نیاز به اشتراک دارم؟',
    qEn: 'What is free forever vs. what requires a Pro subscription?',
    aFa: 'حالت دموی کامل (با قیمت زنده و محاسبه واقعی اسلیپیج، فی دکس و گس)، شبیه‌ساز ۳۰ روزه، رادار میم‌کوین، سپر امنیت، همکار AI و همچنین اتصال کیف‌پول واقعی برای مشاهده موجودی آن‌چین برای همیشه رایگان هستند. اشتراک فقط برای روشن کردن ربات‌های ترید ۲۴/۷ در حالت واقعی (LIVE) نیاز است.',
    aEn: 'Full live-parity Paper Demo, 30D Simulator, DEX Radar, Security Shield, AI Coworker, and connecting real wallets to inspect live balances are 100% free forever. A Pro plan is only required when enabling 24/7 autonomous bots in LIVE mode.',
  },
  {
    qFa: 'چرا درگاه پرداخت اشتراک نیاز به ارسال کد هش تراکنش ندارد؟',
    qEn: 'How does the Direct Gateway verify my payment without a transaction hash?',
    aFa: 'چون هم کیف‌پول شما به سایت متصل است و هم آدرس دریافت‌کننده مدیر در سیستم ثبت شده، به محض امضای انتقال مستقیم در کیف‌پولتان، سرور انتقال بین آدرس مبدا شما و آدرس مقصد را خودکار روی شبکه بررسی و اشتراک را فعال می‌کند.',
    aEn: 'Because your connected wallet address and the admin receiver address are both known on-chain, the backend automatically scans transfers between them after you sign in your wallet — just like a bank gateway.',
  },
  {
    qFa: 'آیا روی موبایل و داخل مرورگر داخلی Trust Wallet / تلگرام کار می‌کند؟',
    qEn: 'Does it work smoothly on mobile, Trust Wallet DApp browser & Telegram?',
    aFa: 'بله! رابط کاربری تمام صفحات برای موبایل (RTL و LTR)، مرورگر داخلی Trust Wallet و مینی‌اپ تلگرام بهینه‌سازی شده و قابلیت نصب به عنوان PWA روی صفحه اصلی گوشی را هم دارد.',
    aEn: 'Yes! Every page is mobile-first for RTL/LTR, Trust Wallet in-app browser, MetaMask Mobile, and Telegram Mini App — plus installable as a PWA.',
  },
];

export function LandingPage({
  lang,
  theme,
  user,
  tickerItems,
  onToggleLang,
  onToggleTheme,
  onEnterDemo,
  onOpenAuth,
  onOpenSubscribe,
  onOpenAdmin,
}: {
  lang: Lang;
  theme: 'cosmic' | 'paper';
  user: AuthUserProfile | null;
  tickerItems: LiveTickerItem[];
  onToggleLang: () => void;
  onToggleTheme: () => void;
  onEnterDemo: () => void;
  onOpenAuth: (mode?: 'login' | 'register') => void;
  onOpenSubscribe: () => void;
  onOpenAdmin?: () => void;
}) {
  const isFa = lang === 'fa';
  const isLight = theme === 'paper';

  const [docs, setDocs] = useState<FeatureDocItem[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlanItem[]>([]);
  const [version, setVersion] = useState('3.1.0');
  const [siteLock, setSiteLock] = useState<{ enabled: boolean; msgFa: string; msgEn: string }>({
    enabled: false,
    msgFa: '',
    msgEn: '',
  });
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [docSearch, setDocSearch] = useState('');
  const [expandedDocId, setExpandedDocId] = useState<string | null>(null);
  const [activeTutorialStep, setActiveTutorialStep] = useState<number>(1);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  useEffect(() => {
    void platformApi
      .getPublicFeatures()
      .then((res) => {
        setDocs(res.docs || []);
        setPlans(res.plans || []);
        setVersion(res.version || '3.1.0');
        setSiteLock({
          enabled: Boolean(res.siteLockEnabled),
          msgFa: res.maintenanceMessageFa || '',
          msgEn: res.maintenanceMessageEn || '',
        });
      })
      .catch(() => {});
  }, []);

  const filteredDocs = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    return docs.filter((d) => {
      if (activeCategory !== 'all' && d.category !== activeCategory) return false;
      if (!q) return true;
      return (
        d.titleFa.toLowerCase().includes(q) ||
        d.titleEn.toLowerCase().includes(q) ||
        d.summaryFa.toLowerCase().includes(q) ||
        d.summaryEn.toLowerCase().includes(q) ||
        d.detailsFa.toLowerCase().includes(q) ||
        d.detailsEn.toLowerCase().includes(q)
      );
    });
  }, [docs, activeCategory, docSearch]);

  const currentStep = ZERO_TO_100_STEPS.find((s) => s.step === activeTutorialStep) || ZERO_TO_100_STEPS[0];

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const triggerStepCta = (ctaType: TutorialStep['ctaType']) => {
    if (ctaType === 'demo') onEnterDemo();
    else if (ctaType === 'auth') onOpenAuth('register');
    else onOpenSubscribe();
  };

  // Frame styling that guarantees bespoke 3D illustrations look crisp in BOTH Dark AND Light modes
  const mediaFrameClass = isLight
    ? 'rounded-[24px] p-1.5 bg-white/95 border border-slate-900/10 shadow-[0_18px_45px_-20px_rgba(15,23,42,0.22)] overflow-hidden'
    : 'rounded-[24px] p-1 bg-slate-900/70 border border-white/15 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.75)] overflow-hidden';

  return (
    <div dir={isFa ? 'rtl' : 'ltr'} className="min-h-screen app-shell w-full text-main pb-20">
      {/* ==================== TOP FROSTED NAVIGATION ==================== */}
      <header
        className="sticky top-0 z-40 border-b border-[var(--glass-border)] backdrop-blur-2xl"
        style={{ background: 'var(--header-glass)' }}
      >
        <div className="max-w-6xl mx-auto px-3 sm:px-6 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <DollarinoBrandMark size={38} />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-sm sm:text-base font-black tracking-tight truncate">
                  {isFa ? 'دلارینو کوانت پرو' : 'Dollarino Quant OS'}
                </span>
                <span className="text-[10px] font-black num px-2 py-0.5 rounded-full bg-blue-500/12 border border-blue-500/25 text-blue-600 dark:text-sky-300">
                  v4.0
                </span>
              </div>
              <div className="text-[10.5px] text-dim hidden sm:block truncate">
                {isFa
                  ? 'ترمینال کوانت و Perp DEX · ۶ استراتژی نسل جدید · کپی‌ترید نهنگ‌ها · رادار دکس'
                  : 'Pro Quant SuperChart & Perp DEX · 6 Next-Gen Strategies · Smart CopyVault'}
              </div>
            </div>
          </div>

          <nav className="hidden lg:flex items-center gap-1 text-xs font-extrabold text-sub">
            <button
              type="button"
              onClick={() => scrollToSection('landing-showcase')}
              className="px-3 py-1.5 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 hover:text-main transition cursor-pointer"
            >
              {isFa ? 'معرفی سیستم' : 'Overview'}
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('landing-trust')}
              className="px-3 py-1.5 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 hover:text-main transition cursor-pointer"
            >
              {isFa ? 'چرا دلارینو؟' : 'Why Trust Us'}
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('landing-tutorial')}
              className="px-3 py-1.5 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 hover:text-main transition cursor-pointer"
            >
              {isFa ? 'آموزش ۰ تا ۱۰۰' : '0-to-100 Guide'}
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('landing-plans')}
              className="px-3 py-1.5 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 hover:text-main transition cursor-pointer"
            >
              {isFa ? 'پلن‌ها و اشتراک' : 'Pricing'}
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('landing-docs')}
              className="px-3 py-1.5 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 hover:text-main transition cursor-pointer"
            >
              {isFa ? 'مستندات فنی' : 'Docs'}
            </button>
          </nav>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onToggleLang}
              className="h-9 px-2.5 rounded-xl surface-soft border border-[var(--glass-border)] text-[11px] font-black flex items-center gap-1 text-sub hover:text-main transition cursor-pointer"
              title={isFa ? 'Switch to English' : 'تغییر به فارسی'}
            >
              <Globe className="w-3.5 h-3.5 text-blue-500" />
              <span>{isFa ? 'EN' : 'FA'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              className="w-9 h-9 rounded-xl surface-soft border border-[var(--glass-border)] grid place-items-center text-sub hover:text-main transition cursor-pointer"
              title={isFa ? 'تغییر تم روشن / تاریک' : 'Toggle Light / Dark Mode'}
            >
              {theme === 'cosmic' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-blue-600" />}
            </button>

            {user ? (
              <>
                {(user.role === 'owner' || user.role === 'admin') && onOpenAdmin && (
                  <button
                    type="button"
                    onClick={onOpenAdmin}
                    className="inline-flex px-2.5 sm:px-3 h-9 rounded-xl bg-amber-500/18 border border-amber-500/45 text-amber-600 dark:text-amber-300 text-xs font-black items-center gap-1 cursor-pointer"
                  >
                    <Shield className="w-3.5 h-3.5" />
                    <span>{isFa ? 'پنل مدیر' : 'Admin'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onEnterDemo}
                  className="btn-cobalt h-9 px-3.5 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <span>{isFa ? 'ورود به ولت' : 'Open Wallet'}</span>
                  {isFa ? <ArrowLeft className="w-3.5 h-3.5" /> : <ArrowRight className="w-3.5 h-3.5" />}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => onOpenAuth('register')}
                className="btn-cobalt h-9 px-3.5 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{isFa ? 'ثبت‌نام / ورود (رایگان)' : 'Sign Up / Login (Free)'}</span>
              </button>
            )}
          </div>
        </div>

        <LiveTickerBar items={tickerItems} />
      </header>

      {siteLock.enabled && (
        <div className="max-w-6xl mx-auto px-3 sm:px-6 pt-4">
          <div className="panel rounded-2xl p-3.5 border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-200 flex items-center gap-2.5 text-xs font-bold">
            <Lock className="w-4 h-4 shrink-0" />
            <span>{isFa ? siteLock.msgFa : siteLock.msgEn}</span>
          </div>
        </div>
      )}

      {/* ==================== 1. HERO SECTION WITH BESPOKE 3D ARTWORK ==================== */}
      <section className="max-w-6xl mx-auto px-3 sm:px-6 pt-6 sm:pt-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center">
          {/* Editorial Copy + Dual CTA */}
          <div className="lg:col-span-6 space-y-5">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full panel text-[11px] font-black text-blue-600 dark:text-sky-300">
              <span className="w-2 h-2 rounded-full bg-emerald-500 live-dot" />
              <span>
                {isFa
                  ? '۱۰۰٪ غیرامانی (Non-Custodial) · بدون نیاز به کلید خصوصی'
                  : '100% Non-Custodial · Zero Private Keys · Instant Setup'}
              </span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-black leading-[1.18] tracking-tight text-main">
              {isFa ? (
                <>
                  مثل نهنگ‌های حرفه‌ای{' '}
                  <span className="bg-gradient-to-l from-blue-600 via-sky-500 to-emerald-500 bg-clip-text text-transparent">
                    ۲۴/۷ ترید خودکار کن
                  </span>{' '}
                  از داخل کیف‌پول خودت
                </>
              ) : (
                <>
                  Trade Like On-Chain Whales{' '}
                  <span className="bg-gradient-to-r from-blue-600 via-sky-500 to-emerald-500 bg-clip-text text-transparent">
                    24/7 Inside Your Wallet
                  </span>
                </>
              )}
            </h1>

            <p className="text-sm sm:text-base text-sub leading-relaxed max-w-xl">
              {isFa
                ? 'پلتفرم یکپارچه نسل چهارم دلارینو: ترکیب ترمینال حرفه‌ای کوانت و Perp DEX، ۶ استراتژی الگوریتمی کاملاً جدید (AstraPulse، Vortex Squeeze، Chronos VWAP، Aegis Sweep، Helios و Nexus-6X)، کپی‌ترید نهنگ‌ها، رادار دکس، سپر ضداسکم و سود مرکب ۷۰/۲۰/۱۰ در یک ابرکیف‌پول غیرحضانتی.'
                : 'Dollarino Quant OS v4.0 unifies a zero-lookahead Pro Quant SuperChart & Perp DEX, 6 brand-new institutional quant engines (AstraPulse, Vortex Squeeze, Chronos VWAP, Aegis Sweep, Helios & Nexus-6X), Smart CopyVault, DEX Radar, and 70/20/10 Compounding.'}
            </p>

            {/* Primary & Secondary CTAs */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={onEnterDemo}
                className="btn-cobalt px-6 py-3.5 rounded-2xl text-sm font-black flex items-center gap-2 cursor-pointer shadow-lg shadow-blue-600/25"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>
                  {isFa
                    ? 'ورود مستقیم به ترمینال کوانت و ولت (دمو زنده)'
                    : 'Launch Live Quant Terminal & Wallet'}
                </span>
              </button>

              {!user && (
                <button
                  type="button"
                  onClick={() => onOpenAuth('register')}
                  className="panel panel-hover px-5 py-3.5 rounded-2xl text-sm font-black flex items-center gap-2 border-blue-500/35 text-main cursor-pointer"
                >
                  <Lock className="w-4 h-4 text-blue-500" />
                  <span>{isFa ? 'ثبت‌نام / ورود حساب' : 'Sign Up / Login'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={onOpenSubscribe}
                className="panel panel-hover px-5 py-3.5 rounded-2xl text-sm font-black flex items-center gap-2 border-amber-500/40 text-amber-600 dark:text-amber-300 cursor-pointer"
              >
                <Crown className="w-4 h-4" />
                <span>{isFa ? 'اشتراک Pro' : 'Go Pro'}</span>
              </button>
            </div>

            {/* Key Value Pills */}
            <div className="grid grid-cols-3 gap-2 pt-1">
              <div className="panel rounded-2xl p-2.5 text-center">
                <div className="text-sm sm:text-base font-black num text-blue-600 dark:text-sky-300">6+</div>
                <div className="text-[10.5px] font-bold text-dim">{isFa ? 'بلاکچین فعال' : 'Live Chains'}</div>
              </div>
              <div className="panel rounded-2xl p-2.5 text-center">
                <div className="text-sm sm:text-base font-black num text-emerald-600 dark:text-emerald-300">70/20/10</div>
                <div className="text-[10.5px] font-bold text-dim">{isFa ? 'استراتژی سود مرکب' : 'Compound Strategy'}</div>
              </div>
              <div className="panel rounded-2xl p-2.5 text-center">
                <div className="text-sm sm:text-base font-black num text-amber-600 dark:text-amber-300">$6.67/mo</div>
                <div className="text-[10.5px] font-bold text-dim">{isFa ? 'شروع پلن سالانه' : 'Annual Value'}</div>
              </div>
            </div>

            {/* Compatible Wallets Strip */}
            <div className="pt-1 flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold text-dim">
                {isFa ? 'کیف‌پول‌های پشتیبانی‌شده:' : 'Works directly with:'}
              </span>
              {(['trustwallet', 'metamask', 'phantom', 'tronlink', 'okx'] as const).map((w) => (
                <div
                  key={w}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl surface-soft text-[11px] font-bold text-sub"
                >
                  <WalletLogo wallet={w} size={16} />
                  <span className="capitalize">
                    {w === 'trustwallet' ? 'Trust Wallet' : w === 'tronlink' ? 'TronLink' : w}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Bespoke 3D Hero Artwork Card (Looks Crisp in Both Light & Dark Modes!) */}
          <div className="lg:col-span-6 space-y-3">
            <div className={mediaFrameClass}>
              <div className="relative rounded-[20px] overflow-hidden">
                <img
                  src="/images/landing-hero-vault.png"
                  alt="Dollarino Non-Custodial Multi-Chain Smart Vault"
                  className="w-full h-auto aspect-[16/10] object-cover block"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/20 to-transparent" />

                {/* Floating Top Status */}
                <div className="absolute top-3 start-3 end-3 flex items-center justify-between gap-2">
                  <span className="px-3 py-1 rounded-full bg-slate-950/75 backdrop-blur-md border border-white/15 text-[10.5px] font-black text-white flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 live-dot" />
                    {isFa ? 'موتور ابری ۲۴/۷ آماده اجرا' : '24/7 Cloud Execution Ready'}
                  </span>
                  <div className="flex items-center gap-1 bg-slate-950/70 backdrop-blur-md px-2 py-1 rounded-full border border-white/15">
                    {(['solana', 'ethereum', 'bsc', 'tron'] as const).map((c) => (
                      <ChainLogo key={c} chain={c} size={16} />
                    ))}
                  </div>
                </div>

                {/* Floating Bottom Telemetry */}
                <div className="absolute bottom-3 start-3 end-3 grid grid-cols-3 gap-2">
                  <div className="rounded-xl bg-slate-950/75 backdrop-blur-md border border-white/15 p-2.5 text-white">
                    <div className="text-[10px] text-blue-200 font-bold">{isFa ? '۷۰٪ کپی‌ترید' : '70% Copy'}</div>
                    <div className="text-xs sm:text-sm font-black num text-emerald-300 mt-0.5">SL + 3-TP</div>
                  </div>
                  <div className="rounded-xl bg-slate-950/75 backdrop-blur-md border border-white/15 p-2.5 text-white">
                    <div className="text-[10px] text-blue-200 font-bold">{isFa ? '۲۰٪ رادار دکس' : '20% Radar'}</div>
                    <div className="text-xs sm:text-sm font-black num text-sky-300 mt-0.5">Quick Scalp</div>
                  </div>
                  <div className="rounded-xl bg-slate-950/75 backdrop-blur-md border border-white/15 p-2.5 text-white">
                    <div className="text-[10px] text-blue-200 font-bold">{isFa ? '۱۰٪ ذخیره امن' : '10% Shield'}</div>
                    <div className="text-xs sm:text-sm font-black num text-amber-300 mt-0.5">Anti-MEV</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ==================== 2. VISUAL FEATURE BENTO WITH DUAL-THEME ARTWORKS ==================== */}
      <section id="landing-showcase" className="max-w-6xl mx-auto px-3 sm:px-6 pt-12 space-y-5">
        <div className="text-center max-w-2xl mx-auto space-y-1.5">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-500/12 text-blue-600 dark:text-sky-300 text-[11px] font-black">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{isFa ? 'اکوسیستم یکپارچه معاملاتی دلارینو' : 'Complete Autonomous Trading Stack'}</span>
          </span>
          <h2 className="text-xl sm:text-3xl font-black">
            {isFa ? 'هر ابزاری که یک تریدر حرفه‌ای آن‌چین نیاز دارد' : 'Everything You Need in One Smart Wallet'}
          </h2>
          <p className="text-xs sm:text-sm text-dim">
            {isFa
              ? 'از شبیه‌سازی رایگان با دقت واقعی تا اجرای لحظه‌ای ربات‌ها و پرداخت مستقیم بدون واسطه'
              : 'From realistic live-parity backtesting & security screening to instant non-custodial execution'}
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Card A: Copy Trade + DEX Radar + AI Shield */}
          <div className="panel panel-hover rounded-[28px] p-4 sm:p-5 flex flex-col justify-between gap-4">
            <div className={mediaFrameClass}>
              <img
                src="/images/landing-copy-radar.png"
                alt="Copy Trading Radar and Security Shield"
                className="w-full h-48 sm:h-56 object-cover rounded-[18px] block"
              />
            </div>
            <div className="space-y-2.5 px-1">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base sm:text-lg font-black flex items-center gap-2">
                  <Radar className="w-5 h-5 text-blue-500" />
                  <span>{isFa ? 'کپی‌ترید نهنگ‌ها + رادار دکس + سپر AI' : 'Whale Copy-Trade + DEX Radar + AI Shield'}</span>
                </h3>
                <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-300">
                  Anti-MEV
                </span>
              </div>
              <p className="text-xs sm:text-sm text-sub leading-relaxed">
                {isFa
                  ? 'بهترین کیف‌پول‌های برنده را با فیلتر آنتی-MEV انتخاب و با شبیه‌ساز ۳۰ روزه تست کنید. همزمان، رادار دکس میم‌کوین‌های جدید با نقدینگی سالم را شکار می‌کند و سپر امنیت قبل از خرید جلوی هانی‌پات و راگ‌پول را می‌گیرد.'
                  : 'Filter copyable Anti-MEV wallets, test strategies on the 30-day simulator, and catch surging DEX tokens with automated honeypot, tax, and liquidity checks.'}
              </p>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {(isFa
                  ? ['شبیه‌ساز ۷ و ۳۰ روزه', '۳ حد سود + Trailing SL', 'کوییک‌اسکالپ رادار', 'شورای چند AI']
                  : ['7D / 30D Simulator', '3-TP + Trailing SL', 'Quick Scalp', 'Multi-AI Council']
                ).map((tag) => (
                  <span key={tag} className="px-2.5 py-1 rounded-xl surface-soft text-[11px] font-bold text-sub">
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Card B: Direct Wallet-to-Wallet Gateway + Non-Custodial Security */}
          <div className="panel panel-hover rounded-[28px] p-4 sm:p-5 flex flex-col justify-between gap-4">
            <div className={mediaFrameClass}>
              <img
                src="/images/landing-direct-gateway.png"
                alt="Direct Wallet-to-Wallet Payment Gateway"
                className="w-full h-48 sm:h-56 object-cover rounded-[18px] block"
              />
            </div>
            <div className="space-y-2.5 px-1">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base sm:text-lg font-black flex items-center gap-2">
                  <Zap className="w-5 h-5 text-emerald-500" />
                  <span>{isFa ? 'درگاه مستقیم کیف‌پول و تایید خودکار' : 'Direct Wallet Gateway & Auto-Confirm'}</span>
                </h3>
                <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-blue-500/15 text-blue-600 dark:text-sky-300">
                  Zero Hash Input
                </span>
              </div>
              <p className="text-xs sm:text-sm text-sub leading-relaxed">
                {isFa
                  ? 'برای خرید اشتراک، دقیقاً شبیه درگاه بانکی عمل می‌کند: فقط شبکه و توکن (USDT, USDC, ETH, BNB, SOL, TRX) را انتخاب و انتقال را داخل کیف‌پول خود امضا کنید. سرور تراکنش را بین کیف‌پول شما و کیف‌پول مدیر خودکار تشخیص داده و اشتراک را آنی فعال می‌کند.'
                  : 'Subscribe seamlessly like a bank gateway: pick your chain & token (USDT, USDC, ETH, BNB, SOL, TRX) and approve inside your wallet. Auto on-chain detection activates Pro in seconds.'}
              </p>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {(isFa
                  ? ['بدون ارسال کد هش', 'پشتیبانی EVM / SOL / TRON', 'کد تخفیف و هدیه', 'فعال‌سازی آنی']
                  : ['No Tx Hash Needed', 'EVM / SOL / TRON', 'Promo & Gift Codes', 'Instant Activation']
                ).map((tag) => (
                  <span key={tag} className="px-2.5 py-1 rounded-xl surface-soft text-[11px] font-bold text-sub">
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Light/Dark Native Theme Artworks Showcase Strip */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 pt-1">
          {[
            {
              img: isLight ? '/images/light/copytrade-trophy.webp' : '/images/copytrade-trophy.webp',
              titleFa: 'تریدرهای برتر و سبد هوشمند',
              titleEn: 'Verified Traders & Smart Bundles',
              descFa: 'پخش خودکار سرمایه بین چند تریدر برنده با بودجه مجزا و گزارش زنده PnL.',
              descEn: 'Diversify across multiple proven wallets with isolated budget caps.',
            },
            {
              img: isLight ? '/images/light/antirug-shield-dapp.webp' : '/images/antirug-shield-dapp.webp',
              titleFa: 'سپر ضداسکم و نگهبان شبانه',
              titleEn: 'Anti-Rug Shield & Sleep-Safe',
              descFa: 'اسکن خودکار مالیات خرید/فروش، هانی‌پات و قفل نقدینگی قبل از هر خرید.',
              descEn: 'Automated contract screening & Sleep-Safe overnight portfolio protection.',
            },
            {
              img: isLight ? '/images/light/trust-wallet-connect-banner.webp' : '/images/trust-wallet-connect-banner.webp',
              titleFa: 'سازگار با موبایل، دسکتاپ و تلگرام',
              titleEn: 'Mobile, Trust Wallet & Telegram Native',
              descFa: 'ورود یک‌پارچه با تلگرام، جیمیل OTP، گوگل OAuth یا کیف‌پول + تایید 2FA.',
              descEn: 'Unified auth via Telegram, Gmail OTP, Google, or Web3 + Google Authenticator 2FA.',
            },
          ].map((card, i) => (
            <div key={i} className="panel panel-hover rounded-2xl overflow-hidden flex flex-col">
              <div className="h-36 w-full overflow-hidden relative">
                <img src={card.img} alt={isFa ? card.titleFa : card.titleEn} className="w-full h-full object-cover" />
                <div
                  className={`absolute inset-0 bg-gradient-to-t ${
                    isLight ? 'from-white via-white/10 to-transparent' : 'from-[#111b33] via-transparent to-transparent'
                  }`}
                />
              </div>
              <div className="p-4 space-y-1.5 flex-1">
                <h4 className="text-sm font-black">{isFa ? card.titleFa : card.titleEn}</h4>
                <p className="text-xs text-sub leading-relaxed">{isFa ? card.descFa : card.descEn}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ==================== 2B. WHY TRUST DOLLARINO & STRATEGY COMPARISON ==================== */}
      <section id="landing-trust" className="max-w-6xl mx-auto px-3 sm:px-6 pt-14 space-y-8">
        <div className="space-y-4">
          <div className="max-w-2xl space-y-1.5">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-300 text-[11px] font-black">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{isFa ? 'معماری امنیتی و شفافیت کامل' : 'Zero-Custody Trust Architecture'}</span>
            </span>
            <h2 className="text-xl sm:text-3xl font-black">
              {isFa ? 'چرا معامله‌گران به دلارینو اعتماد می‌کنند؟' : 'Why Traders Trust Dollarino Wallet'}
            </h2>
            <p className="text-xs sm:text-sm text-dim">
              {isFa
                ? 'برخلاف ربات‌های امانی تلگرامی که کلید خصوصی شما را نگه می‌دارند، تمام ساختار دلارینو بر پایه ایزوله‌سازی خزانه‌ها و تایید رمزنگاری است.'
                : 'Unlike custodial Telegram bots that hold your private keys, Dollarino isolates capital in capped sub-vaults with verifiable cryptographic security.'}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {[
              {
                icon: Lock,
                color: 'text-emerald-500 bg-emerald-500/12 border-emerald-500/25',
                titleFa: '۱۰۰٪ غیرامانی (بدون Seed)',
                titleEn: '100% Non-Custodial',
                descFa:
                  'هرگز کلمات بازیابی یا کلید خصوصی درخواست نمی‌شود. دارایی شما داخل Trust Wallet، Phantom یا MetaMask خودتان می‌ماند.',
                descEn:
                  'Seed phrases are never requested. Your main assets remain inside your own Trust Wallet, Phantom, or MetaMask.',
              },
              {
                icon: Layers,
                color: 'text-blue-500 bg-blue-500/12 border-blue-500/25',
                titleFa: 'خزانه‌های ایزوله با سقف بودجه',
                titleEn: 'Isolated Risk Sub-Vaults',
                descFa:
                  'خزانه کپی‌ترید و خزانه رادار از کیف‌پول اصلی جدا هستند؛ هیچ رباتی نمی‌تواند بیشتر از بودجه تعیین‌شده معامله باز کند.',
                descEn:
                  'Copy-Trade and DEX Radar vaults are strictly walled off from your main balance with hard per-rule capital caps.',
              },
              {
                icon: KeyRound,
                color: 'text-amber-500 bg-amber-500/12 border-amber-500/25',
                titleFa: 'امضای ضدتکرار + 2FA گوگل',
                titleEn: 'Anti-Replay Nonce + 2FA',
                descFa:
                  'تمامی ورودها با Nonce یک‌بارمصرف EIP-191 / Ed25519 / TIP-191، محدودیت نرخ درخواست و تایید دوعاملی Google Authenticator محافظت می‌شوند.',
                descEn:
                  'Protected by single-use EIP-191 / Ed25519 / TIP-191 nonces, sliding-window rate limits, and optional TOTP 2FA.',
              },
              {
                icon: Zap,
                color: 'text-cyan-500 bg-cyan-500/12 border-cyan-500/25',
                titleFa: 'واقع‌گرایی کامل دمو و Anti-Rug',
                titleEn: 'Live-Parity Demo & Shield',
                descFa:
                  'دموی رایگان با قیمت زنده، اسلیپیج عمق استخر و کارمزد واقعی دکس محاسبه می‌شود و سپر امنیتی پیش از خرید هانی‌پات را رد می‌کند.',
                descEn:
                  'Paper Demo mirrors real AMM pool slippage, DEX swap fees, and gas — while GoPlus blocks honeypot tokens automatically.',
              },
            ].map((item, idx) => (
              <div key={idx} className="panel panel-hover rounded-2xl p-4 space-y-2.5">
                <span className={`w-10 h-10 rounded-xl border grid place-items-center ${item.color}`}>
                  <item.icon className="w-5 h-5" />
                </span>
                <h3 className="text-sm font-black">{isFa ? item.titleFa : item.titleEn}</h3>
                <p className="text-xs text-sub leading-relaxed">{isFa ? item.descFa : item.descEn}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Strategy Comparison Matrix */}
        <div className="panel rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-base sm:text-xl font-black flex items-center gap-2">
                <TrendingUp className="w-5 h-5 text-blue-500" />
                <span>{isFa ? 'مقایسه ۳ موتور و استراتژی اصلی دلارینو' : 'Dollarino Strategy Comparison Matrix'}</span>
              </h3>
              <p className="text-xs text-dim mt-0.5">
                {isFa
                  ? 'بر اساس سبک ریسک و هدف معاملاتی خود، بهترین موتور (یا ترکیب هر سه) را انتخاب کنید.'
                  : 'Choose the right execution engine — or combine all three with strict capital isolation.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {[
              {
                badgeFa: 'کپی‌ترید هوشمند Anti-MEV',
                badgeEn: 'Anti-MEV Copy-Trade',
                accent: 'border-blue-500/35 bg-blue-500/8',
                riskFa: 'متعادل · مدیریت‌شده',
                riskEn: 'Balanced · Managed',
                idealFa: 'دنبال‌کردن خودکار نهنگ‌های تاییدشده بدون نیاز به رصد مداوم چارت',
                idealEn: 'Hands-free mirroring of high-copyability on-chain smart wallets',
                mechanicsFa: 'ادغام اجماع چند کیف‌پول + SL محافظتی + ۳ تارگت سود (TP1/2/3) + Auto-Breakeven',
                mechanicsEn: 'Multi-wallet consensus merge + SL + 3-Tier TP + Auto-Breakeven',
              },
              {
                badgeFa: 'رادار زنده میم‌کوین (Quick Scalp)',
                badgeEn: 'Live DEX Radar Quick Scalp',
                accent: 'border-cyan-500/35 bg-cyan-500/8',
                riskFa: 'پرنوسان · شکارچی مومنتوم',
                riskEn: 'High-Momentum · Fast Scalp',
                idealFa: 'ورود سریع به توکن‌های ترند Solana / EVM / BSC / Base با فیلتر نقدینگی و امنیت',
                idealEn: 'Fast entries on trending Solana / EVM pools screened for safety & liquidity',
                mechanicsFa: 'تحلیل چارت لحظه‌ای + اسکن GoPlus + خرید با USDT/USDC/SOL/ETH یا هر توکن ولت',
                mechanicsEn: 'Live pool charts + GoPlus scan + swap from USDT, USDC, SOL, ETH or any SPL/ERC20',
              },
              {
                badgeFa: 'استراتژی سود مرکب ۷۰/۲۰/۱۰',
                badgeEn: '70/20/10 Compound Strategy',
                accent: 'border-emerald-500/35 bg-emerald-500/8',
                riskFa: 'رشد تدریجی · قفل سرمایه',
                riskEn: 'Compounding · Reserve Shield',
                idealFa: 'تبدیل سودهای کوتاه‌مدت به رشد مرکب پایدار با حفظ پشتوانه و مدارشکن ضرر روزانه',
                idealEn: 'Growing active stake systematically while shielding reserve capital & daily drawdown',
                mechanicsFa: 'تخصیص خودکار سود بین سرمایه فعال و پشتوانه امن + Trailing Profit-Lock',
                mechanicsEn: 'Dynamic profit split between active stake & reserve shield + Trailing Profit-Lock',
              },
            ].map((st, i) => (
              <div key={i} className={`rounded-2xl p-4 border space-y-2.5 ${st.accent}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-black text-main">{isFa ? st.badgeFa : st.badgeEn}</span>
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-full surface-soft text-sub shrink-0">
                    {isFa ? st.riskFa : st.riskEn}
                  </span>
                </div>
                <p className="text-xs text-sub leading-relaxed">{isFa ? st.idealFa : st.idealEn}</p>
                <div className="pt-2 border-t border-[var(--glass-border)] text-[11px] font-bold text-dim leading-relaxed">
                  {isFa ? st.mechanicsFa : st.mechanicsEn}
                </div>
              </div>
            ))}
          </div>

          {/* Key Execution Concepts Mini-Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
            {[
              {
                tFa: 'قفل سود خودکار (Breakeven)',
                tEn: 'Auto-Breakeven After TP1',
                dFa: 'به‌محض رسیدن به تارگت اول، حد ضرر روی نقطه ورود قفل می‌شود تا معامله ریسک‌فری شود.',
                dEn: 'Moves Stop-Loss to entry once TP1 hits so remaining upside runs risk-free.',
              },
              {
                tFa: 'سواپ با هر دارایی کیف‌پول',
                tEn: 'Trade Any Held Asset',
                dFa: 'اسکن کامل SOL، USDT، USDC و همه توکن‌های SPL/Token-2022/ERC20 با ساخت مستقیم مسیر DEX.',
                dEn: 'Scans SOL, USDT, USDC & SPL/Token-2022/ERC20 balances and builds direct DEX routes.',
              },
              {
                tFa: 'همگام‌سازی بین‌دستگاهی + ربات',
                tEn: 'Cross-Device & Bot Sync',
                dFa: 'لینک کیف‌پول روی یک دستگاه یا ربات تلگرام، اکانت شما را روی همه دستگاه‌ها همگام نگه می‌دارد.',
                dEn: 'Wallet links persist to your server account across desktop, mobile & Telegram Mini App.',
              },
              {
                tFa: 'توقف اضطراری ۱ کلیکی',
                tEn: 'Global Kill Switch',
                dFa: 'در یک لحظه کل موتور ۲۴/۷ و ربات‌های فعال را متوقف و کلید نشست را باطل می‌کند.',
                dEn: 'Instantly pauses all active bots and revokes session keys with one tap.',
              },
            ].map((c, idx) => (
              <div key={idx} className="rounded-xl surface-soft border border-[var(--glass-border)] p-3 space-y-1">
                <div className="text-xs font-black text-main">{isFa ? c.tFa : c.tEn}</div>
                <p className="text-[11px] text-dim leading-relaxed">{isFa ? c.dFa : c.dEn}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ==================== 3. INTERACTIVE 0-TO-100 TUTORIAL ==================== */}
      <section id="landing-tutorial" className="max-w-6xl mx-auto px-3 sm:px-6 pt-14 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-300 text-[11px] font-black">
              <Compass className="w-3.5 h-3.5" />
              <span>{isFa ? 'مسیر کامل از صفر تا اولین معامله واقعی' : 'Complete 0-to-100 Onboarding Guide'}</span>
            </span>
            <h2 className="text-xl sm:text-3xl font-black mt-2">
              {isFa ? 'آموزش ۰ تا ۱۰۰ کار با دلارینو ولت (در ۶ قدم ساده)' : '0-to-100 Dollarino Playbook in 6 Simple Steps'}
            </h2>
          </div>
          <div className="text-xs font-bold text-dim">
            {isFa ? `مرحله ${activeTutorialStep} از ۶` : `Step ${activeTutorialStep} of 6`}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left: 6 Interactive Step Tabs */}
          <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
            {ZERO_TO_100_STEPS.map((st) => {
              const Icon = st.icon;
              const active = st.step === activeTutorialStep;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setActiveTutorialStep(st.step)}
                  className={`w-full text-start p-3.5 rounded-2xl border transition flex items-center gap-3 cursor-pointer ${
                    active
                      ? 'panel border-blue-500/60 ring-2 ring-blue-500/20 shadow-md'
                      : 'surface-soft border-[var(--glass-border)] hover:border-[var(--line-strong)]'
                  }`}
                >
                  <span
                    className={`w-10 h-10 rounded-xl bg-gradient-to-br ${st.accent} text-white grid place-items-center shrink-0 font-black text-sm shadow-sm`}
                  >
                    <Icon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-black text-blue-600 dark:text-sky-300 num">
                      {isFa ? `قدم ${st.step}` : `STEP 0${st.step}`}
                    </div>
                    <div className="text-xs sm:text-sm font-black truncate">{isFa ? st.titleFa : st.titleEn}</div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right: Active Step Detailed Walkthrough */}
          <div className="lg:col-span-7 panel rounded-[28px] p-5 sm:p-7 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <span
                  className={`w-12 h-12 rounded-2xl bg-gradient-to-br ${currentStep.accent} text-white grid place-items-center shadow-md shrink-0`}
                >
                  <currentStep.icon className="w-6 h-6" />
                </span>
                <div>
                  <div className="text-[11px] font-black text-blue-600 dark:text-sky-300">
                    {isFa ? currentStep.subtitleFa : currentStep.subtitleEn}
                  </div>
                  <h3 className="text-base sm:text-xl font-black mt-0.5">
                    {isFa ? currentStep.titleFa : currentStep.titleEn}
                  </h3>
                </div>
              </div>
              <span className="text-xs font-black num px-3 py-1 rounded-full surface-soft">
                {Math.round((currentStep.step / 6) * 100)}%
              </span>
            </div>

            {/* Progress Bar */}
            <div className="w-full h-2 rounded-full surface-soft overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-blue-600 to-emerald-500 transition-all duration-300"
                style={{ width: `${Math.round((currentStep.step / 6) * 100)}%` }}
              />
            </div>

            <p className="text-xs sm:text-sm text-sub leading-relaxed">
              {isFa ? currentStep.summaryFa : currentStep.summaryEn}
            </p>

            {/* Step Action Checklist */}
            <div className="surface-soft rounded-2xl p-4 space-y-2.5">
              <div className="text-xs font-black text-main flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                <span>{isFa ? 'مراحل دقیق انجام کار:' : 'Exact Action Checklist:'}</span>
              </div>
              <ul className="space-y-2">
                {(isFa ? currentStep.checklistFa : currentStep.checklistEn).map((line, i) => (
                  <li key={i} className="flex items-start gap-2.5 text-xs sm:text-sm text-sub">
                    <span className="w-5 h-5 rounded-full bg-blue-500/15 text-blue-600 dark:text-sky-300 text-[10px] font-black grid place-items-center shrink-0 mt-0.5 num">
                      {i + 1}
                    </span>
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Pro Tip */}
            <div className="rounded-2xl p-3.5 bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-200 flex items-start gap-2.5">
              <Award className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
              <span>
                <strong>{isFa ? 'نکته حرفه‌ای: ' : 'Pro Tip: '}</strong>
                {isFa ? currentStep.tipFa : currentStep.tipEn}
              </span>
            </div>

            {/* Step Navigation + Action */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={activeTutorialStep <= 1}
                  onClick={() => setActiveTutorialStep((s) => Math.max(1, s - 1))}
                  className="px-3.5 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs font-bold disabled:opacity-40 cursor-pointer"
                >
                  {isFa ? 'مرحله قبل' : 'Previous'}
                </button>
                <button
                  type="button"
                  disabled={activeTutorialStep >= 6}
                  onClick={() => setActiveTutorialStep((s) => Math.min(6, s + 1))}
                  className="px-3.5 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs font-bold disabled:opacity-40 cursor-pointer"
                >
                  {isFa ? 'مرحله بعد' : 'Next Step'}
                </button>
              </div>

              <button
                type="button"
                onClick={() => triggerStepCta(currentStep.ctaType)}
                className="btn-cobalt px-5 py-2.5 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <span>{isFa ? currentStep.ctaFa : currentStep.ctaEn}</span>
                {isFa ? <ArrowLeft className="w-3.5 h-3.5" /> : <ArrowRight className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ==================== 4. FREE vs PRO + CONVERSION PRICING ==================== */}
      <section id="landing-plans" className="max-w-6xl mx-auto px-3 sm:px-6 pt-14 space-y-6">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300 text-[11px] font-black">
            <Flame className="w-3.5 h-3.5" />
            <span>{isFa ? 'شروع رایگان · ارتقا فقط هنگام ترید زنده' : 'Free Forever to Test · Upgrade Only for Live Bots'}</span>
          </span>
          <h2 className="text-xl sm:text-3xl font-black">
            {isFa ? 'پلن‌های اشتراک و درگاه مستقیم کیف‌پول' : 'Choose Your Pro Plan — Direct Wallet Checkout'}
          </h2>
          <p className="text-xs sm:text-sm text-dim">
            {isFa
              ? 'فقط یک معامله خودکار موفق یا جلوگیری از یک توکن اسکم هزینه کل یک سال اشتراک را برمی‌گرداند.'
              : 'Avoiding a single bad rug or catching one automated whale entry pays for an entire year.'}
          </p>
        </div>

        {/* Free vs Pro Comparison */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="panel rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-base font-black">{isFa ? 'طرح رایگان همیشگی (دمو + رصد ولت)' : 'Forever Free (Demo + Real Viewer)'}</span>
              <span className="px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 text-xs font-black">
                $0
              </span>
            </div>
            <ul className="space-y-2 text-xs sm:text-sm text-sub">
              {[
                isFa ? 'حالت دموی واقعی با موجودی دلخواه و اسلیپیج/فی/گس دقیق' : 'Full Paper Demo with custom balance & live DEX fee parity',
                isFa ? 'اتصال کیف‌پول واقعی و نمایش رایگان موجودی چندشبکه‌ای' : 'Connect real wallets & view live multi-chain balances free',
                isFa ? 'شبیه‌ساز ۳۰ روزه، رادار میم‌کوین، سپر امنیت و همکار AI' : '30D Simulator, DEX Radar, Security Shield & AI Coworker',
              ].map((line, i) => (
                <li key={i} className="flex items-start gap-2">
                  <Check className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={user ? onEnterDemo : () => onOpenAuth('register')}
              className="w-full py-3 rounded-2xl surface-soft border border-[var(--glass-border)] hover:border-emerald-500/50 text-xs font-black transition cursor-pointer"
            >
              {user
                ? isFa
                  ? 'ورود به دمو و کیف‌پول'
                  : 'Open Demo & Wallet'
                : isFa
                  ? 'ثبت‌نام / ورود (رایگان)'
                  : 'Sign Up / Login (Free)'}
            </button>
          </div>

          <div className="panel rounded-3xl p-5 sm:p-6 space-y-4 border-blue-500/45 ring-1 ring-blue-500/20">
            <div className="flex items-center justify-between">
              <span className="text-base font-black flex items-center gap-2">
                <Crown className="w-4 h-4 text-amber-500" />
                {isFa ? 'اشتراک ربات‌های واقعی ۲۴/۷ (Pro)' : '24/7 Live Autonomous Bots (Pro)'}
              </span>
              <span className="px-3 py-1 rounded-full bg-blue-500/15 text-blue-600 dark:text-sky-300 text-xs font-black">
                {isFa ? 'از $۶.۶۷ / ماه' : 'From $6.67 / mo'}
              </span>
            </div>
            <ul className="space-y-2 text-xs sm:text-sm text-sub">
              {[
                isFa ? 'اجرای زنده ۲۴/۷ کپی‌ترید نهنگ‌ها، رادار و کوییک‌اسکالپ روی بلاکچین' : 'Live 24/7 Copy-Trade, DEX Radar & Quick-Scalp execution',
                isFa ? 'مدیریت خودکار SL / ۳-TP، Trailing Stop و سود مرکب ۷۰/۲۰/۱۰' : 'Automated SL / 3-TP, Trailing Stop & 70/20/10 Compounding',
                isFa ? 'درگاه مستقیم ولت با USDT, USDC, ETH, BNB, SOL, TRX و کد تخفیف' : 'Direct wallet gateway with USDT, USDC, ETH, BNB, SOL, TRX & promos',
              ].map((line, i) => (
                <li key={i} className="flex items-start gap-2">
                  <Check className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={onOpenSubscribe}
              className="w-full py-3 rounded-2xl btn-cobalt text-xs font-black cursor-pointer"
            >
              {isFa ? 'خرید اشتراک و فعال‌سازی آنی' : 'Upgrade to Pro Now'}
            </button>
          </div>
        </div>

        {/* 4-Tier Pricing Cards */}
        {plans.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {plans.map((p) => {
              const highlight = p.id === '6m';
              const best = p.id === '1y';
              const months = Math.max(1, Math.round(p.durationDays / 30));
              const perMonth = (p.priceUsd / months).toFixed(2).replace(/\.00$/, '');
              return (
                <div
                  key={p.id}
                  className={`panel panel-hover rounded-3xl p-5 flex flex-col justify-between gap-4 ${
                    highlight
                      ? 'border-blue-500/65 ring-2 ring-blue-500/25'
                      : best
                        ? 'border-amber-500/50 ring-1 ring-amber-500/20'
                        : ''
                  }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-black">{isFa ? p.nameFa : p.nameEn}</span>
                      {(isFa ? p.badgeFa : p.badgeEn) && (
                        <span
                          className={`text-[10px] font-black px-2.5 py-0.5 rounded-full ${
                            highlight
                              ? 'bg-blue-500 text-white'
                              : best
                                ? 'bg-amber-500 text-slate-950'
                                : 'bg-blue-500/12 text-blue-600 dark:text-sky-300'
                          }`}
                        >
                          {isFa ? p.badgeFa : p.badgeEn}
                        </span>
                      )}
                    </div>
                    <div className="flex items-baseline gap-1.5" dir="ltr">
                      <span className="text-3xl font-black num">${p.priceUsd}</span>
                      <span className="text-xs text-dim num">
                        / {p.durationDays} {isFa ? 'روز' : 'days'}
                      </span>
                    </div>
                    <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-300 num">
                      {isFa ? (
                        <>
                          فقط <span dir="ltr">${perMonth}</span> در ماه
                        </>
                      ) : (
                        `Only $${perMonth} / month`
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenSubscribe}
                    className={`w-full py-2.5 rounded-xl text-xs font-black cursor-pointer transition ${
                      highlight || best
                        ? 'btn-cobalt'
                        : 'surface-soft border border-[var(--glass-border)] hover:border-blue-500/50'
                    }`}
                  >
                    {isFa ? 'انتخاب و پرداخت مستقیم' : 'Select & Pay via Wallet'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ==================== 5. LIVING FEATURE DOCUMENTATION ==================== */}
      <section id="landing-docs" className="max-w-6xl mx-auto px-3 sm:px-6 pt-14 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-xl sm:text-2xl font-black flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-blue-500" />
              <span>{isFa ? 'مستندات جامع فنی و کاتالوگ امکانات' : 'Living Feature Documentation'}</span>
            </h2>
            <p className="text-xs sm:text-sm text-dim mt-0.5">
              {isFa
                ? 'تمامی ماژول‌های فعلی و مستندات آپدیت‌های بعدی به‌صورت پویا از پنل مدیریت بروزرسانی می‌شوند.'
                : 'Complete documentation of every active capability — dynamically extensible from the Admin Panel.'}
            </p>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-dim absolute top-1/2 -translate-y-1/2 start-3" />
            <input
              type="text"
              value={docSearch}
              onChange={(e) => setDocSearch(e.target.value)}
              placeholder={isFa ? 'جستجو در مستندات...' : 'Search docs...'}
              className="w-full ps-9 pe-3 py-2.5 rounded-xl field text-xs"
            />
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {CATEGORY_LABELS.map((cat) => {
            const active = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap border transition cursor-pointer ${
                  active
                    ? 'bg-blue-500 text-white border-blue-500 shadow-sm'
                    : 'surface-soft border-[var(--glass-border)] text-sub hover:text-main'
                }`}
              >
                {isFa ? cat.fa : cat.en}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredDocs.map((doc) => {
            const Icon = ICON_MAP[doc.icon] || Layers;
            const expanded = expandedDocId === doc.id;
            return (
              <article key={doc.id} className="panel panel-hover rounded-2xl p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-3 min-w-0">
                    <span className="w-10 h-10 rounded-xl bg-blue-500/12 border border-blue-500/25 grid place-items-center text-blue-600 dark:text-sky-300 shrink-0">
                      <Icon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-sm font-black leading-snug">{isFa ? doc.titleFa : doc.titleEn}</h3>
                      <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                        <span className="text-[10px] font-black num px-2 py-0.5 rounded-full surface-soft text-dim">
                          {doc.version}
                        </span>
                        {doc.badge && (
                          <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-300">
                            {doc.badge}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setExpandedDocId(expanded ? null : doc.id)}
                    className="p-1.5 rounded-lg surface-soft text-dim hover:text-main transition cursor-pointer shrink-0"
                    aria-label="Toggle details"
                  >
                    <ChevronDown className={`w-4 h-4 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                  </button>
                </div>

                <p className="text-xs text-sub leading-relaxed">{isFa ? doc.summaryFa : doc.summaryEn}</p>

                {expanded && (
                  <div className="pt-2.5 border-t border-[var(--glass-border)] text-xs text-dim leading-relaxed whitespace-pre-line">
                    {isFa ? doc.detailsFa : doc.detailsEn}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {/* ==================== 6. FREQUENTLY ASKED QUESTIONS ==================== */}
      <section className="max-w-6xl mx-auto px-3 sm:px-6 pt-12 space-y-4">
        <h2 className="text-xl sm:text-2xl font-black flex items-center gap-2">
          <HelpCircle className="w-5 h-5 text-blue-500" />
          <span>{isFa ? 'سوالات متداول کاربران' : 'Frequently Asked Questions'}</span>
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {FAQS.map((item, idx) => {
            const open = openFaqIdx === idx;
            return (
              <div key={idx} className="panel rounded-2xl p-4 space-y-2">
                <button
                  type="button"
                  onClick={() => setOpenFaqIdx(open ? null : idx)}
                  className="w-full flex items-center justify-between gap-2 text-start text-xs sm:text-sm font-black cursor-pointer"
                >
                  <span>{isFa ? item.qFa : item.qEn}</span>
                  <ChevronDown className={`w-4 h-4 text-dim shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
                </button>
                {open && (
                  <p className="text-xs text-sub leading-relaxed pt-2 border-t border-[var(--glass-border)]">
                    {isFa ? item.aFa : item.aEn}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* ==================== 7. CLOSING CONVERSION BANNER & FOOTER ==================== */}
      <section className="max-w-6xl mx-auto px-3 sm:px-6 pt-12">
        <div className="ios-vault-card rounded-[28px] p-6 sm:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
          <div className="space-y-2 max-w-xl">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-black text-emerald-300">
              <KeyRound className="w-3.5 h-3.5" />
              <span>{isFa ? 'آماده تجربه ترید هوشمند بدون ریسک هستید؟' : 'Ready for Risk-Free Smart On-Chain Trading?'}</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-white">
              {isFa
                ? 'همین حالا وارد دمو شوید یا اشتراک ربات ۲۴/۷ خود را فعال کنید'
                : 'Jump Into the Free Demo or Unlock 24/7 Live Bots Today'}
            </h2>
            <p className="text-xs sm:text-sm text-blue-100/80">
              {isFa
                ? 'ورود سریع با تلگرام، جیمیل یا کیف‌پول — پرداخت مستقیم بدون ارسال کد هش.'
                : 'Instant sign-in via Telegram, Gmail, or Web3 Wallet — zero-hash direct gateway.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={user ? onEnterDemo : () => onOpenAuth('register')}
              className="px-5 py-3 rounded-2xl bg-white text-slate-950 font-black text-xs sm:text-sm flex items-center gap-2 shadow-lg cursor-pointer hover:brightness-95 transition"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>
                {user
                  ? isFa
                    ? 'ورود به کیف‌پول و دمو'
                    : 'Open Wallet & Demo'
                  : isFa
                    ? 'ثبت‌نام / ورود (رایگان)'
                    : 'Sign Up / Login (Free)'}
              </span>
            </button>
            <button
              type="button"
              onClick={onOpenSubscribe}
              className="btn-cobalt px-5 py-3 rounded-2xl text-xs sm:text-sm font-black flex items-center gap-2 cursor-pointer"
            >
              <Crown className="w-4 h-4" />
              <span>{isFa ? 'خرید اشتراک Pro' : 'Get Pro Plan'}</span>
            </button>
          </div>
        </div>
      </section>

      <footer className="max-w-6xl mx-auto px-3 sm:px-6 pt-8">
        <div className="panel rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 text-xs text-dim">
          <div className="flex items-center gap-2.5">
            <DollarinoBrandMark size={28} />
            <span className="font-black text-main">{isFa ? 'دلارینو ولت' : 'Dollarino Wallet'}</span>
            <span className="num">v{version}</span>
          </div>
          <div className="flex items-center gap-4 font-bold">
            <button
              type="button"
              onClick={user ? onEnterDemo : () => onOpenAuth('register')}
              className="hover:text-main cursor-pointer"
            >
              {isFa ? 'ثبت‌نام / ورود (رایگان)' : 'Sign Up / Login (Free)'}
            </button>
            <button type="button" onClick={onOpenSubscribe} className="hover:text-main cursor-pointer">
              {isFa ? 'اشتراک و درگاه' : 'Subscriptions'}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
