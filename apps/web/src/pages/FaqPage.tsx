import { useEffect, useState } from 'react';
import { ChevronDown, ShieldCheck, Sparkles } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Lang } from '../lib/i18n';

export function FaqPage({ lang }: { lang: Lang }) {
  const isFa = lang === 'fa';
  const [open, setOpen] = useState<number | null>(0);
  const [botHandle, setBotHandle] = useState('');
  const [channelHandle, setChannelHandle] = useState('');

  useEffect(() => {
    apiFetch<{ telegramBotUsername?: string; officialChannel?: string }>('/api/auth/providers')
      .then((r) => {
        const b = (r.telegramBotUsername || '').replace(/^@/, '');
        const ch = (r.officialChannel || '').replace(/^@/, '');
        if (b) setBotHandle(`@${b}`);
        if (ch) setChannelHandle(`@${ch}`);
      })
      .catch(() => {});
  }, []);

  const botDisplayFa = botHandle ? `ربات ${botHandle}` : 'ربات تلگرام متصل سیستم';
  const botDisplayEn = botHandle ? botHandle : 'the connected Telegram bot';
  const channelDisplayFa = channelHandle ? `کانال ${channelHandle}` : 'کانال رسمی معرفی‌شده در پنل';
  const channelDisplayEn = channelHandle ? channelHandle : 'the official channel configured by Admin';

  const tutorials = isFa
    ? [
        {
          img: '/images/smart-wallet-radar.webp',
          badge: 'آموزش ۱ · کپی‌ترید هوشمند ولت‌ها V2',
          title: 'شکار نهنگ‌ها، باکس مارجین ایزوله و خزانه ۲۴/۷',
          steps: [
            '۱. در صفحه «کپی‌ترید و اتصال»، از لیست «۱۰ تریدر برتر» یا تب «ولت‌های دلخواه من» آدرس ولت را انتخاب کنید (فقط خریدهای بعد از فالو کپی می‌شوند).',
            '۲. با «تنظیم قوانین پرو» برای هر تریدر باکس سرمایه مستقل، سقف ضرر روزانه، TP1/2/3 + Moonbag، SL و Break-Even بگذارید و «بک‌تست ۷ روزه» بگیرید.',
            '۳. حالت اجرا را بین «Trust 1-Click» (تایید داخل تراست‌ولت شما) یا «خزانه ۲۴/۷» (سوآپ خودکار با کلید خصوصی قابل بک‌آپ) انتخاب کنید.',
          ],
        },
        {
          img: '/images/antirug-shield-dapp.webp',
          badge: 'آموزش ۲ · سپر ضدراگ و Multi-DApp Trust Wallet',
          title: 'بررسی قرارداد توکن و سوآپ مستقیم در صرافی‌های DEX',
          steps: [
            '۱. در صفحه «DEX و تراست‌ولت» هر توکنی را جستجو کنید و دکمه «DAppهای شبکه + ضدراگ» را بزنید.',
            '۲. سپر ۳ منبعی (GoPlus + Honeypot.is + RugCheck) امتیاز امنیت ۰ تا ۹۵، مالیات خرید/فروش، مجوز Mint و قفل نقدینگی را نشان می‌دهد.',
            '۳. بهترین DEX همان شبکه (Jupiter، Uniswap، PancakeSwap، 1inch، STON.fi، SunSwap، Cetus) را با یک کلیک داخل مرورگر Trust Wallet باز کنید.',
          ],
        },
        {
          img: '/images/my-ai-brain.webp',
          badge: 'آموزش ۳ · ۵ موتور معاملاتی هم‌زمان + چت AI و چارت',
          title: 'هوش مصنوعی دلارینو، هوش مصنوعی من و استراتژی شکار',
          steps: [
            '۱. «هوش مصنوعی دلارینو» برای ترید کاملاً خودکار است و فقط با انتخاب سطح ریسک معامله می‌کند.',
            '۲. در تب «هوش مصنوعی من»، مثل چت معمولی به AI استراتژی و اندیکاتورهای خودتان را یاد بدهید تا دقیقاً مثل شما ترید کند.',
            `۳. از دکمه شناور پایین صفحه یا دستور /ai در ${botDisplayFa} عکس چارت بفرستید تا ورود، SL و ۳ تارگت استخراج شود.`,
          ],
        },
        {
          img: '/images/trust-wallet-connect-banner.webp',
          badge: 'آموزش ۴ · اتصال Trust Wallet و کارت سود',
          title: 'اتصال Trust Wallet، شبیه‌ساز دمو قابل تنظیم و صدور کارت سود تاییدشده',
          steps: [
            '۱. کیف‌پول Trust Wallet را با امضای استاندارد Web3 وصل کنید یا با شبیه‌ساز دمو قابل تنظیم (\u2066$50\u2069 تا \u2066$10M\u2069) رایگان تمرین کنید.',
            '۲. حالت دلخواه را انتخاب کنید: «تایید دستی» (امضای خودتان در تراست‌ولت) یا «تمام‌اتوترید ۲۴/۷» با Agent Key و Copy-Vault.',
            '۳. از تمام معاملات Perp DEX، کپی‌ترید V2 و شبیه‌ساز می‌توانید کارت سود تاییدشده PNG بگیرید و با شناسه اختصاصی در تلگرام به اشتراک بگذارید.',
          ],
        },
        {
          img: '/images/referral-invite-banner.webp?v=1166',
          badge: 'آموزش ۵ · باشگاه دعوت و اعتبار پیش‌پرداخت کارمزد ۳٪',
          title: 'ساخت بنر اختصاصی دعوت و کسب اعتبار کارمزد بدون اشتراک',
          steps: [
            '۱. از بخش «کارمزد ۳٪ و خزانه/دعوت»، بنر اختصاصی با کد معرف خود را دانلود کنید یا متن دعوت آماده را برای دوستان واقعی بفرستید.',
            '۲. پاداش رفرال نقدی و قابل برداشت نیست؛ تمام پاداش (+۲ دلار شما، +۱ دلار دوستتان و +۲۰٪ سهم اعتبار سود) به اعتبار کارمزد ۳٪ اضافه می‌شود.',
            '۳. برای جلوگیری از حساب‌های فیک، پاداش تنها زمانی آزاد می‌شود که دوست شما ولت غیرتکراری با حداقل ۱۰ دلار موجودی و حداقل یک ترید واقعی انجام دهد.',
          ],
        },
        {
          img: '/images/hero-quant-desk.webp',
          badge: 'آموزش ۶ · فیوچرز ۱۰۰x آن‌چین و مدیریت ریسک هوشمند',
          title: 'ترید Hyperliquid Perp DEX، آلرت TradingView و کنترل سرمایه',
          steps: [
            '۱. در بخش ترمینال یا DEX، هرگز بیش از ۱ تا ۳ درصد کل سرمایه را روی یک معامله ریسک نکنید و برای شروع از اهرم ۲x تا ۵x استفاده کنید.',
            '۲. از بخش «آلرت‌های رایگان TradingView» برای ساخت هشدارهای SuperTrend، Ichimoku، RSI و اتصال وب‌هوک بدون نیاز به اکانت پولی استفاده کنید.',
            '۳. همیشه حد ضرر (Stop-Loss) و Break-Even خودکار را فعال نگه دارید و از ربودن احساسات در نوسانات شدید دوری کنید.',
          ],
        },
      ]
    : [
        {
          img: '/images/smart-wallet-radar.webp',
          badge: 'GUIDE 1 · SMART WALLET COPY V2',
          title: 'Top-10 Smart Money, Isolated Margin Boxes & 24/7 Copy-Vault',
          steps: [
            '1. On Copy-Trade Hub V2, select from the Top-10 leaderboard or add any custom wallet (strictly copies new positions opened after follow time).',
            '2. Configure each trader’s isolated margin box, daily loss limit, TP1/2/3 + Moonbag, SL, Trailing & Break-Even, then run the 7-day backtest.',
            '3. Pick Manual Trust Wallet Approval or 24/7 Auto Copy-Vault (automated execution with password-verified private key backup).',
          ],
        },
        {
          img: '/images/antirug-shield-dapp.webp',
          badge: 'GUIDE 2 · ANTI-RUG & TRUST MULTI-DAPP',
          title: '3-Source Contract Safety & All-Chain DEX Routing',
          steps: [
            '1. On the DEX & Trust Wallet page, click "Multi-DApp + Safety" on any token card.',
            '2. Review real GoPlus + Honeypot.is + RugCheck safety scores (0–95), buy/sell taxes, token age & LP lock flags.',
            '3. Launch Jupiter, Raydium, Uniswap, PancakeSwap, 1inch, STON.fi, SunSwap or Cetus directly inside Trust Wallet DApp Browser.',
          ],
        },
        {
          img: '/images/my-ai-brain.webp',
          badge: 'GUIDE 3 · 5 ENGINES & VISION AI',
          title: 'Auto AI, My Trainable AI, Nexus Quantum 6X, Copy & Sniper',
          steps: [
            '1. Dollarino AI trades autonomously once you choose your risk profile.',
            '2. Teach your blank My AI agent in plain chat with your indicators, timeframe, and risk targets.',
            `3. Combine Hunting Engine (Nexus Quantum 6X), Verified Copy-Trade, and Listing Sniper, or send chart screenshots into Floating AI Chat or /ai in ${botDisplayEn} to extract Entry, SL & 3 TPs.`,
          ],
        },
        {
          img: '/images/trust-wallet-connect-banner.webp',
          badge: 'GUIDE 4 · TRUST WALLET, 24/7 AUTO & PROFIT CARDS',
          title: 'Connect Trust Wallet, Custom Demo ($50–$10M) & Verified Profit Cards',
          steps: [
            '1. Connect your self-custody Trust Wallet via Web3 signature or practice with the customizable $50–$10M Trust Wallet Demo Simulator.',
            '2. Switch anytime between Manual Approval (you confirm trades) and 24/7 Autonomous Auto-Trade (Agent Key + Copy-Vault).',
            '3. Issue watermarked Verified PnL PNG Cards from Perp DEX, Simulator and Copy-Trade V2 positions.',
          ],
        },
        {
          img: '/images/referral-invite-banner.webp?v=1166',
          badge: 'GUIDE 5 · NON-WITHDRAWABLE REFERRAL FEE CREDITS',
          title: 'Invite Real Traders & Offset Your 3% Profit Fees',
          steps: [
            '1. Download your personalized invite banner PNG or copy the ready-to-share invite link & message from the 3% Fee & Treasury Hub.',
            '2. Referral rewards are non-withdrawable and go directly to your Prepaid 3% Profit-Fee Credit (+$2 for you, +$1 for your friend, +20% fee-credit share).',
            '3. Anti-abuse verification unlocks rewards strictly when your friend connects a unique Trust Wallet with >= $10 real balance and executes a real LIVE trade.',
          ],
        },
        {
          img: '/images/hero-quant-desk.webp',
          badge: 'GUIDE 6 · RISK CONTROL, HYPERLIQUID PERPS & FREE TV ALERTS',
          title: '1–3% Position Sizing, Stop-Loss & Free Cloud Indicators',
          steps: [
            '1. Risk 1–3% per trade, keep Stop-Loss and automatic Break-Even active, and start with 2x–5x leverage on Hyperliquid Perp DEX.',
            '2. Build custom SuperTrend, Ichimoku, RSI & MACD alerts inside Free TradingView Radar with personal webhook routing.',
            '3. Always verify token safety with Anti-Rug Shield before manual or automated DEX swaps.',
          ],
        },
      ];

  const items = isFa
    ? [
        [
          'کپی‌ترید هوشمند ولت‌ها (V2) و باکس مارجین اختصاصی چگونه کار می‌کند؟',
          'در بخش پایین صفحه «کپی‌ترید و اتصال»، می‌توانید از بین ۱۰ ولت برتر هر شبکه انتخاب کنید یا آدرس هر ولت شخصی (در Solana، Base، Ethereum، BSC، Arbitrum، TON و TRON) را اضافه کنید. به محض فعال‌سازی فالو، آخرین تراکنش ولت به‌عنوان مبدأ ثبت می‌شود تا فقط معاملات جدیدی که از آن لحظه به بعد باز می‌شوند کپی شوند. هر تریدر باکس مارجین جداگانه و سقف ضرر روزانه مستقل دارد تا یک تریدر به بودجه دیگری آسیب نزند.',
        ],
        [
          'خزانه کپی‌ترید ۲۴/۷ (Copy-Vault) چیست و چطور کلید خصوصی را دریافت کنم؟',
          'برای اینکه ربات حتی وقتی آنلاین نیستید در تمام ۲۴ ساعت به‌صورت خودکار معامله را اجرا کند، هر کاربر یک خزانه غیرحضانتی رمزنگاری‌شده با استاندارد AES-256-GCM دارد (با پشتیبانی اجرای مستقیم Jupiter v6 روی سولانا). هر زمان مایل بودید از تب «خزانه ۲۴ ساعته» با کلیک روی «نمایش و بک‌آپ کلیدهای خزانه» و تایید رمز عبور حسابتان، کلید خصوصی EVM و سولانای خزانه را تحویل بگیرید یا در کیف‌پول شخصی خود ایمپورت کنید.',
        ],
        [
          'سپر ضدراگ واقعی و خروج خودکار Dev-Sell چطور از سرمایه محافظت می‌کند؟',
          'پیش از هر خرید یا کپی، قرارداد توکن از طریق APIهای زنده GoPlus، Honeypot.is و RugCheck بررسی می‌شود. توکن‌هایی که Honeypot هستند، مالیات خرید/فروش غیرعادی دارند، Mint فعال دارند یا زیر حداقل نقدینگی و مارکت‌کپ شما هستند به‌صورت خودکار بلاک می‌شوند. همچنین اگر گزینه «خروج خودکار هنگام فروش دولوپر (Dev-Sell)» فعال باشد، سیستم در کرون دقیقه‌ای ریزش مشکوک یا تخلیه لیکوئیدیتی را تشخیص داده و پوزیشن را می‌بندد.',
        ],
        [
          'چت هوش مصنوعی اختصاصی دلارینو و تحلیل عکس چارت چطور کار می‌کند؟',
          `از دکمه شناور پایین صفحه یا صفحه اختصاصی «چت هوش مصنوعی AI» می‌توانید دقیقاً مثل یک هوش مصنوعی کامل گفتگو کنید، از لیست بالا مدل دلخواهتان را انتخاب کنید (مدل‌های متصل سیستم یا کلیدهای شخصی خودتان)، و حتی عکس چارت بفرستید یا Paste کنید تا هوش مصنوعی ساختار چارت را تحلیل کرده و ستاپ دقیق (ورود، حد ضرر و ۳ تارگت) ارائه دهد. همین قابلیت مستقیماً داخل ${botDisplayFa} با دستور /ai یا ارسال مستقیم عکس چارت نیز فعال است.`,
        ],
        [
          'تفاوت ۵ موتور معاملاتی دلارینو و اجرای همزمان (Multi-Engine) چیست؟',
          '۱) هوش مصنوعی دلارینو، ۲) هوش مصنوعی من، ۳) استراتژی شکار / نکسوس کوانتوم ۶X، ۴) کپی‌ترید تاییدشده و ۵) اسنایپر لیستینگ‌های جدید و میم‌کوین‌های داغ. در نسخه جدید V11 هیچ موتور دیگری با روشن کردن کپی‌ترید یا هوش مصنوعی خاموش نمی‌شود و می‌توانید هر تعداد موتور را همزمان روشن کنید!',
        ],
        [
          'کارت سود تاییدشده (Profit Card) و کارت بسته شدن سیگنال چه تفاوتی دارند؟',
          'کارت سود در بازه‌های ۷ روزه، ۳۰ روزه و یک‌ساله (و همچنین برای هر پوزیشن کپی‌ترید V2) با خروجی PNG رسمی، واترمارک دلارینو و مهر بزرگ «حساب واقعی / حساب دمو» صادر می‌شود و هر فرد با شناسه تأیید می‌تواند اصالت آن را در سایت بررسی کند. هنگام بسته شدن هر سیگنال نیز کارت رسمی نتیجه معامله همراه با TP1/TP2/TP3 و Trailing SL در کانال رسمی و ربات ارسال می‌شود.',
        ],
        [
          'چرا در دلارینو اشتراک پولی وجود ندارد و مدل ۳٪ کارمزد سود به نفع من است؟',
          'سایت‌ها و ربات‌های دیگر همان ابتدا پول اشتراک را می‌گیرند و برایشان مهم نیست در بازار سود کنید یا ضرر؛ اما دلارینو پولی بابت اشتراک نمی‌گیرد! تمام امکانات و شبیه‌ساز دمو رایگان است، ۳ معامله سودده اول واقعی شما کاملاً رایگان (۰٪) است و از معامله سودده چهارم به بعد ۹۷٪ سود برای شماست و فقط ۳٪ از سود خالص به‌عنوان هزینه سرور محاسبه می‌شود. بنابراین دلارینو تمام تلاشش را می‌کند تا شما سود بیشتری بگیرید چون درآمد خودش هم مستقیماً به سود واقعی شما وابسته است!',
        ],
        [
          'آیا می‌توانم با کمتر از ۱۰ دلار در Trust Wallet ترید واقعی انجام دهم؟',
          'حداقل موجودی موردنیاز برای باز کردن معامله واقعی در حالت Trust Wallet Live مبلغ ۱۰ دلار آمریکا است تا کارمزد شبکه باعث سوخت سرمایه کوچک نشود. با موجودی کمتر یا بدون کیف‌پول، همیشه می‌توانید از کیف‌پول دمو قابل تنظیم رایگان (\u2066$50\u2069 تا \u2066$10M\u2069) استفاده کنید.',
        ],
        [
          'آیا برای آلرت اندیکاتورهای TradingView نیاز به اکانت پولی تریدینگ‌ویو دارم؟',
          'خیر! در بخش رادار دلارینو (آلرت رایگان TradingView) بیش از ۲۵ اندیکاتور استاندارد (SuperTrend، Ichimoku، RSI، MACD، Bollinger، Keltner، ADX، VWAP و...) همراه با لینک وب‌هوک اختصاصی به صورت کاملاً رایگان در اختیار شماست و هر ۵ دقیقه روی کلود بررسی و در تلگرام یا ربات اجرا می‌شود.',
        ],
        [
          'کانال و ربات رسمی دلارینو کدامند و چطور از کلاهبرداری در امان بمانیم؟',
          `تنها مرجع رسمی دلارینو، ${channelDisplayFa} و ${botDisplayFa} (و تیکت آنلاین داخل همین وب‌اپ) است. دلارینو هیچ آیدی پشتیبانی متفرقه یا ادمینی که اول پیام بدهد ندارد و هرگز عبارت بازیابی (Seed Phrase) یا کلید خصوصی کیف‌پول شخصی شما را نمی‌خواهد.`,
        ],
        [
          'تفاوت «تایید دستی» و «تمام‌اتوترید ۲۴/۷» روی Trust Wallet چیست؟',
          'در حالت «تایید دستی»، ربات سیگنال‌ها را پیدا می‌کند و برای ورود یا برداشت سود از شما در Trust Wallet تایید امضا می‌گیرد. اما در حالت «تمام‌اتوترید ۲۴/۷»، با فعال‌سازی Agent Key (روی Hyperliquid Perp DEX) و Copy-Vault، معاملات بدون نیاز به تایید دستی شما به‌صورت خودکار ۲۴ ساعته اجرا و با ۳ تارگت و حد ضرر مدیریت می‌شوند.',
        ],
        [
          'آیا سرمایه من در Trust Wallet و شبیه‌ساز دمو امن است؟',
          'بله؛ سرمایه واقعی شما هرگز از کیف‌پول غیرامانی Trust Wallet خارج نمی‌شود و دلارینو هیچ نیازی به عبارت بازیابی (Seed Phrase) شما ندارد. علاوه بر این، همیشه یک حساب شبیه‌ساز دمو قابل تنظیم (\u2066$50\u2069 تا \u2066$10M\u2069) برای تست استراتژی‌ها در اختیار دارید.',
        ],
        [
          'طراح، توسعه‌دهنده و سازنده پلتفرم دلارینو کیست؟',
          'پلتفرم معاملاتی هوشمند دلارینو توسط آوید کیا (Avid Kiya) طراحی و ساخته شده است. صفحات رسمی سازنده: تلگرام @avidkiya · اینستاگرام و توییتر (X): @avid_kiya',
        ],
      ]
    : [
        [
          'How does Smart-Wallet Copy Trading V2 & Isolated Margin Boxes work?',
          'Choose from Top-10 smart-money wallets or add any custom address across Solana, Base, ETH, BSC, Arbitrum, TON & TRON. Upon following, only new positions opened after that moment are copied, each locked inside its own margin box and daily loss limit.',
        ],
        [
          'What is the 24/7 Copy-Vault and can I export my private keys?',
          'Each user gets an encrypted AES-256-GCM Copy-Vault for 24/7 automated Solana Jupiter execution. You can export your EVM and Solana vault private keys anytime inside the 24/7 Copy-Vault tab after confirming your account password.',
        ],
        [
          'How does the Anti-Rug Shield & Dev-Sell Auto Exit work?',
          'Before any entry, GoPlus, Honeypot.is & RugCheck audit contract taxes, mint/freeze flags, honeypot risk, and liquidity depth. During active positions, Dev-Sell protection automatically exits if sudden developer dumps or liquidity collapses occur.',
        ],
        [
          'What are the 5 Dollarino trading engines?',
          `1) Dollarino AI (autonomous chart & position AI), 2) My Trainable AI (teach your personal agent via chat), 3) Hunting Engine / Nexus Quantum 6X (precision 3-TP + trailing SL scanner), 4) Verified Copy-Trade (mirror admin-vetted live traders), and 5) Listing & Meme Sniper (DEX breakout scanner). All 5 engines can run simultaneously across Web and ${botDisplayEn}.`,
        ],
        [
          'How do Verified Profit Cards & Signal Closed cards work?',
          'Generate official 16:9 or 3:4 PNG Profit Cards (7D, 30D, 1Y, plus Copy-Trade V2 positions) with watermarked Dollarino branding, a bold LIVE vs DEMO stamp, and cryptographic verification IDs.',
        ],
        [
          'What is the difference between Manual Approval and 24/7 Autonomous Auto-Trade on Trust Wallet?',
          'In Manual Approval mode, Dollarino prepares verified setups and waits for your wallet confirmation before signing. In 24/7 Full Auto-Trade mode, your scoped Agent Key (Hyperliquid Perp DEX) and encrypted Copy-Vault execute entries, trailing SL and 3-step TP automatically 24/7 with zero withdrawal permissions.',
        ],
        [
          'How does the 3% profit fee (after 3 free wins) and Referral Fee-Credit system work?',
          'Dollarino charges $0 monthly subscriptions and makes customizable Demo Simulation 100% free. Your first 3 profitable LIVE trades are 0% fee; afterwards you keep 97% of net profits (3% server fee). Existing open positions are never stopped or abandoned.',
        ],
        [
          'Which handles are official and how do I stay safe from impersonators?',
          `Our ONLY official bot & channel are ${botDisplayEn} and ${channelDisplayEn} (plus the in-app Online Support modal). Dollarino staff never DM you first or ask for seed phrases.`,
        ],
        [
          'Are my Trust Wallet funds safe?',
          'Yes. Dollarino is non-custodial and never asks for your Trust Wallet seed phrase. Real funds remain under your wallet custody, and a free customizable ($50–$10M) Trust Wallet Simulator is built in for risk-free strategy testing.',
        ],
      ];

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div>
        <p className="text-[10px] font-black tracking-[0.2em] uppercase mb-2" style={{ color: 'var(--gold)' }}>
          TRAINING CENTER · WALKTHROUGH & FAQ
        </p>
        <h2 className="font-display font-bold text-3xl text-main">
          {isFa ? 'مرکز آموزش گام‌به‌گام و سوالات پرتکرار' : 'Step-by-Step Guide & FAQ'}
        </h2>
        <p className="text-xs text-dim mt-1">
          {isFa ? (
            <>
              آموزش کامل اتصال چندزنجیره‌ای Trust Wallet، شبیه‌ساز دمو (<bdi dir="ltr" className="font-bold">$50</bdi> تا <bdi dir="ltr" className="font-bold">$10M</bdi>)، حالت ۲۴/۷ اتوترید، کپی‌ترید V2 و سپر ضدراگ.
            </>
          ) : (
            'Complete walkthrough of Trust Wallet Multi-Chain, Custom Demo ($50–$10M), 24/7 Auto-Trade, Smart Copy V2 & Anti-Rug Shield.'
          )}
        </p>
      </div>

      {/* 4 Illustrated Training Walkthrough Cards */}
      <div className="grid md:grid-cols-2 gap-4">
        {tutorials.map((tut) => (
          <div key={tut.title} className="panel rounded-[26px] overflow-hidden border hairline flex flex-col">
            <div className="relative h-36 overflow-hidden">
              <img src={tut.img} alt={tut.title} className="w-full h-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#081022] via-[#081022]/35 to-transparent flex items-end p-4">
                <div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-black">
                    <Sparkles className="w-3 h-3" />
                    <span>{tut.badge}</span>
                  </span>
                  <h3 className="font-display font-bold text-sm sm:text-base text-white mt-1">{tut.title}</h3>
                </div>
              </div>
            </div>
            <div className="p-4 space-y-2 text-xs text-dim">
              {tut.steps.map((s) => (
                <p key={s} className="leading-relaxed">
                  {s}
                </p>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="panel rounded-[26px] p-5 sm:p-6 space-y-3">
        <h3 className="font-display font-bold text-lg text-main px-1 pb-1">
          {isFa ? 'پرسش و پاسخ کامل سیستم' : 'Complete System Q&A'}
        </h3>
        {items.map(([q, a], idx) => {
          const isOpen = open === idx;
          return (
            <div key={q} className="rounded-2xl surface-soft overflow-hidden">
              <button
                type="button"
                onClick={() => setOpen(isOpen ? null : idx)}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-start font-bold text-xs sm:text-sm text-main"
              >
                <span>{q}</span>
                <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
              </button>
              {isOpen && <p className="px-4 pb-4 text-xs text-dim leading-relaxed">{a}</p>}
            </div>
          );
        })}
      </div>

      <div className="panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-dim">
        <div className="flex items-center gap-3">
          <ShieldCheck className="w-5 h-5 text-jade shrink-0" />
          <span>
            {isFa
              ? 'همیشه تنظیمات ریسک و اهرم را متناسب با سرمایه خود انتخاب کنید و برای هر سوال با پشتیبانی آنلاین در تماس باشید.'
              : 'Always size leverage conservatively according to your risk tolerance and contact Online Support anytime.'}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold">
          <span className="text-main">{isFa ? 'سازنده: آوید کیا' : 'Creator: Avid Kiya'}</span>
          <a href="https://t.me/avidkiya" target="_blank" rel="noreferrer" dir="ltr" className="text-[var(--gold)] hover:underline">
            TG @avidkiya
          </a>
          <a href="https://instagram.com/avid_kiya" target="_blank" rel="noreferrer" dir="ltr" className="text-jade hover:underline">
            IG / X @avid_kiya
          </a>
        </div>
      </div>
    </div>
  );
}
