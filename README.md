# دلارینو ولت (Dollarino Wallet) — پلتفرم کپی‌ترید تمام‌خودکار ۲۴/۷ و رادار میم‌کوین

پلتفرم کیف‌پول‌محور، فوق‌سریع و تمام‌خودکار کپی‌ترید آن‌چین و شکار میم‌کوین با برند و هویت اختصاصی **دلارینو (Dollarino)**، آماده استقرار مستقیم از **GitHub** روی **Cloudflare Pages + Cloudflare Workers + D1 + Durable Objects**.

---

## امکانات کلیدی ساخته‌شده

1. **تجربه کیف‌پول‌محور تمیز و سریع (Wallet-First UX):**
   * اتصال امن به **Trust Wallet** (اکستنشن مرورگر، Deep Link موبایل + QR Code، یا اتصال سریع) **بدون نیاز به وارد کردن ۱۲ کلمه امنیتی**.
   * تفکیک شفاف **موجودی کیف‌پول اصلی (دست‌نخورده)** از **خزانه هوشمند کپی‌ترید (Smart Vault)**.
   * نمایش زنده پوزیشن‌های باز با نوار پیشرفت بصری `SL ◄── ورود ──► TP1 ──► TP2 ──► TP3` و دکمه‌های فروش دستی آنی (`25% / 50% / 100%`).
2. **اجرای تمام‌خودکار ۲۴/۷ ابری (حتی با گوشی و اینترنت خاموش):**
   * مبتنی بر **Cloudflare Durable Objects (`CopyBotCoordinator`)** + Backup Cron Trigger.
   * دارای قرارداد هوشمند غیرمتمرکز **`packages/contracts/src/DollarinoCopyVault.sol`** با ۴ قفل امنیتی آن‌چین:
     1. بدون ۱۲ کلمه
     2. سقف بودجه ایزوله و جداگانه برای هر تریدر (مثلاً دقیقاً ۱۰ دلار از کل ۱۰۰۰ دلار ولت)
     3. برداشت فقط به آدرس Trust Wallet خود مالک (`withdrawTokenToOwner`)
     4. دکمه **توقف اضطراری (Kill Switch)** برای توقف فوری ربات‌ها و ابطال کلید نشست.
3. **کشف پرسودترین تریدرهای ۲۴ ساعته و اسکلپرها:**
   * فیلترهای: **پرسودترین ۲۴ ساعته**، **مستمرترین سود**، **بهترین اسکلپرها**، **بالاترین نرخ برد**، **۷ روزه** و **۳۰ روزه**.
   * **فیلتر هوشمند ضدربات MEV (Copyability Score)** برای حذف ربات‌های ساندویچ و آربیتراژ غیرقابل کپی.
   * **آنالیز زنده هر آدرس ولت دلخواه** (Solana / BSC / Base / Arbitrum / Ethereum).
4. **پروفایل کامل تریدر + شبیه‌ساز تعاملی ۷ و ۳۰ روزه:**
   * مشاهده کامل دارایی‌های فعلی ولت تریدر، سود محقق و شناور، Profit Factor، Max Drawdown و تاریخچه معاملات.
   * شبیه‌سازی ۷ و ۳۰ روزه با بودجه دلخواه، SL و **۳ حد سود (TP1/TP2/TP3)** به هر دو شکل **درصدی (%) و مبلقی ($)**، Auto-Breakeven، Trailing SL و اسلیپیج واقعی — با نمودار مقایسه دوخطی (استراتژی شما در برابر کپی خام) و دکمه اعمال یک‌کلیکی.
5. **رادار زنده میم‌کوین و تازه‌لیست‌شده‌های DexScreener:**
   * دریافت لحظه‌ای جفت‌ارزهای تازه لیست‌شده و ترند از **DexScreener API** + نشانگر **ورود پول هوشمند (Smart Money Confluence)**.
   * اسکن امنیتی زنده **Anti-Honeypot / Anti-Rug** با **GoPlus Security** (EVM) و **RugCheck** (Solana) + خرید اسکلپ سریع با SL و ۳ حد سود خودکار.

---

## ساختار پروژه (Monorepo)

```text
├── apps/
│   ├── web/                  # فرانت‌اند React 18 + Vite + Tailwind (Cloudflare Pages / Static Assets)
│   └── worker/               # بک‌اند Cloudflare Worker (Hono) + Durable Object + D1 + DexScreener/GoPlus/RugCheck
├── packages/
│   ├── core/                 # موتور ریاضی مشترک SL/3TP (% و $)، شبیه‌ساز 7D/30D و امتیاز Copyability
│   └── contracts/            # قرارداد هوشمند غیرمتمرکز DollarinoCopyVault.sol
├── functions/api/[[path]].ts # پروکسی Cloudflare Pages Function به Worker API
├── migrations/0001_init.sql  # جداول دیتابیس Cloudflare D1
├── wrangler.toml             # تنظیمات یکپارچه Cloudflare Worker + Assets + D1 + Durable Objects
└── .github/workflows/        # CI/CD خودکار گیت‌هاب
```

## اجرای محلی (Local Development)

```bash
npm install
npm run build --workspace=packages/core
npm run test

# ترمینال ۱: بک‌اند API + موتور ۲۴/۷
npm run dev:worker

# ترمینال ۲: فرانت‌اند (http://localhost:5173)
npm run dev:web
```

برای راهنمای کامل استقرار روی **Cloudflare Pages + Workers + GitHub** فایل [`DEPLOY-CLOUDFLARE.md`](./DEPLOY-CLOUDFLARE.md) را ببینید.
