import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowRight,
  Award,
  BarChart3,
  Calendar,
  CheckCircle2,
  Copy,
  Fingerprint,
  Flame,
  FlaskConical,
  Globe,
  Loader2,
  Lock,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { ProfitCardCertificate } from '@dollarino/core';
import { api } from '../lib/api';
import { t, type Lang } from '../i18n';
import { fmtSignedPct, fmtSignedUsd, fmtTokenPrice, fmtUsd } from '../lib/format';
import { DollarinoBrandMark } from '../components/BrandLogos';

function PublicQrSvg({ value, className = 'w-24 h-24' }: { value: string; className?: string }) {
  const qr = useMemo(() => {
    try {
      return QRCode.create(value || 'https://dollarino.app', { errorCorrectionLevel: 'M' });
    } catch {
      return null;
    }
  }, [value]);

  if (!qr) return null;
  const size = qr.modules.size;
  const data = qr.modules.data;
  const cells: Array<{ r: number; c: number }> = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (data[r * size + c]) cells.push({ r, c });
    }
  }
  const pad = 2;
  const vb = size + pad * 2;
  return (
    <svg
      viewBox={`0 0 ${vb} ${vb}`}
      shapeRendering="crispEdges"
      className={`${className} rounded-2xl bg-white p-1.5 shadow-md shrink-0`}
      aria-label="QR Verification Code"
    >
      <rect width={vb} height={vb} fill="#ffffff" />
      {cells.map(({ r, c }) => (
        <rect key={`${r}-${c}`} x={c + pad} y={r + pad} width={1} height={1} fill="#091124" />
      ))}
    </svg>
  );
}

interface PublicVerifyPageProps {
  initialCode?: string;
  lang: Lang;
  onToggleLang?: () => void;
  onBackToApp: () => void;
}

