import type { Env } from '../env.js';
import { randomId, sha256Hex } from '../services/crypto-utils.js';

export type UserRole = 'user' | 'admin' | 'owner';
export type AuthProviderType = 'email_otp' | 'google' | 'telegram' | 'wallet' | 'password';
export type SubscriptionPlanId = '1m' | '3m' | '6m' | '1y';
export type GatewayChainId = 'ethereum' | 'bsc' | 'base' | 'arbitrum' | 'solana' | 'tron';

export interface UserRecord {
  id: string;
  email: string | null;
  username: string | null;
  displayName: string;
  bio?: string | null;
  passwordHash: string | null;
  role: UserRole;
  isBlocked: boolean;
  authProvider: AuthProviderType;
  emailVerified: boolean;
  telegramId: string | null;
  telegramUsername: string | null;
  telegramPhotoUrl: string | null;
  primaryWallet: string | null;
  linkedEvmWallet: string | null;
  linkedSolanaWallet: string | null;
  linkedTronWallet: string | null;
  totpEnabled: boolean;
  totpSecret: string | null;
  tokenVersion: number;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EmailOtpRecord {
  id: string;
  email: string;
  codeHash: string;
  purpose: 'login' | 'signup' | 'verify_email';
  expiresAt: string;
  attempts: number;
  used: boolean;
  createdAt: string;
}

export interface SubscriptionPlan {
  id: SubscriptionPlanId;
  slug: string;
  nameFa: string;
  nameEn: string;
  durationDays: number;
  priceUsd: number;
  badgeFa?: string;
  badgeEn?: string;
  isActive: boolean;
  sortOrder: number;
}

export interface UserSubscription {
  id: string;
  userId: string;
  planId: SubscriptionPlanId;
  status: 'active' | 'expired' | 'revoked';
  source: 'gateway' | 'admin_grant' | 'promo';
  startedAt: string;
  expiresAt: string;
  paymentIntentId?: string | null;
  grantedBy?: string | null;
  note?: string | null;
  createdAt: string;
}

export interface PromoCodeRecord {
  code: string;
  discountPct: number;
  grantPlanId: SubscriptionPlanId | null;
  maxUses: number;
  usedCount: number;
  isActive: boolean;
  expiresAt: string | null;
  createdAt: string;
}

export interface AcceptedGatewayAsset {
  id: string;
  chain: GatewayChainId;
  symbol: string;
  name: string;
  address: string | null; // null = native gas token (ETH, BNB, SOL, TRX)
  decimals: number;
  enabled: boolean;
  isStablecoin: boolean;
}

export interface GatewayPaymentOrder {
  id: string;
  userId: string;
  planId: SubscriptionPlanId;
  promoCode: string | null;
  expectedUsd: number;
  discountUsd: number;
  finalUsd: number;
  chain: GatewayChainId;
  assetSymbol: string;
  assetAddress: string | null;
  assetDecimals: number;
  expectedAmountRaw: string;
  expectedAmountDisplay: string;
  senderWallet: string;
  receiverWallet: string;
  minBlockTimeMs: number;
  status: 'watching_chain' | 'confirmed' | 'expired' | 'cancelled';
  detectedTxHash: string | null;
  detectedAmountRaw: string | null;
  detectedAt: string | null;
  confirmedAt: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface FeatureDocItem {
  id: string;
  slug: string;
  category: 'copy_trade' | 'radar' | 'compound' | 'security' | 'ai' | 'wallet' | 'auth_subs';
  version: string;
  titleFa: string;
  titleEn: string;
  summaryFa: string;
  summaryEn: string;
  detailsFa: string;
  detailsEn: string;
  badge?: string;
  icon: string;
  sortOrder: number;
  isPublished: boolean;
  updatedAt: string;
}

export interface AdminAuditLog {
  id: string;
  actorUserId: string | null;
  actorLabel: string;
  action: string;
  targetId: string | null;
  detailJson: string | null;
  createdAt: string;
}

export interface PlatformAdminSettings {
  siteLockEnabled: boolean;
  maintenanceMessageFa: string;
  maintenanceMessageEn: string;
  allowLiveTrading: boolean;
  requireSubscriptionForLiveBots: boolean;
  authSettings: {
    telegramEnabled: boolean;
    googleEnabled: boolean;
    emailOtpEnabled: boolean;
    walletAuthEnabled: boolean;
    passwordEnabled: boolean;
    publicSignupEnabled: boolean;
  };
  telegramSettings: {
    botToken: string;
    botUsername: string;
    ownerTelegramId: string;
    webhookSecret: string;
    webAppUrl: string;
    pollingEnabled: boolean;
    resultsChannelId: string;
    resultsChannelInvite: string;
    resultsEnabled: boolean;
    results24hDigestEnabled: boolean;
    last24hDigestAt: string;
    newsChannelId: string;
    newsChannelInvite: string;
    newsEnabled: boolean;
    communityGroupId: string;
    communityGroupInvite: string;
    communityGroups: string[];
    groupMod: {
      antiLink: boolean;
      antiForward: boolean;
      antiScam: boolean;
      antiProfanity: boolean;
      antiSpam: boolean;
      welcomeEnabled: boolean;
      aiAssistant: boolean;
      customBadWords: string[];
      maxWarningsBeforeMute: number;
    };
  };
  googleSettings: {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
  };
  emailSettings: {
    provider: 'demo_preview' | 'resend' | 'webhook';
    resendApiKey: string;
    webhookUrl: string;
    fromAddress: string;
  };
  gatewaySettings: {
    receiverEvm: string;
    receiverSolana: string;
    receiverTron: string;
    enabledChains: GatewayChainId[];
    acceptedAssets: AcceptedGatewayAsset[];
    tolerancePct: number;
  };
  aiRpcSettings: {
    heliusApiKey: string;
    alchemyApiKey: string;
    goplusAppKey: string;
    defaultAiProvider: 'openai' | 'anthropic' | 'deepseek' | 'gemini' | 'openai_compatible';
    defaultAiBaseUrl: string;
    defaultAiModel: string;
    defaultAiApiKey: string;
  };
  updatedAt: string;
}

export const DEFAULT_ACCEPTED_ASSETS: AcceptedGatewayAsset[] = [
  // BSC (BEP20)
  { id: 'bsc-usdt', chain: 'bsc', symbol: 'USDT', name: 'Tether USD (BEP20)', address: '0x55d398326f99059fF775485246999027B3197955', decimals: 18, enabled: true, isStablecoin: true },
  { id: 'bsc-usdc', chain: 'bsc', symbol: 'USDC', name: 'USD Coin (BEP20)', address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', decimals: 18, enabled: true, isStablecoin: true },
  { id: 'bsc-bnb', chain: 'bsc', symbol: 'BNB', name: 'BNB Smart Chain', address: null, decimals: 18, enabled: true, isStablecoin: false },
  { id: 'bsc-wbnb', chain: 'bsc', symbol: 'WBNB', name: 'Wrapped BNB', address: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c', decimals: 18, enabled: true, isStablecoin: false },
  { id: 'bsc-btcb', chain: 'bsc', symbol: 'BTCB', name: 'Binance-Peg BTCB', address: '0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c', decimals: 18, enabled: true, isStablecoin: false },
  // Ethereum (ERC20)
  { id: 'eth-usdt', chain: 'ethereum', symbol: 'USDT', name: 'Tether USD (ERC20)', address: '0xdAC17F958D2ee523a2206206994597C13D831ec7', decimals: 6, enabled: true, isStablecoin: true },
  { id: 'eth-usdc', chain: 'ethereum', symbol: 'USDC', name: 'USD Coin (ERC20)', address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', decimals: 6, enabled: true, isStablecoin: true },
  { id: 'eth-dai', chain: 'ethereum', symbol: 'DAI', name: 'Dai Stablecoin', address: '0x6B175474E89094C44Da98b954EedeAC495271d0F', decimals: 18, enabled: true, isStablecoin: true },
  { id: 'eth-eth', chain: 'ethereum', symbol: 'ETH', name: 'Ethereum', address: null, decimals: 18, enabled: true, isStablecoin: false },
  { id: 'eth-weth', chain: 'ethereum', symbol: 'WETH', name: 'Wrapped Ether', address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', decimals: 18, enabled: true, isStablecoin: false },
  // Base
  { id: 'base-usdc', chain: 'base', symbol: 'USDC', name: 'USD Coin (Base)', address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', decimals: 6, enabled: true, isStablecoin: true },
  { id: 'base-eth', chain: 'base', symbol: 'ETH', name: 'Base ETH', address: null, decimals: 18, enabled: true, isStablecoin: false },
  // Arbitrum
  { id: 'arb-usdt', chain: 'arbitrum', symbol: 'USDT', name: 'Tether USD (Arbitrum)', address: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', decimals: 6, enabled: true, isStablecoin: true },
  { id: 'arb-usdc', chain: 'arbitrum', symbol: 'USDC', name: 'USD Coin (Arbitrum)', address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', decimals: 6, enabled: true, isStablecoin: true },
  { id: 'arb-eth', chain: 'arbitrum', symbol: 'ETH', name: 'Arbitrum ETH', address: null, decimals: 18, enabled: true, isStablecoin: false },
  // Solana
  { id: 'sol-usdc', chain: 'solana', symbol: 'USDC', name: 'USD Coin (SPL)', address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', decimals: 6, enabled: true, isStablecoin: true },
  { id: 'sol-usdt', chain: 'solana', symbol: 'USDT', name: 'Tether USD (SPL)', address: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', decimals: 6, enabled: true, isStablecoin: true },
  { id: 'sol-sol', chain: 'solana', symbol: 'SOL', name: 'Solana (SOL)', address: null, decimals: 9, enabled: true, isStablecoin: false },
  { id: 'sol-jup', chain: 'solana', symbol: 'JUP', name: 'Jupiter (SPL)', address: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', decimals: 6, enabled: true, isStablecoin: false },
  { id: 'sol-bonk', chain: 'solana', symbol: 'BONK', name: 'Bonk (SPL)', address: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', decimals: 5, enabled: true, isStablecoin: false },
  // Tron
  { id: 'tron-usdt', chain: 'tron', symbol: 'USDT', name: 'Tether USD (TRC20)', address: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', decimals: 6, enabled: true, isStablecoin: true },
  { id: 'tron-usdc', chain: 'tron', symbol: 'USDC', name: 'USD Coin (TRC20)', address: 'TEkxiTehnzSmSe2XqrBj4w32RUN966rdz8', decimals: 6, enabled: true, isStablecoin: true },
  { id: 'tron-usdd', chain: 'tron', symbol: 'USDD', name: 'Decentralized USD (TRC20)', address: 'TPYmHEhy5n8TCEfYGqW2rPxsghSfzghPDn', decimals: 18, enabled: true, isStablecoin: true },
  { id: 'tron-trx', chain: 'tron', symbol: 'TRX', name: 'TRON (TRX)', address: null, decimals: 6, enabled: true, isStablecoin: false },
];

export const DEFAULT_SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    id: '1m',
    slug: 'monthly',
    nameFa: 'اشتراک ۱ ماهه',
    nameEn: '1 Month Pro',
    durationDays: 30,
    priceUsd: 10,
    badgeFa: 'شروع سریع',
    badgeEn: 'Starter',
    isActive: true,
    sortOrder: 1,
  },
  {
    id: '3m',
    slug: 'quarterly',
    nameFa: 'اشتراک ۳ ماهه',
    nameEn: '3 Months Pro',
    durationDays: 90,
    priceUsd: 25,
    badgeFa: '۱۷٪ تخفیف',
    badgeEn: 'Save 17%',
    isActive: true,
    sortOrder: 2,
  },
  {
    id: '6m',
    slug: 'semiannual',
    nameFa: 'اشتراک ۶ ماهه',
    nameEn: '6 Months Pro',
    durationDays: 180,
    priceUsd: 45,
    badgeFa: 'پرفروش‌ترین • ۲۵٪ تخفیف',
    badgeEn: 'Most Popular • Save 25%',
    isActive: true,
    sortOrder: 3,
  },
  {
    id: '1y',
    slug: 'annual',
    nameFa: 'اشتراک ۱ ساله',
    nameEn: '1 Year VIP',
    durationDays: 365,
    priceUsd: 80,
    badgeFa: '۳۳٪ تخفیف ویژه',
    badgeEn: 'Best Value • Save 33%',
    isActive: true,
    sortOrder: 4,
  },
];

export const DEFAULT_FEATURE_DOCS: FeatureDocItem[] = [
  {
    id: 'doc-non-custodial-vault',
    slug: 'non-custodial-isolated-vaults',
    category: 'wallet',
    version: 'v3.0.0',
    titleFa: 'کیف‌پول غیرحضانتی، ۲ خزانه ایزوله و استراتژی سود مرکب',
    titleEn: 'Non-Custodial Wallet, 2 Isolated Vaults & Compound Strategy',
    summaryFa: 'اتصال امن بدون دریافت Seed Phrase به همراه ۲ خزانه مجزای کپی‌ترید و رادار میم‌کوین + قابلیت استراتژی سود مرکب.',
    summaryEn: 'Zero-seed wallet connection with 2 isolated Copy & Meme Radar sub-vaults plus the automated Compound profit strategy.',
    detailsFa:
      'دارایی اصلی شما همیشه داخل کیف‌پول شخصی خودتان (Trust Wallet، MetaMask، Phantom، TronLink و OKX) باقی می‌ماند. هیچ عبارت بازیابی دریافت نمی‌شود و ربات‌های کپی‌ترید و رادار میم هر کدام خزانه مجزای خودشان را دارند؛ در حالی که «سود مرکب» به‌عنوان یک قابلیت و استراتژی هوشمند مدیریت سود (۷۰/۲۰/۱۰) روی سرمایه شما عمل می‌کند.',
    detailsEn:
      'Your funds remain inside your own wallet (Trust Wallet, MetaMask, Phantom, TronLink, OKX). No seed phrase is ever requested. Copy-Trade and Meme Radar each operate with an isolated sub-vault, while Compounding works as an automated profit-growth strategy.',
    badge: 'Core Security',
    icon: 'wallet',
    sortOrder: 1,
    isPublished: true,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'doc-smart-copy-engine',
    slug: 'autonomous-copy-trading-24-7',
    category: 'copy_trade',
    version: 'v3.0.2',
    titleFa: 'موتور کپی‌ترید ۲۴/۷ ابری با شبیه‌ساز دقیق ۳۰ روزه',
    titleEn: '24/7 Autonomous Copy Engine & Realistic 30D Simulator',
    summaryFa: 'تحلیل Copyability، فیلتر ربات‌های MEV، ریسک پلکانی TP1/TP2/TP3، تریلینگ SL و واقع‌گرایی کامل دمو.',
    summaryEn: 'Copyability scoring, MEV bot exclusion, multi-tier TP1/TP2/TP3, trailing SL, and live-parity demo mode.',
    detailsFa:
      'تریدرهای آن‌چین بر اساس واقعی‌بودن نقدینگی و قابل کپی بودن امتیازبندی می‌شوند. حالت دمو دقیقاً با اسلیپیج عمق استخر، کارمزد واقعی DEX و گس شبکه محاسبه می‌شود تا نتیجه تست با حساب واقعی منطبق باشد.',
    detailsEn:
      'On-chain wallets are ranked by true copyability while filtering untradeable MEV arbitrageurs. Paper Demo applies real AMM slippage, DEX fees, and network gas so backtests match live vault execution.',
    badge: 'v3.0.2 Parity',
    icon: 'users',
    sortOrder: 2,
    isPublished: true,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'doc-dex-meme-radar',
    slug: 'dexscreener-live-radar-quick-scalp',
    category: 'radar',
    version: 'v3.0.2',
    titleFa: 'رادار زنده میم‌کوین (DexScreener) و اسکلپ سریع',
    titleEn: 'Live DEX Meme Radar & One-Tap Quick Scalp',
    summaryFa: 'رصد لحظه‌ای جفت‌ارزهای Solana، BSC، Ethereum، Base و Arbitrum با اسکن امنیتی و اسکلپ با TP/SL.',
    summaryEn: 'Real-time token discovery across Solana, BSC, Ethereum, Base, and Arbitrum with instant TP/SL scalp.',
    detailsFa:
      'توکن‌های ترند مستقیماً از استخرهای زنده دکس با نقدینگی، حجم و تغییر قیمت بررسی می‌شوند و قبل از ورود، امتیاز امنیت آنتی‌راگ و حداقل نقدینگی استخر کنترل می‌گردد.',
    detailsEn:
      'Trending pools are fetched live with liquidity, volume, and price momentum metrics, automatically screened against rug-pull and thin-liquidity guardrails before execution.',
    badge: 'Live Pools',
    icon: 'radar',
    sortOrder: 3,
    isPublished: true,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'doc-compound-70-20-10',
    slug: 'compound-strategy-70-20-10',
    category: 'compound',
    version: 'v3.0.1',
    titleFa: 'استراتژی شکارچی سود مرکب (مدل ۷۰/۲۰/۱۰)',
    titleEn: '70/20/10 Compound Profit Hunter Engine',
    summaryFa: 'تقسیم خودکار سود به ۷۰٪ رشد مرکب، ۲۰٪ ذخیره امن و ۱۰٪ بافر فرصت با قفل محافظ ضرر روزانه.',
    summaryEn: 'Automated profit compounding with 70% reinvest, 20% vault reserve, 10% buffer, and daily drawdown lock.',
    detailsFa:
      'با هدف‌گذاری روزانه، ماتریس رشد ۳۰ تا ۱۸۰ روزه را شبیه‌سازی می‌کند و در صورت تغییر رژیم بازار یا رسیدن به سقف ضرر روزانه، تریدهای جدید را به‌صورت خودکار متوقف می‌کند.',
    detailsEn:
      'Projects 30-to-180 day compound growth curves, dynamically adjusts to market regime shifts, and enforces automatic daily loss circuit breakers.',
    badge: '70/20/10',
    icon: 'trending',
    sortOrder: 4,
    isPublished: true,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'doc-security-shield',
    slug: 'anti-scam-security-shield',
    category: 'security',
    version: 'v3.0.0',
    titleFa: 'سپر امنیت آنتی‌هانی‌پات و لیست سفید/سیاه',
    titleEn: 'Anti-Honeypot Security Shield & Allow/Block Lists',
    summaryFa: 'بررسی مالیات خرید/فروش، قفل بودن LP، تمرکز هولدرهای برتر و قرنطینه تریدرهای مشکوک.',
    summaryEn: 'Checks buy/sell tax, LP lock status, top-10 holder concentration, and suspicious trader quarantine.',
    detailsFa:
      'تمام توکن‌ها قبل از معامله توسط قوانین آنتی‌اسکم (GoPlus + تحلیل آن‌چین) ممیزی می‌شوند و هر تریدر یا توکن پرریسک به‌صورت خودکار مسدود می‌شود.',
    detailsEn:
      'Audits token contracts with GoPlus and on-chain checks before trade execution and automatically quarantines suspicious traders or honeypot contracts.',
    badge: 'GoPlus Guard',
    icon: 'shield',
    sortOrder: 5,
    isPublished: true,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'doc-ai-coworker-council',
    slug: 'multi-ai-coworker-floating-orb',
    category: 'ai',
    version: 'v3.0.2',
    titleFa: 'گوی شناور همکار AI و شورای چندمدله هوشمند',
    titleEn: 'Floating AI Coworker Orb & Multi-Model Council',
    summaryFa: 'تحلیل چارت، دستیار ترید ۲۴/۷ و امکان اتصال کلید اختصاصی OpenAI، Claude، DeepSeek یا Gemini.',
    summaryEn: 'Chart analyst, live trading assistant, and BYOAI council supporting OpenAI, Claude, DeepSeek, and Gemini.',
    detailsFa:
      'گوی هوش مصنوعی دلارینو در کل صفحات همراه شماست و با یک کلیک وضعیت حساب، تریدر مناسب، تنظیم ریسک و تحلیل تکنیکال چارت را اجرا می‌کند.',
    detailsEn:
      'Always-accessible floating AI orb capable of analyzing charts, optimizing risk guardrails, recommending traders, and coordinating multi-model consensus.',
    badge: 'BYOAI Ready',
    icon: 'sparkles',
    sortOrder: 6,
    isPublished: true,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'doc-auth-gateway-subs',
    slug: 'multi-auth-2fa-direct-gateway',
    category: 'auth_subs',
    version: 'v3.1.0',
    titleFa: 'احراز هویت ۴گانه، 2FA گوگل و درگاه مستقیم کیف‌پول',
    titleEn: '4-Method Auth, Google 2FA & Direct Wallet Gateway',
    summaryFa: 'ورود با تلگرام، جیمیل، جیمیل+OTP یا کیف‌پول با تایید دوعاملی TOTP و پرداخت خودکار اشتراک بدون کد هش.',
    summaryEn: 'Sign in via Telegram, Gmail, Gmail+OTP, or Wallet with Google Authenticator 2FA & auto-verified direct wallet billing.',
    detailsFa:
      'حالت دمو و مشاهده موجودی واقعی کیف‌پول برای همیشه رایگان است. برای فعال‌سازی ربات‌های واقعی، ۴ پلن اشتراک با پرداخت مستقیم از کیف‌پول کاربر به کیف‌پول مدیر و استعلام آن‌چین خودکار (مثل درگاه بانکی) ارائه می‌شود.',
    detailsEn:
      'Free Demo mode and live wallet balance inspection remain free forever. Live autonomous bots unlock via 4 plans paid directly wallet-to-wallet with automatic on-chain gateway verification (no tx hash submission needed).',
    badge: 'NEW v3.1.0',
    icon: 'crown',
    sortOrder: 7,
    isPublished: true,
    updatedAt: new Date().toISOString(),
  },
];

export const DEFAULT_PLATFORM_SETTINGS: PlatformAdminSettings = {
  siteLockEnabled: false,
  maintenanceMessageFa: 'سیستم در حال بروزرسانی فنی است. لطفاً چند دقیقه دیگر مجدداً تلاش کنید.',
  maintenanceMessageEn: 'System maintenance in progress. Please check back in a few minutes.',
  allowLiveTrading: true,
  requireSubscriptionForLiveBots: true,
  authSettings: {
    telegramEnabled: true,
    googleEnabled: true,
    emailOtpEnabled: true,
    walletAuthEnabled: true,
    passwordEnabled: true,
    publicSignupEnabled: true,
  },
  telegramSettings: {
    botToken: '',
    botUsername: '',
    ownerTelegramId: '',
    webhookSecret: '',
    webAppUrl: '',
    pollingEnabled: true,
    resultsChannelId: '',
    resultsChannelInvite: '',
    resultsEnabled: true,
    results24hDigestEnabled: true,
    last24hDigestAt: '',
    newsChannelId: '',
    newsChannelInvite: '',
    newsEnabled: true,
    communityGroupId: '',
    communityGroupInvite: '',
    communityGroups: [],
    groupMod: {
      antiLink: true,
      antiForward: true,
      antiScam: true,
      antiProfanity: true,
      antiSpam: true,
      welcomeEnabled: true,
      aiAssistant: true,
      customBadWords: [],
      maxWarningsBeforeMute: 3,
    },
  },
  googleSettings: {
    clientId: '',
    clientSecret: '',
    redirectUri: '',
  },
  emailSettings: {
    provider: 'demo_preview',
    resendApiKey: '',
    webhookUrl: '',
    fromAddress: 'Dollarino Wallet <noreply@dollarino.app>',
  },
  gatewaySettings: {
    receiverEvm: '',
    receiverSolana: '',
    receiverTron: '',
    enabledChains: ['bsc', 'ethereum', 'base', 'arbitrum', 'solana', 'tron'],
    acceptedAssets: DEFAULT_ACCEPTED_ASSETS.map((a) => ({ ...a })),
    tolerancePct: 1.5,
  },
  aiRpcSettings: {
    heliusApiKey: '',
    alchemyApiKey: '',
    goplusAppKey: '',
    defaultAiProvider: 'openai',
    defaultAiBaseUrl: '',
    defaultAiModel: 'gpt-4o-mini',
    defaultAiApiKey: '',
  },
  updatedAt: new Date().toISOString(),
};

// In-memory state (synchronized with local JSON snapshot AND Cloudflare D1 when bound)
export interface TelegramChatPrefs {
  telegramId: string;
  lang: 'fa' | 'en';
  uiMode: 'simple' | 'pro';
  dmTradeAlerts: boolean;
  dmPriceAlerts: boolean;
  dmShowDollarAmounts: boolean;
  activeWallet: string | null;
  referralCode: string;
  referredBy: string | null;
  referralCount: number;
  pendingStep: string | null;
  pendingPayload: string | null;
  updatedAt: string;
}

const memUsers = new Map<string, UserRecord>();
const memOtps = new Map<string, EmailOtpRecord>();
const memPlans = new Map<SubscriptionPlanId, SubscriptionPlan>();
const memSubscriptions = new Map<string, UserSubscription>();
const memPromoCodes = new Map<string, PromoCodeRecord>();
const memGatewayOrders = new Map<string, GatewayPaymentOrder>();
const memFeatureDocs = new Map<string, FeatureDocItem>();
const memTelegramPrefs = new Map<string, TelegramChatPrefs>();
const memPublishedResultPosIds = new Set<string>();
let memTelegramUpdateOffset = 0;
const memAuditLogs: AdminAuditLog[] = [];
let memSettings: PlatformAdminSettings = structuredClone(DEFAULT_PLATFORM_SETTINGS);
let d1Hydrated = false;
let platformDirtySaver: (() => void) | null = null;

function initDefaults() {
  if (memPlans.size === 0) {
    for (const p of DEFAULT_SUBSCRIPTION_PLANS) memPlans.set(p.id, { ...p });
  }
  if (memFeatureDocs.size === 0) {
    for (const d of DEFAULT_FEATURE_DOCS) memFeatureDocs.set(d.id, { ...d });
  }
}
initDefaults();

export function attachPlatformPersistHook(fn: () => void): void {
  platformDirtySaver = fn;
}

function notifyDirty(): void {
  try {
    platformDirtySaver?.();
  } catch {
    // ignore
  }
}

export interface SerializedPlatformState {
  users: UserRecord[];
  otps: EmailOtpRecord[];
  plans: SubscriptionPlan[];
  subscriptions: UserSubscription[];
  promoCodes: PromoCodeRecord[];
  gatewayOrders: GatewayPaymentOrder[];
  featureDocs: FeatureDocItem[];
  auditLogs: AdminAuditLog[];
  settings: PlatformAdminSettings;
  telegramPrefs?: TelegramChatPrefs[];
  publishedResultPosIds?: string[];
  telegramUpdateOffset?: number;
}

export function exportPlatformSnapshot(): SerializedPlatformState {
  initDefaults();
  return {
    users: Array.from(memUsers.values()),
    otps: Array.from(memOtps.values()).slice(-200),
    plans: Array.from(memPlans.values()),
    subscriptions: Array.from(memSubscriptions.values()),
    promoCodes: Array.from(memPromoCodes.values()),
    gatewayOrders: Array.from(memGatewayOrders.values()).slice(-500),
    featureDocs: Array.from(memFeatureDocs.values()),
    auditLogs: memAuditLogs.slice(0, 300),
    settings: memSettings,
    telegramPrefs: Array.from(memTelegramPrefs.values()),
    publishedResultPosIds: Array.from(memPublishedResultPosIds).slice(-600),
    telegramUpdateOffset: memTelegramUpdateOffset,
  };
}

export function importPlatformSnapshot(data?: Partial<SerializedPlatformState> | null): void {
  if (!data) return;
  if (Array.isArray(data.users)) {
    memUsers.clear();
    for (const u of data.users) memUsers.set(u.id, u);
  }
  if (Array.isArray(data.otps)) {
    memOtps.clear();
    for (const o of data.otps) memOtps.set(o.id, o);
  }
  if (Array.isArray(data.plans) && data.plans.length > 0) {
    memPlans.clear();
    for (const p of data.plans) memPlans.set(p.id, p);
  }
  if (Array.isArray(data.subscriptions)) {
    memSubscriptions.clear();
    for (const s of data.subscriptions) memSubscriptions.set(s.id, s);
  }
  if (Array.isArray(data.promoCodes)) {
    memPromoCodes.clear();
    for (const c of data.promoCodes) memPromoCodes.set(c.code.toUpperCase(), c);
  }
  if (Array.isArray(data.gatewayOrders)) {
    memGatewayOrders.clear();
    for (const g of data.gatewayOrders) memGatewayOrders.set(g.id, g);
  }
  if (Array.isArray(data.featureDocs) && data.featureDocs.length > 0) {
    memFeatureDocs.clear();
    for (const d of data.featureDocs) memFeatureDocs.set(d.id, d);
  }
  if (Array.isArray(data.auditLogs)) {
    memAuditLogs.splice(0, memAuditLogs.length, ...data.auditLogs.slice(0, 300));
  }
  if (Array.isArray(data.telegramPrefs)) {
    memTelegramPrefs.clear();
    for (const tp of data.telegramPrefs) memTelegramPrefs.set(tp.telegramId, tp);
  }
  if (Array.isArray(data.publishedResultPosIds)) {
    memPublishedResultPosIds.clear();
    for (const id of data.publishedResultPosIds) memPublishedResultPosIds.add(id);
  }
  if (typeof data.telegramUpdateOffset === 'number' && Number.isFinite(data.telegramUpdateOffset)) {
    memTelegramUpdateOffset = data.telegramUpdateOffset;
  }
  if (data.settings) {
    memSettings = {
      ...structuredClone(DEFAULT_PLATFORM_SETTINGS),
      ...data.settings,
      authSettings: { ...DEFAULT_PLATFORM_SETTINGS.authSettings, ...data.settings.authSettings },
      telegramSettings: {
        ...DEFAULT_PLATFORM_SETTINGS.telegramSettings,
        ...data.settings.telegramSettings,
        groupMod: {
          ...DEFAULT_PLATFORM_SETTINGS.telegramSettings.groupMod,
          ...(data.settings.telegramSettings?.groupMod || {}),
        },
      },
      googleSettings: { ...DEFAULT_PLATFORM_SETTINGS.googleSettings, ...data.settings.googleSettings },
      emailSettings: { ...DEFAULT_PLATFORM_SETTINGS.emailSettings, ...data.settings.emailSettings },
      gatewaySettings: {
        ...DEFAULT_PLATFORM_SETTINGS.gatewaySettings,
        ...data.settings.gatewaySettings,
        acceptedAssets:
          data.settings.gatewaySettings?.acceptedAssets?.length
            ? data.settings.gatewaySettings.acceptedAssets
            : DEFAULT_ACCEPTED_ASSETS.map((a) => ({ ...a })),
      },
      aiRpcSettings: { ...DEFAULT_PLATFORM_SETTINGS.aiRpcSettings, ...data.settings.aiRpcSettings },
    };
  }
  initDefaults();
}

export async function ensurePlatformHydrated(env: Env): Promise<void> {
  initDefaults();
  if (!env.DB || d1Hydrated) return;
  d1Hydrated = true;
  try {
    const settingsRow = await env.DB.prepare('SELECT value_json FROM admin_settings WHERE key = ?')
      .bind('platform_config')
      .first<{ value_json: string }>();
    if (settingsRow?.value_json) {
      const parsed = JSON.parse(settingsRow.value_json) as Partial<PlatformAdminSettings>;
      importPlatformSnapshot({ settings: { ...DEFAULT_PLATFORM_SETTINGS, ...parsed } as PlatformAdminSettings });
    }

    const usersRes = await env.DB.prepare('SELECT * FROM users').all<Record<string, unknown>>();
    for (const r of usersRes.results || []) {
      const u: UserRecord = {
        id: String(r.id),
        email: r.email ? String(r.email) : null,
        username: r.username ? String(r.username) : null,
        displayName: String(r.display_name || 'Trader'),
        passwordHash: r.password_hash ? String(r.password_hash) : null,
        role: (String(r.role || 'user') as UserRole),
        isBlocked: Number(r.is_blocked || 0) === 1,
        authProvider: (String(r.auth_provider || 'email_otp') as AuthProviderType),
        emailVerified: Number(r.email_verified || 0) === 1,
        telegramId: r.telegram_id ? String(r.telegram_id) : null,
        telegramUsername: r.telegram_username ? String(r.telegram_username) : null,
        telegramPhotoUrl: r.telegram_photo_url ? String(r.telegram_photo_url) : null,
        primaryWallet: r.primary_wallet ? String(r.primary_wallet) : null,
        linkedEvmWallet: r.linked_evm_wallet ? String(r.linked_evm_wallet) : null,
        linkedSolanaWallet: r.linked_solana_wallet ? String(r.linked_solana_wallet) : null,
        linkedTronWallet: r.linked_tron_wallet ? String(r.linked_tron_wallet) : null,
        totpEnabled: Number(r.totp_enabled || 0) === 1,
        totpSecret: r.totp_secret ? String(r.totp_secret) : null,
        tokenVersion: Number(r.token_version || 1),
        lastLoginAt: r.last_login_at ? String(r.last_login_at) : null,
        createdAt: String(r.created_at || new Date().toISOString()),
        updatedAt: String(r.updated_at || new Date().toISOString()),
      };
      memUsers.set(u.id, u);
    }

    const plansRes = await env.DB.prepare('SELECT * FROM subscription_plans ORDER BY sort_order ASC').all<Record<string, unknown>>();
    if ((plansRes.results || []).length > 0) {
      for (const r of plansRes.results!) {
        const p: SubscriptionPlan = {
          id: String(r.id) as SubscriptionPlanId,
          slug: String(r.slug),
          nameFa: String(r.name_fa),
          nameEn: String(r.name_en),
          durationDays: Number(r.duration_days),
          priceUsd: Number(r.price_usd),
          badgeFa: r.badge_fa ? String(r.badge_fa) : undefined,
          badgeEn: r.badge_en ? String(r.badge_en) : undefined,
          isActive: Number(r.is_active ?? 1) === 1,
          sortOrder: Number(r.sort_order ?? 1),
        };
        memPlans.set(p.id, p);
      }
    }

    const subsRes = await env.DB.prepare('SELECT * FROM user_subscriptions').all<Record<string, unknown>>();
    for (const r of subsRes.results || []) {
      const s: UserSubscription = {
        id: String(r.id),
        userId: String(r.user_id),
        planId: String(r.plan_id) as SubscriptionPlanId,
        status: String(r.status) as UserSubscription['status'],
        source: String(r.source) as UserSubscription['source'],
        startedAt: String(r.started_at),
        expiresAt: String(r.expires_at),
        paymentIntentId: r.payment_intent_id ? String(r.payment_intent_id) : null,
        grantedBy: r.granted_by ? String(r.granted_by) : null,
        note: r.note ? String(r.note) : null,
        createdAt: String(r.created_at),
      };
      memSubscriptions.set(s.id, s);
    }

    const promosRes = await env.DB.prepare('SELECT * FROM promo_codes').all<Record<string, unknown>>();
    for (const r of promosRes.results || []) {
      const pc: PromoCodeRecord = {
        code: String(r.code).toUpperCase(),
        discountPct: Number(r.discount_pct || 0),
        grantPlanId: r.grant_plan_id ? (String(r.grant_plan_id) as SubscriptionPlanId) : null,
        maxUses: Number(r.max_uses || 100),
        usedCount: Number(r.used_count || 0),
        isActive: Number(r.is_active ?? 1) === 1,
        expiresAt: r.expires_at ? String(r.expires_at) : null,
        createdAt: String(r.created_at),
      };
      memPromoCodes.set(pc.code, pc);
    }

    const gwRes = await env.DB.prepare('SELECT * FROM gateway_payments ORDER BY created_at DESC LIMIT 500').all<Record<string, unknown>>();
    for (const r of gwRes.results || []) {
      const g: GatewayPaymentOrder = {
        id: String(r.id),
        userId: String(r.user_id),
        planId: String(r.plan_id) as SubscriptionPlanId,
        promoCode: r.promo_code ? String(r.promo_code) : null,
        expectedUsd: Number(r.expected_usd),
        discountUsd: Number(r.discount_usd || 0),
        finalUsd: Number(r.final_usd),
        chain: String(r.chain) as GatewayChainId,
        assetSymbol: String(r.asset_symbol),
        assetAddress: r.asset_address ? String(r.asset_address) : null,
        assetDecimals: Number(r.asset_decimals ?? 18),
        expectedAmountRaw: String(r.expected_amount_raw),
        expectedAmountDisplay: String(r.expected_amount_display),
        senderWallet: String(r.sender_wallet),
        receiverWallet: String(r.receiver_wallet),
        minBlockTimeMs: Number(r.min_block_time_ms),
        status: String(r.status) as GatewayPaymentOrder['status'],
        detectedTxHash: r.detected_tx_hash ? String(r.detected_tx_hash) : null,
        detectedAmountRaw: r.detected_amount_raw ? String(r.detected_amount_raw) : null,
        detectedAt: r.detected_at ? String(r.detected_at) : null,
        confirmedAt: r.confirmed_at ? String(r.confirmed_at) : null,
        expiresAt: String(r.expires_at),
        createdAt: String(r.created_at),
      };
      memGatewayOrders.set(g.id, g);
    }

    const docsRes = await env.DB.prepare('SELECT * FROM feature_docs ORDER BY sort_order ASC').all<Record<string, unknown>>();
    if ((docsRes.results || []).length > 0) {
      memFeatureDocs.clear();
      for (const r of docsRes.results!) {
        const d: FeatureDocItem = {
          id: String(r.id),
          slug: String(r.slug),
          category: String(r.category) as FeatureDocItem['category'],
          version: String(r.version),
          titleFa: String(r.title_fa),
          titleEn: String(r.title_en),
          summaryFa: String(r.summary_fa),
          summaryEn: String(r.summary_en),
          detailsFa: String(r.details_fa),
          detailsEn: String(r.details_en),
          badge: r.badge ? String(r.badge) : undefined,
          icon: String(r.icon || 'sparkles'),
          sortOrder: Number(r.sort_order ?? 1),
          isPublished: Number(r.is_published ?? 1) === 1,
          updatedAt: String(r.updated_at || new Date().toISOString()),
        };
        memFeatureDocs.set(d.id, d);
      }
    }
  } catch (err) {
    console.warn('[PlatformStore D1 hydrate skipped]', err);
  }
}

// ==================== SETTINGS ====================

export function getPlatformSettings(): PlatformAdminSettings {
  return memSettings;
}

export async function savePlatformSettings(
  env: Env,
  patch: Partial<PlatformAdminSettings>
): Promise<PlatformAdminSettings> {
  memSettings = {
    ...memSettings,
    ...patch,
    authSettings: { ...memSettings.authSettings, ...(patch.authSettings || {}) },
    telegramSettings: {
      ...memSettings.telegramSettings,
      ...(patch.telegramSettings || {}),
      groupMod: {
        ...memSettings.telegramSettings.groupMod,
        ...(patch.telegramSettings?.groupMod || {}),
      },
    },
    googleSettings: { ...memSettings.googleSettings, ...(patch.googleSettings || {}) },
    emailSettings: { ...memSettings.emailSettings, ...(patch.emailSettings || {}) },
    gatewaySettings: {
      ...memSettings.gatewaySettings,
      ...(patch.gatewaySettings || {}),
      acceptedAssets: patch.gatewaySettings?.acceptedAssets ?? memSettings.gatewaySettings.acceptedAssets,
      enabledChains: patch.gatewaySettings?.enabledChains ?? memSettings.gatewaySettings.enabledChains,
    },
    aiRpcSettings: { ...memSettings.aiRpcSettings, ...(patch.aiRpcSettings || {}) },
    updatedAt: new Date().toISOString(),
  };
  if (env.DB) {
    await env.DB.prepare(
      `INSERT INTO admin_settings (key, value_json, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
    )
      .bind('platform_config', JSON.stringify(memSettings), memSettings.updatedAt)
      .run();
  }
  notifyDirty();
  return memSettings;
}

// ==================== USERS ====================

export function listAllUsers(): UserRecord[] {
  return Array.from(memUsers.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getUserById(id: string): UserRecord | null {
  return memUsers.get(id) ?? null;
}

export function getOwnerCount(): number {
  let count = 0;
  for (const u of memUsers.values()) {
    if (u.role === 'owner' || u.role === 'admin') count++;
  }
  return count;
}

export function findUserByEmail(email: string): UserRecord | null {
  const clean = email.trim().toLowerCase();
  for (const u of memUsers.values()) {
    if (u.email && u.email.toLowerCase() === clean) return u;
  }
  return null;
}

export function findUserByUsername(username: string): UserRecord | null {
  const clean = username.trim().toLowerCase();
  for (const u of memUsers.values()) {
    if (u.username && u.username.toLowerCase() === clean) return u;
  }
  return null;
}

export function findUserByTelegramId(tgId: string): UserRecord | null {
  const clean = tgId.trim();
  for (const u of memUsers.values()) {
    if (u.telegramId === clean) return u;
  }
  return null;
}

export function findUserByWallet(walletAddress: string): UserRecord | null {
  const clean = walletAddress.trim();
  const lower = clean.toLowerCase();
  for (const u of memUsers.values()) {
    const candidates = [u.primaryWallet, u.linkedEvmWallet, u.linkedSolanaWallet, u.linkedTronWallet];
    for (const c of candidates) {
      if (!c) continue;
      if (c === clean || (c.startsWith('0x') && c.toLowerCase() === lower)) return u;
    }
  }
  return null;
}

export async function upsertUser(env: Env, user: UserRecord): Promise<UserRecord> {
  const updated: UserRecord = { ...user, updatedAt: new Date().toISOString() };
  memUsers.set(updated.id, updated);
  if (env.DB) {
    await env.DB.prepare(
      `INSERT INTO users (
        id, email, username, display_name, password_hash, role, is_blocked, auth_provider,
        email_verified, telegram_id, telegram_username, telegram_photo_url, primary_wallet,
        linked_evm_wallet, linked_solana_wallet, linked_tron_wallet, totp_enabled, totp_secret,
        token_version, last_login_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        email = excluded.email,
        username = excluded.username,
        display_name = excluded.display_name,
        password_hash = excluded.password_hash,
        role = excluded.role,
        is_blocked = excluded.is_blocked,
        auth_provider = excluded.auth_provider,
        email_verified = excluded.email_verified,
        telegram_id = excluded.telegram_id,
        telegram_username = excluded.telegram_username,
        telegram_photo_url = excluded.telegram_photo_url,
        primary_wallet = excluded.primary_wallet,
        linked_evm_wallet = excluded.linked_evm_wallet,
        linked_solana_wallet = excluded.linked_solana_wallet,
        linked_tron_wallet = excluded.linked_tron_wallet,
        totp_enabled = excluded.totp_enabled,
        totp_secret = excluded.totp_secret,
        token_version = excluded.token_version,
        last_login_at = excluded.last_login_at,
        updated_at = excluded.updated_at`
    )
      .bind(
        updated.id,
        updated.email,
        updated.username,
        updated.displayName,
        updated.passwordHash,
        updated.role,
        updated.isBlocked ? 1 : 0,
        updated.authProvider,
        updated.emailVerified ? 1 : 0,
        updated.telegramId,
        updated.telegramUsername,
        updated.telegramPhotoUrl,
        updated.primaryWallet,
        updated.linkedEvmWallet,
        updated.linkedSolanaWallet,
        updated.linkedTronWallet,
        updated.totpEnabled ? 1 : 0,
        updated.totpSecret,
        updated.tokenVersion,
        updated.lastLoginAt,
        updated.createdAt,
        updated.updatedAt
      )
      .run();
  }
  notifyDirty();
  return updated;
}

export async function deleteUserById(env: Env, userId: string): Promise<boolean> {
  if (!memUsers.has(userId)) return false;
  memUsers.delete(userId);
  for (const [sid, sub] of memSubscriptions.entries()) {
    if (sub.userId === userId) memSubscriptions.delete(sid);
  }
  for (const [gid, order] of memGatewayOrders.entries()) {
    if (order.userId === userId && order.status === 'watching_chain') memGatewayOrders.delete(gid);
  }
  if (env.DB) {
    await env.DB.prepare('DELETE FROM user_subscriptions WHERE user_id = ?').bind(userId).run();
    await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId).run();
  }
  notifyDirty();
  return true;
}

export function sanitizeUserForClient(u: UserRecord) {
  const activeSub = getActiveSubscriptionForUser(u.id);
  return {
    id: u.id,
    email: u.email,
    username: u.username,
    displayName: u.displayName,
    bio: u.bio || null,
    role: u.role,
    isBlocked: u.isBlocked,
    authProvider: u.authProvider,
    emailVerified: u.emailVerified,
    telegramId: u.telegramId,
    telegramUsername: u.telegramUsername,
    telegramPhotoUrl: u.telegramPhotoUrl,
    primaryWallet: u.primaryWallet,
    linkedEvmWallet: u.linkedEvmWallet,
    linkedSolanaWallet: u.linkedSolanaWallet,
    linkedTronWallet: u.linkedTronWallet,
    totpEnabled: u.totpEnabled,
    hasPassword: Boolean(u.passwordHash),
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
    activeSubscription: activeSub,
  };
}

// ==================== EMAIL OTP ====================

export async function createEmailOtp(
  env: Env,
  email: string,
  purpose: EmailOtpRecord['purpose'] = 'login'
): Promise<{ record: EmailOtpRecord; code: string }> {
  const cleanEmail = email.trim().toLowerCase();
  const rnd = new Uint32Array(1);
  crypto.getRandomValues(rnd);
  const code = String(100000 + (rnd[0] % 900000));
  const codeHash = await sha256Hex(`${cleanEmail}:${code}`);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
  const record: EmailOtpRecord = {
    id: randomId('otp_'),
    email: cleanEmail,
    codeHash,
    purpose,
    expiresAt,
    attempts: 0,
    used: false,
    createdAt: now.toISOString(),
  };
  memOtps.set(record.id, record);
  if (env.DB) {
    await env.DB.prepare(
      'INSERT INTO email_otps (id, email, code_hash, purpose, expires_at, attempts, used, created_at) VALUES (?, ?, ?, ?, ?, 0, 0, ?)'
    )
      .bind(record.id, record.email, record.codeHash, record.purpose, record.expiresAt, record.createdAt)
      .run();
  }
  notifyDirty();
  return { record, code };
}

export async function verifyEmailOtp(
  env: Env,
  email: string,
  code: string
): Promise<{ ok: boolean; error?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanCode = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) {
    return { ok: false, error: 'کد تایید باید ۶ رقم باشد.' };
  }
  const latest = Array.from(memOtps.values())
    .filter((o) => o.email === cleanEmail && !o.used)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!latest) {
    return { ok: false, error: 'کد فعالی برای این ایمیل یافت نشد. دوباره درخواست ارسال کد بدهید.' };
  }
  if (Date.parse(latest.expiresAt) < Date.now()) {
    return { ok: false, error: 'کد تایید منقضی شده است. کد جدید دریافت کنید.' };
  }
  if (latest.attempts >= 5) {
    return { ok: false, error: 'تعداد تلاش بیش از حد مجاز. لطفاً کد جدید دریافت کنید.' };
  }
  latest.attempts += 1;
  const expectedHash = await sha256Hex(`${cleanEmail}:${cleanCode}`);
  if (expectedHash !== latest.codeHash) {
    notifyDirty();
    return { ok: false, error: 'کد وارد شده صحیح نیست.' };
  }
  latest.used = true;
  if (env.DB) {
    await env.DB.prepare('UPDATE email_otps SET used = 1, attempts = ? WHERE id = ?')
      .bind(latest.attempts, latest.id)
      .run();
  }
  notifyDirty();
  return { ok: true };
}

// ==================== SUBSCRIPTIONS & PLANS ====================

export function listSubscriptionPlans(): SubscriptionPlan[] {
  initDefaults();
  return Array.from(memPlans.values()).sort((a, b) => a.sortOrder - b.sortOrder);
}

export async function updateSubscriptionPlan(
  env: Env,
  planId: SubscriptionPlanId,
  patch: Partial<SubscriptionPlan>
): Promise<SubscriptionPlan | null> {
  const existing = memPlans.get(planId);
  if (!existing) return null;
  const updated: SubscriptionPlan = {
    ...existing,
    ...patch,
    id: existing.id,
    priceUsd:
      patch.priceUsd !== undefined ? Math.max(0.5, Math.round(Number(patch.priceUsd) * 100) / 100) : existing.priceUsd,
    durationDays:
      patch.durationDays !== undefined ? Math.max(1, Math.round(Number(patch.durationDays))) : existing.durationDays,
  };
  memPlans.set(planId, updated);
  if (env.DB) {
    await env.DB.prepare(
      `INSERT INTO subscription_plans (id, slug, name_fa, name_en, duration_days, price_usd, badge_fa, badge_en, is_active, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name_fa = excluded.name_fa, name_en = excluded.name_en,
         duration_days = excluded.duration_days, price_usd = excluded.price_usd,
         badge_fa = excluded.badge_fa, badge_en = excluded.badge_en, is_active = excluded.is_active`
    )
      .bind(
        updated.id,
        updated.slug,
        updated.nameFa,
        updated.nameEn,
        updated.durationDays,
        updated.priceUsd,
        updated.badgeFa ?? null,
        updated.badgeEn ?? null,
        updated.isActive ? 1 : 0,
        updated.sortOrder
      )
      .run();
  }
  notifyDirty();
  return updated;
}

export function getActiveSubscriptionForUser(userId: string): UserSubscription | null {
  const now = Date.now();
  const active = Array.from(memSubscriptions.values())
    .filter((s) => s.userId === userId && s.status === 'active' && Date.parse(s.expiresAt) > now)
    .sort((a, b) => Date.parse(b.expiresAt) - Date.parse(a.expiresAt));
  return active[0] ?? null;
}

export function listAllSubscriptions(userId?: string): UserSubscription[] {
  return Array.from(memSubscriptions.values())
    .filter((s) => (!userId ? true : s.userId === userId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function grantUserSubscription(
  env: Env,
  params: {
    userId: string;
    planId: SubscriptionPlanId;
    source: UserSubscription['source'];
    paymentIntentId?: string | null;
    grantedBy?: string | null;
    note?: string | null;
    customDays?: number;
  }
): Promise<UserSubscription> {
  const plan = memPlans.get(params.planId) || DEFAULT_SUBSCRIPTION_PLANS[0];
  const days = params.customDays ?? plan.durationDays;
  const existing = getActiveSubscriptionForUser(params.userId);
  const startMs = existing ? Math.max(Date.now(), Date.parse(existing.expiresAt)) : Date.now();
  const startedAt = new Date().toISOString();
  const expiresAt = new Date(startMs + days * 86_400_000).toISOString();
  const sub: UserSubscription = {
    id: randomId('sub_'),
    userId: params.userId,
    planId: plan.id,
    status: 'active',
    source: params.source,
    startedAt,
    expiresAt,
    paymentIntentId: params.paymentIntentId ?? null,
    grantedBy: params.grantedBy ?? null,
    note: params.note ?? null,
    createdAt: startedAt,
  };
  memSubscriptions.set(sub.id, sub);
  if (env.DB) {
    await env.DB.prepare(
      `INSERT INTO user_subscriptions (id, user_id, plan_id, status, source, started_at, expires_at, payment_intent_id, granted_by, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        sub.id,
        sub.userId,
        sub.planId,
        sub.status,
        sub.source,
        sub.startedAt,
        sub.expiresAt,
        sub.paymentIntentId,
        sub.grantedBy,
        sub.note,
        sub.createdAt
      )
      .run();
  }
  notifyDirty();
  return sub;
}

export async function revokeUserSubscriptions(env: Env, userId: string): Promise<number> {
  let count = 0;
  for (const s of memSubscriptions.values()) {
    if (s.userId === userId && s.status === 'active') {
      s.status = 'revoked';
      count++;
    }
  }
  if (env.DB && count > 0) {
    await env.DB.prepare("UPDATE user_subscriptions SET status = 'revoked' WHERE user_id = ? AND status = 'active'")
      .bind(userId)
      .run();
  }
  if (count > 0) notifyDirty();
  return count;
}

export function checkLiveBotSubscriptionAccess(params: {
  user: UserRecord | null;
  walletAddress?: string;
}): {
  allowed: boolean;
  reasonFa?: string;
  reasonEn?: string;
  subscription?: UserSubscription | null;
} {
  if (!memSettings.requireSubscriptionForLiveBots) {
    return { allowed: true };
  }
  const resolvedUser = params.user || (params.walletAddress ? findUserByWallet(params.walletAddress) : null);
  if (!resolvedUser) {
    return {
      allowed: false,
      reasonFa: 'برای روشن کردن ربات‌ها در حساب واقعی، ابتدا وارد حساب شوید و اشتراک فعال تهیه کنید (حالت دمو و مشاهده موجودی ولت رایگان است).',
      reasonEn: 'Sign in with an active subscription to activate live trading bots (Free Demo & wallet balance viewing remain open).',
    };
  }
  if (resolvedUser.isBlocked) {
    return {
      allowed: false,
      reasonFa: 'حساب کاربری شما مسدود شده است.',
      reasonEn: 'Your account is currently suspended.',
    };
  }
  if (resolvedUser.role === 'owner' || resolvedUser.role === 'admin') {
    return { allowed: true };
  }
  const active = getActiveSubscriptionForUser(resolvedUser.id);
  if (!active) {
    return {
      allowed: false,
      reasonFa: 'برای اجرای ربات‌ها در حالت واقعی نیاز به اشتراک فعال دارید. از بخش اشتراک، مستقیماً با کیف‌پول پرداخت کنید.',
      reasonEn: 'An active subscription is required to run live trading bots. Subscribe directly via your wallet.',
    };
  }
  return { allowed: true, subscription: active };
}

// ==================== PROMO CODES ====================

export function listPromoCodes(): PromoCodeRecord[] {
  return Array.from(memPromoCodes.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getPromoCode(code: string): PromoCodeRecord | null {
  return memPromoCodes.get(code.trim().toUpperCase()) ?? null;
}

export async function upsertPromoCode(env: Env, promo: PromoCodeRecord): Promise<PromoCodeRecord> {
  const clean: PromoCodeRecord = { ...promo, code: promo.code.trim().toUpperCase() };
  memPromoCodes.set(clean.code, clean);
  if (env.DB) {
    await env.DB.prepare(
      `INSERT INTO promo_codes (code, discount_pct, grant_plan_id, max_uses, used_count, is_active, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(code) DO UPDATE SET
         discount_pct = excluded.discount_pct, grant_plan_id = excluded.grant_plan_id,
         max_uses = excluded.max_uses, used_count = excluded.used_count, is_active = excluded.is_active`
    )
      .bind(
        clean.code,
        clean.discountPct,
        clean.grantPlanId,
        clean.maxUses,
        clean.usedCount,
        clean.isActive ? 1 : 0,
        clean.expiresAt,
        clean.createdAt
      )
      .run();
  }
  notifyDirty();
  return clean;
}

export async function deletePromoCode(env: Env, code: string): Promise<boolean> {
  const clean = code.trim().toUpperCase();
  if (!memPromoCodes.delete(clean)) return false;
  if (env.DB) {
    await env.DB.prepare('DELETE FROM promo_codes WHERE code = ?').bind(clean).run();
  }
  notifyDirty();
  return true;
}

// ==================== GATEWAY ORDERS ====================

export function listGatewayOrders(userId?: string): GatewayPaymentOrder[] {
  return Array.from(memGatewayOrders.values())
    .filter((o) => (!userId ? true : o.userId === userId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getGatewayOrder(id: string): GatewayPaymentOrder | null {
  return memGatewayOrders.get(id) ?? null;
}

export async function saveGatewayOrder(env: Env, order: GatewayPaymentOrder): Promise<GatewayPaymentOrder> {
  memGatewayOrders.set(order.id, order);
  if (env.DB) {
    await env.DB.prepare(
      `INSERT INTO gateway_payments (
        id, user_id, plan_id, promo_code, expected_usd, discount_usd, final_usd,
        chain, asset_symbol, asset_address, asset_decimals, expected_amount_raw, expected_amount_display,
        sender_wallet, receiver_wallet, min_block_time_ms, status, detected_tx_hash, detected_amount_raw,
        detected_at, confirmed_at, expires_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        status = excluded.status,
        detected_tx_hash = excluded.detected_tx_hash,
        detected_amount_raw = excluded.detected_amount_raw,
        detected_at = excluded.detected_at,
        confirmed_at = excluded.confirmed_at`
    )
      .bind(
        order.id,
        order.userId,
        order.planId,
        order.promoCode,
        order.expectedUsd,
        order.discountUsd,
        order.finalUsd,
        order.chain,
        order.assetSymbol,
        order.assetAddress,
        order.assetDecimals,
        order.expectedAmountRaw,
        order.expectedAmountDisplay,
        order.senderWallet,
        order.receiverWallet,
        order.minBlockTimeMs,
        order.status,
        order.detectedTxHash,
        order.detectedAmountRaw,
        order.detectedAt,
        order.confirmedAt,
        order.expiresAt,
        order.createdAt
      )
      .run();
  }
  notifyDirty();
  return order;
}

// ==================== FEATURE DOCS ====================

export function listFeatureDocs(publishedOnly = false): FeatureDocItem[] {
  initDefaults();
  return Array.from(memFeatureDocs.values())
    .filter((d) => (!publishedOnly ? true : d.isPublished))
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

export async function upsertFeatureDoc(env: Env, doc: FeatureDocItem): Promise<FeatureDocItem> {
  const clean: FeatureDocItem = { ...doc, updatedAt: new Date().toISOString() };
  memFeatureDocs.set(clean.id, clean);
  if (env.DB) {
    await env.DB.prepare(
      `INSERT INTO feature_docs (id, slug, category, version, title_fa, title_en, summary_fa, summary_en, details_fa, details_en, badge, icon, sort_order, is_published, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         category = excluded.category, version = excluded.version,
         title_fa = excluded.title_fa, title_en = excluded.title_en,
         summary_fa = excluded.summary_fa, summary_en = excluded.summary_en,
         details_fa = excluded.details_fa, details_en = excluded.details_en,
         badge = excluded.badge, icon = excluded.icon,
         sort_order = excluded.sort_order, is_published = excluded.is_published, updated_at = excluded.updated_at`
    )
      .bind(
        clean.id,
        clean.slug,
        clean.category,
        clean.version,
        clean.titleFa,
        clean.titleEn,
        clean.summaryFa,
        clean.summaryEn,
        clean.detailsFa,
        clean.detailsEn,
        clean.badge ?? null,
        clean.icon,
        clean.sortOrder,
        clean.isPublished ? 1 : 0,
        clean.updatedAt
      )
      .run();
  }
  notifyDirty();
  return clean;
}

export async function deleteFeatureDoc(env: Env, id: string): Promise<boolean> {
  if (!memFeatureDocs.delete(id)) return false;
  if (env.DB) {
    await env.DB.prepare('DELETE FROM feature_docs WHERE id = ?').bind(id).run();
  }
  notifyDirty();
  return true;
}

// ==================== AUDIT LOGS ====================

export function listAuditLogs(limit = 100): AdminAuditLog[] {
  return memAuditLogs.slice(0, limit);
}

export async function recordAuditLog(
  env: Env,
  entry: Omit<AdminAuditLog, 'id' | 'createdAt'>
): Promise<void> {
  const row: AdminAuditLog = {
    id: randomId('aud_'),
    createdAt: new Date().toISOString(),
    ...entry,
  };
  memAuditLogs.unshift(row);
  if (memAuditLogs.length > 300) memAuditLogs.length = 300;
  if (env.DB) {
    await env.DB.prepare(
      'INSERT INTO admin_audit_logs (id, actor_user_id, actor_label, action, target_id, detail_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
      .bind(row.id, row.actorUserId, row.actorLabel, row.action, row.targetId, row.detailJson, row.createdAt)
      .run()
      .catch(() => undefined);
  }
  notifyDirty();
}

export async function pruneOldAuditLogs(env: Env, keepLatest = 50): Promise<number> {
  const removed = Math.max(0, memAuditLogs.length - keepLatest);
  memAuditLogs.splice(keepLatest);
  if (env.DB) {
    await env.DB.prepare(
      'DELETE FROM admin_audit_logs WHERE id NOT IN (SELECT id FROM admin_audit_logs ORDER BY created_at DESC LIMIT ?)'
    )
      .bind(keepLatest)
      .run()
      .catch(() => undefined);
  }
  if (removed > 0) notifyDirty();
  return removed;
}

// ==================== TELEGRAM BOT STATE & CHANNEL DEDUP ====================

export function getOrCreateTelegramChatPrefs(telegramId: string, defaultLang: 'fa' | 'en' = 'fa'): TelegramChatPrefs {
  const id = String(telegramId).trim();
  const existing = memTelegramPrefs.get(id);
  if (existing) return existing;
  const created: TelegramChatPrefs = {
    telegramId: id,
    lang: defaultLang,
    uiMode: 'simple',
    dmTradeAlerts: true,
    dmPriceAlerts: true,
    dmShowDollarAmounts: true,
    activeWallet: null,
    referralCode: `DL${id.slice(-5)}${Math.floor(10 + Math.random() * 89)}`,
    referredBy: null,
    referralCount: 0,
    pendingStep: null,
    pendingPayload: null,
    updatedAt: new Date().toISOString(),
  };
  memTelegramPrefs.set(id, created);
  notifyDirty();
  return created;
}

export function saveTelegramChatPrefs(prefs: TelegramChatPrefs): TelegramChatPrefs {
  prefs.updatedAt = new Date().toISOString();
  memTelegramPrefs.set(prefs.telegramId, prefs);
  notifyDirty();
  return prefs;
}

export function findTelegramPrefsByReferralCode(code: string): TelegramChatPrefs | null {
  const clean = (code || '').trim().toUpperCase();
  if (!clean) return null;
  for (const tp of memTelegramPrefs.values()) {
    if (tp.referralCode.toUpperCase() === clean) return tp;
  }
  return null;
}

export function listAllTelegramChatIds(): string[] {
  const ids = new Set<string>();
  for (const tp of memTelegramPrefs.values()) ids.add(tp.telegramId);
  for (const u of memUsers.values()) {
    if (u.telegramId && !u.isBlocked) ids.add(u.telegramId);
  }
  return Array.from(ids);
}

export function hasPublishedResultPosition(positionId: string): boolean {
  return memPublishedResultPosIds.has(positionId);
}

export function markResultPositionPublished(positionId: string): void {
  memPublishedResultPosIds.add(positionId);
  if (memPublishedResultPosIds.size > 800) {
    const first = memPublishedResultPosIds.values().next().value;
    if (first) memPublishedResultPosIds.delete(first);
  }
  notifyDirty();
}

export function getTelegramUpdateOffset(): number {
  return memTelegramUpdateOffset;
}

export function setTelegramUpdateOffset(offset: number): void {
  if (offset > memTelegramUpdateOffset) {
    memTelegramUpdateOffset = offset;
    notifyDirty();
  }
}

/**
 * Parses numeric Telegram ID(s) configured in Cloudflare Worker Secrets / env (`OWNER_TELEGRAM_ID`).
 * Supports a single numeric ID (e.g. "123456789") or comma/space-separated IDs.
 */
export function getCloudflareOwnerTelegramIds(env?: { OWNER_TELEGRAM_ID?: string }): string[] {
  const raw = (env?.OWNER_TELEGRAM_ID ?? (typeof process !== 'undefined' ? process.env?.OWNER_TELEGRAM_ID : '') ?? '').trim();
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(/[\s,;]+/)
        .map((x) => x.trim())
        .filter((x) => /^\d{4,20}$/.test(x))
    )
  );
}

/**
 * Resolves effective Telegram Owner numeric ID(s):
 * - When Cloudflare secret `OWNER_TELEGRAM_ID` is set, it is the strict authoritative source.
 * - Otherwise falls back to `telegramSettings.ownerTelegramId` saved by an existing Admin.
 */
export function getEffectiveOwnerTelegramIds(env?: { OWNER_TELEGRAM_ID?: string }): string[] {
  const cfIds = getCloudflareOwnerTelegramIds(env);
  if (cfIds.length > 0) return cfIds;
  const fallback = (memSettings.telegramSettings.ownerTelegramId || '').trim();
  if (!fallback) return [];
  return Array.from(
    new Set(
      fallback
        .split(/[\s,;]+/)
        .map((x) => x.trim())
        .filter((x) => /^\d{4,20}$/.test(x))
    )
  );
}

export function isOwnerTelegramId(telegramId: string | number | null | undefined, env?: { OWNER_TELEGRAM_ID?: string }): boolean {
  const id = String(telegramId ?? '').trim();
  if (!id) return false;
  return getEffectiveOwnerTelegramIds(env).includes(id);
}

export function resolveTelegramBotToken(env?: { TELEGRAM_BOT_TOKEN?: string }): string {
  const cfToken = (
    env?.TELEGRAM_BOT_TOKEN ??
    (typeof process !== 'undefined' ? process.env?.TELEGRAM_BOT_TOKEN : '') ??
    ''
  ).trim();
  if (cfToken) return cfToken;
  return memSettings.telegramSettings.botToken.trim();
}

export function resolveTelegramBotUsername(env?: { TELEGRAM_BOT_USERNAME?: string }): string {
  const cfUser = (
    env?.TELEGRAM_BOT_USERNAME ??
    (typeof process !== 'undefined' ? process.env?.TELEGRAM_BOT_USERNAME : '') ??
    ''
  )
    .replace(/^@/, '')
    .trim();
  if (cfUser) return cfUser;
  return memSettings.telegramSettings.botUsername.replace(/^@/, '').trim();
}

export function resolveTelegramWebhookSecret(env?: { TELEGRAM_WEBHOOK_SECRET?: string }): string {
  const cfSec = (
    env?.TELEGRAM_WEBHOOK_SECRET ??
    (typeof process !== 'undefined' ? process.env?.TELEGRAM_WEBHOOK_SECRET : '') ??
    ''
  ).trim();
  if (cfSec) return cfSec;
  return (memSettings.telegramSettings.webhookSecret || '').trim();
}