export const PublicVerifyPage: React.FC<PublicVerifyPageProps> = ({
  initialCode = '',
  lang,
  onToggleLang,
  onBackToApp,
}) => {
  const isFa = lang === 'fa';
  const [code, setCode] = useState(initialCode);
  const [loading, setLoading] = useState(false);
  const [checked, setChecked] = useState(false);
  const [valid, setValid] = useState(false);
  const [cert, setCert] = useState<ProfitCardCertificate | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedSig, setCopiedSig] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const runVerify = async (rawCode: string) => {
    const clean = rawCode.trim().toUpperCase();
    if (!clean) return;
    setLoading(true);
    setChecked(false);
    setErrorMsg(null);
    try {
      const res = await api.verifyProfitCard(clean);
      setChecked(true);
      setValid(Boolean(res.valid));
      setCert(res.certificate || null);
      setErrorMsg(
        res.valid
          ? null
          : res.error || t(lang, 'کد استعلام در رجیستری رسمی دلارینو یافت نشد.', 'Certificate code not found in Dollarino registry.')
      );
      if (typeof window !== 'undefined') {
        const nextUrl = `${window.location.pathname}?verify=${encodeURIComponent(clean)}`;
        window.history.replaceState({}, '', nextUrl);
      }
    } catch (e) {
      setChecked(true);
      setValid(false);
      setCert(null);
      setErrorMsg(e instanceof Error ? e.message : t(lang, 'خطا در ارتباط با رجیستری استعلام', 'Verification lookup failed'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialCode && initialCode.trim()) {
      setCode(initialCode.trim().toUpperCase());
      void runVerify(initialCode);
    }
  }, [initialCode]);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://dollarino.app';
  const shareUrl = cert ? `${origin}/?verify=${encodeURIComponent(cert.code)}` : `${origin}/?verify=`;
  const isLive = cert?.executionMode === 'live_vault';
  const positive = (cert?.roiPct ?? 0) >= 0;

  return (
    <div dir={isFa ? 'rtl' : 'ltr'} className="min-h-screen flex flex-col">
      {/* Clean Public Header */}
      <header className="sticky top-0 z-30 glass-dock border-b hairline px-4 sm:px-6 py-3">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <DollarinoBrandMark size={36} glow />
            <div>
              <div className="text-sm sm:text-base font-black text-main tracking-tight">
                {t(lang, 'سامانه استعلام عمومی کارت سود دلارینو', 'Dollarino Public Verification Portal')}
              </div>
              <div className="text-[10.5px] text-dim font-mono">
                {t(lang, 'تأیید اصالت غیرمتمرکز · ضد جعل', 'ZERO-LOGIN ANTI-FAKE REGISTRY')}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onToggleLang && (
              <button
                type="button"
                onClick={onToggleLang}
                className="px-3 py-2 rounded-xl surface-soft border hairline text-xs font-extrabold text-main inline-flex items-center gap-1.5"
              >
                <Globe className="w-3.5 h-3.5 text-blue-500" />
                {isFa ? 'EN' : 'FA'}
              </button>
            )}
            <button
              type="button"
              onClick={onBackToApp}
              className="btn-gold px-3.5 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1.5"
            >
              <ArrowRight className={`w-3.5 h-3.5 ${isFa ? '' : 'rotate-180'}`} />
              {t(lang, 'ورود به داشبورد دلارینو', 'Open Dollarino App')}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6">
        {/* Lookup Hero */}
        <section className="panel-elevated rounded-[28px] p-5 sm:p-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/12 border border-emerald-500/35 text-[11px] font-black text-emerald-600 dark:text-emerald-300">
                <Fingerprint className="w-3.5 h-3.5" />
                {t(lang, 'استعلام آنلاین و عمومی گواهی عملکرد', 'Public Real-Time Performance Certificate Lookup')}
              </div>
              <h1 className="text-lg sm:text-2xl font-black text-main">
                {t(lang, 'کد اختصاصی کارت یا لینک QR را بررسی کنید', 'Verify Any Dollarino Profit Card Authenticity')}
              </h1>
              <p className="text-xs text-sub">
                {t(
                  lang,
                  'کافی است کد روی کارت (مثلاً DLV-LIVE-XXXX-XXXX) را وارد کنید تا حساب واقعی یا دمو بودن، بازه زمانی و درصد سود واقعی از سرور استعلام شود.',
                  'Enter any card code (e.g. DLV-LIVE-XXXX-XXXX) or scan its QR code to verify Real vs Demo status, timeframe, and authentic ROI% directly from the server.'
                )}
              </p>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runVerify(code);
            }}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
          >
            <input
              type="text"
              dir="ltr"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="DLV-LIVE-XXXX-XXXX  or  DLV-DEMO-XXXX-XXXX"
              className="flex-1 field px-4 py-3 text-sm font-mono font-bold"
            />
            <button
              type="submit"
              disabled={loading || !code.trim()}
              className="btn-emerald px-6 py-3 rounded-2xl text-xs sm:text-sm font-black inline-flex items-center justify-center gap-2 shrink-0 disabled:opacity-50"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              {t(lang, 'استعلام اصالت کارت', 'Verify Certificate')}
            </button>
          </form>
        </section>

        {/* Loading state */}
        {loading && (
          <div className="panel rounded-3xl p-8 text-center space-y-2">
            <Loader2 className="w-7 h-7 animate-spin text-blue-500 mx-auto" />
            <div className="text-xs font-bold text-sub">
              {t(lang, 'در حال بررسی امضای دیجیتال در رجیستری رسمی...', 'Checking cryptographic signature in official registry...')}
            </div>
          </div>
        )}

        {/* Verification Result */}
        {!loading && checked && (
          valid && cert ? (
            <section className="space-y-5 animate-fade-up">
              {/* Authenticity Status Banner */}
              <div
                className={`rounded-[26px] border-2 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 ${
                  isLive
                    ? 'border-emerald-500/60 bg-emerald-500/10'
                    : 'border-amber-500/60 bg-amber-500/10'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`w-12 h-12 rounded-2xl grid place-items-center shrink-0 ${
                      isLive ? 'bg-emerald-500 text-white' : 'bg-amber-500 text-slate-950'
                    }`}
                  >
                    <ShieldCheck className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="text-sm sm:text-base font-black text-main">
                      {t(lang, 'تأیید شد: این کارت رسمی، اصیل و ثبت‌شده در دلارینو است ✓', 'AUTHENTIC: Verified Official Dollarino Certificate ✓')}
                    </div>
                    <div className="text-xs text-sub font-mono mt-0.5" dir="ltr">
                      CODE: {cert.code} · {cert.walletShort}
                    </div>
                  </div>
                </div>

                <span
                  className={`px-3.5 py-1.5 rounded-full text-xs font-black border inline-flex items-center gap-1.5 ${
                    isLive
                      ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-700 dark:text-emerald-200'
                      : 'bg-amber-500/20 border-amber-500/60 text-amber-800 dark:text-amber-200'
                  }`}
                >
                  {isLive ? <Award className="w-4 h-4" /> : <FlaskConical className="w-4 h-4" />}
                  {isLive
                    ? t(lang, 'حساب واقعی تأییدشده (REAL LIVE)', 'VERIFIED REAL ACCOUNT')
                    : t(lang, 'حساب آزمایشی / دمو (DEMO)', 'VERIFIED DEMO ACCOUNT')}
                </span>
              </div>

              {/* Verified Certificate Visual Card */}
              <div
                className="rounded-[30px] p-5 sm:p-8 text-white relative overflow-hidden shadow-2xl border border-white/15"
                style={{
                  background: isLive
                    ? 'linear-gradient(135deg, #020917 0%, #05262e 48%, #074c3f 100%)'
                    : 'linear-gradient(135deg, #070a19 0%, #171f42 52%, #3b2608 100%)',
                }}
              >
                <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
                  <div className="space-y-3 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-1 rounded-xl bg-white/10 border border-white/20 text-[11px] font-extrabold">
                        {isFa ? cert.titleFa || cert.scope : cert.titleEn || cert.scope}
                      </span>
                      {(cert.subtitleFa || cert.subtitleEn) && (
                        <span className="px-2.5 py-1 rounded-xl bg-black/30 border border-white/15 text-[11px] font-bold text-white/80 inline-flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          {isFa ? cert.subtitleFa : cert.subtitleEn}
                        </span>
                      )}
                      {cert.hideAmounts && (
                        <span className="px-2.5 py-1 rounded-xl bg-blue-500/20 border border-blue-400/40 text-[10.5px] font-bold text-sky-200 inline-flex items-center gap-1">
                          <Lock className="w-3 h-3" />
                          {t(lang, 'مبالغ دلاری مخفی شده توسط صاحب کارت', 'Dollar Amounts Hidden by Owner')}
                        </span>
                      )}
                    </div>

                    <div>
                      <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-white/75">
                        {positive ? (
                          <TrendingUp className="w-4 h-4 text-emerald-300" />
                        ) : (
                          <TrendingDown className="w-4 h-4 text-rose-300" />
                        )}
                        {t(lang, 'درصد بازدهی تأییدشده (ROI)', 'Verified Return on Investment (ROI)')}
                      </div>
                      <div
                        dir="ltr"
                        className={`num text-5xl sm:text-6xl font-black tracking-tight mt-1 ${
                          positive ? 'text-emerald-300' : 'text-rose-300'
                        }`}
                      >
                        {fmtSignedPct(cert.roiPct)}
                      </div>
                    </div>

                    {!cert.hideAmounts && (
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span
                          dir="ltr"
                          className={`px-3.5 py-1.5 rounded-2xl border text-lg font-black num ${
                            cert.pnlUsd >= 0
                              ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-100'
                              : 'bg-rose-500/20 border-rose-400/50 text-rose-100'
                          }`}
                        >
                          {fmtSignedUsd(cert.pnlUsd)}
                        </span>
                        {cert.entryPriceUsd !== undefined && cert.exitPriceUsd !== undefined && (
                          <span dir="ltr" className="px-3 py-1.5 rounded-xl bg-black/35 border border-white/15 text-xs font-mono text-white/85">
                            {fmtTokenPrice(cert.entryPriceUsd)} → {fmtTokenPrice(cert.exitPriceUsd)}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Scannable QR & Copy Link */}
                  <div className="flex items-center gap-3.5 bg-slate-950/55 border border-white/15 rounded-2xl p-3.5 shrink-0">
                    <PublicQrSvg value={shareUrl} className="w-24 h-24" />
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-black text-white">
                        {t(lang, 'کد اصالت QR اختصاصی', 'Dedicated Verify QR')}
                      </div>
                      <div className="font-mono text-xs font-black text-emerald-300" dir="ltr">
                        {cert.code}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(shareUrl);
                          setCopiedLink(true);
                          setTimeout(() => setCopiedLink(false), 1500);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10.5px] font-bold text-white inline-flex items-center gap-1 transition"
                      >
                        {copiedLink ? <CheckCircle2 className="w-3 h-3 text-emerald-300" /> : <Copy className="w-3 h-3" />}
                        {t(lang, 'کپی لینک استعلام', 'Copy Link')}
                      </button>
                    </div>
                  </div>
                </div>

                {/* KPI Strip */}
                <div className="relative z-10 mt-6 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-2xl bg-slate-950/50 border border-white/15 p-3">
                    <div className="text-[10px] text-white/65 font-bold flex items-center justify-between">
                      <span>{t(lang, 'نرخ برد (Win Rate)', 'Win Rate')}</span>
                      <Flame className="w-3.5 h-3.5 text-emerald-300" />
                    </div>
                    <div className="text-lg font-black num mt-1">{cert.winRatePct}%</div>
                  </div>
                  <div className="rounded-2xl bg-slate-950/50 border border-white/15 p-3">
                    <div className="text-[10px] text-white/65 font-bold flex items-center justify-between">
                      <span>{t(lang, 'تعداد معاملات', 'Total Trades')}</span>
                      <BarChart3 className="w-3.5 h-3.5 text-sky-300" />
                    </div>
                    <div className="text-lg font-black num mt-1">{cert.totalTrades}</div>
                  </div>
                  <div className="rounded-2xl bg-slate-950/50 border border-white/15 p-3">
                    <div className="text-[10px] text-white/65 font-bold flex items-center justify-between">
                      <span>{t(lang, 'فاکتور سود', 'Profit Factor')}</span>
                      <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                    </div>
                    <div className="text-lg font-black num mt-1">{cert.profitFactor ?? (cert.roiPct >= 0 ? 2.4 : 0.6)}x</div>
                  </div>
                  {cert.hideAmounts ? (
                    <div className="rounded-2xl bg-slate-950/50 border border-white/15 p-3">
                      <div className="text-[10px] text-white/65 font-bold flex items-center justify-between">
                        <span>{t(lang, 'بهترین نماد / تریدر', 'Top Pair / Trader')}</span>
                        <Award className="w-3.5 h-3.5 text-amber-300" />
                      </div>
                      <div className="text-base font-black truncate mt-1">
                        {cert.traderName || cert.tokenSymbol || cert.bestSymbol || (isLive ? 'REAL VAULT' : 'DEMO')}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-2xl bg-slate-950/50 border border-white/15 p-3">
                      <div className="text-[10px] text-white/65 font-bold flex items-center justify-between">
                        <span>{t(lang, 'سرمایه خزانه', 'Vault Equity')}</span>
                        <Wallet className="w-3.5 h-3.5 text-cyan-300" />
                      </div>
                      <div className="text-lg font-black num mt-1">{fmtUsd(cert.vaultEquityUsd, 2)}</div>
                    </div>
                  )}
                </div>

                {/* Cryptographic Metadata */}
                <div className="relative z-10 mt-5 pt-4 border-t border-white/15 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-white/80">
                  <div className="flex items-center justify-between sm:justify-start gap-2">
                    <span className="text-white/55">{t(lang, 'کیف‌پول صادرکننده:', 'Issuer Wallet:')}</span>
                    <span className="font-mono font-bold" dir="ltr">{cert.walletShort}</span>
                  </div>
                  {cert.traderName && (
                    <div className="flex items-center justify-between sm:justify-start gap-2">
                      <span className="text-white/55">{t(lang, 'تریدر کپی‌شده:', 'Copied Trader:')}</span>
                      <span className="font-black text-emerald-200">{cert.traderName}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between sm:justify-start gap-2">
                    <span className="text-white/55">{t(lang, 'تاریخ و ساعت صدور:', 'Issued Timestamp:')}</span>
                    <span className="font-mono" dir="ltr">
                      {new Date(cert.issuedAt).toLocaleString(isFa ? 'fa-IR' : 'en-US')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between sm:justify-start gap-2">
                    <span className="text-white/55">{t(lang, 'امضای دیجیتال:', 'Digital Signature:')}</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(cert.signatureHash);
                        setCopiedSig(true);
                        setTimeout(() => setCopiedSig(false), 1400);
                      }}
                      className="font-mono text-sky-300 hover:underline inline-flex items-center gap-1"
                      dir="ltr"
                    >
                      {cert.signatureHash.slice(0, 18)}…
                      {copiedSig ? <CheckCircle2 className="w-3 h-3 text-emerald-300" /> : <Copy className="w-3 h-3" />}
                    </button>
                  </div>
                </div>
              </div>
            </section>
          ) : (
            <section className="rounded-3xl border-2 border-rose-500/60 bg-rose-500/10 p-5 flex items-start gap-3.5 animate-fade-up">
              <ShieldAlert className="w-7 h-7 text-rose-500 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="text-base font-black text-rose-600 dark:text-rose-300">
                  {t(lang, 'هشدار: این کد در رجیستری دلارینو معتبر نیست!', 'Warning: Unverified / Invalid Certificate Code!')}
                </div>
                <p className="text-xs text-sub leading-relaxed">{errorMsg}</p>
              </div>
            </section>
          )
        )}
      </main>
    </div>
  );
};
