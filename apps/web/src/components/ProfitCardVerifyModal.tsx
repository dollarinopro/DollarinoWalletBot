import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Award,
  CheckCircle2,
  Copy,
  Fingerprint,
  FlaskConical,
  Loader2,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { ProfitCardCertificate } from '@dollarino/core';
import { api } from '../lib/api';
import { t, type Lang } from '../i18n';
import { fmtSignedPct, fmtSignedUsd, fmtUsd } from '../lib/format';
import { DollarinoBrandMark } from './BrandLogos';

interface ProfitCardVerifyModalProps {
  open: boolean;
  initialCode?: string;
  lang: Lang;
  onClose: () => void;
}

export const ProfitCardVerifyModal: React.FC<ProfitCardVerifyModalProps> = ({
  open,
  initialCode,
  lang,
  onClose,
}) => {
  const [code, setCode] = useState(initialCode || '');
  const [loading, setLoading] = useState(false);
  const [checked, setChecked] = useState(false);
  const [valid, setValid] = useState(false);
  const [cert, setCert] = useState<ProfitCardCertificate | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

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
      setErrorMsg(res.valid ? null : res.error || t(lang, 'کد معتبر یافت نشد.', 'Certificate not found.'));
    } catch (e) {
      setChecked(true);
      setValid(false);
      setCert(null);
      setErrorMsg(e instanceof Error ? e.message : 'خطا در استعلام کد اصالت');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    if (initialCode) {
      setCode(initialCode);
      void runVerify(initialCode);
    }
  }, [open, initialCode]);

  if (!open) return null;

  return createPortal(
    <div
      dir={lang === 'fa' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/75 backdrop-blur-md p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="panel-elevated w-full max-w-xl rounded-[28px] p-5 sm:p-6 space-y-4 animate-fade-up">
        <div className="flex items-start justify-between gap-3 pb-3 border-b hairline">
          <div className="flex items-center gap-3">
            <DollarinoBrandMark size={36} glow />
            <div>
              <h2 className="text-base sm:text-lg font-black text-main flex items-center gap-2">
                <Fingerprint className="w-5 h-5 text-emerald-500" />
                {t(lang, 'استعلام رسمی اصالت کارت سود دلارینو', 'Dollarino Official Profit Card Verifier')}
              </h2>
              <p className="text-[11px] text-sub mt-0.5">
                {t(
                  lang,
                  'بررسی مستقیم از رجیستری سرور برای تایید واقعی یا دمو بودن کارت و جلوگیری از کارت‌های جعلی',
                  'Direct server-registry lookup confirming authentic Live vs Demo account execution'
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-full surface-soft grid place-items-center text-sub hover:text-main"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runVerify(code);
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            dir="ltr"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="DLV-LIVE-XXXX-XXXX  or  DLV-DEMO-XXXX-XXXX"
            className="flex-1 surface-soft px-3.5 py-2.5 rounded-xl text-xs font-mono font-bold text-main outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            disabled={loading || !code.trim()}
            className="btn-gold px-4 py-2.5 rounded-xl text-xs font-black inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            {t(lang, 'استعلام اصالت', 'Verify')}
          </button>
        </form>

        {/* Result Card */}
        {checked && (
          valid && cert ? (
            <div
              className={`rounded-2xl border-2 p-4 space-y-3.5 ${
                cert.executionMode === 'live_vault'
                  ? 'border-emerald-500/60 bg-emerald-500/8'
                  : 'border-amber-500/60 bg-amber-500/8'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck
                    className={`w-6 h-6 ${
                      cert.executionMode === 'live_vault' ? 'text-emerald-500' : 'text-amber-500'
                    }`}
                  />
                  <div>
                    <div className="text-sm font-black text-main">
                      {t(lang, 'کارت سود و ضرر رسمی و معتبر است (غیرجعلی)', 'Authentic Verified Dollarino Card')}
                    </div>
                    <div className="text-[11px] font-mono text-sub" dir="ltr">
                      {cert.code}
                    </div>
                  </div>
                </div>

                {/* Unforgeable Mode Stamp */}
                <span
                  className={`px-3 py-1 rounded-full text-xs font-black border inline-flex items-center gap-1.5 ${
                    cert.executionMode === 'live_vault'
                      ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-700 dark:text-emerald-200'
                      : 'bg-amber-500/20 border-amber-500/60 text-amber-800 dark:text-amber-200'
                  }`}
                >
                  {cert.executionMode === 'live_vault' ? <Award className="w-3.5 h-3.5" /> : <FlaskConical className="w-3.5 h-3.5" />}
                  {cert.executionMode === 'live_vault'
                    ? t(lang, 'مهر رسمی حساب واقعی (REAL LIVE)', 'VERIFIED REAL LIVE ACCOUNT')
                    : t(lang, 'مهر رسمی حساب آزمایشی (DEMO)', 'VERIFIED DEMO / PAPER ACCOUNT')}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="panel rounded-xl p-2.5">
                  <div className="text-[10px] text-dim font-bold">{t(lang, 'بازدهی (ROI)', 'ROI')}</div>
                  <div
                    className={`text-base font-black num mt-0.5 ${
                      cert.roiPct >= 0 ? 'text-emerald-500' : 'text-rose-500'
                    }`}
                    dir="ltr"
                  >
                    {fmtSignedPct(cert.roiPct)}
                  </div>
                </div>
                <div className="panel rounded-xl p-2.5">
                  <div className="text-[10px] text-dim font-bold">{t(lang, 'سود/زیان خالص', 'Net PnL')}</div>
                  <div
                    className={`text-base font-black num mt-0.5 ${
                      cert.pnlUsd >= 0 ? 'text-emerald-500' : 'text-rose-500'
                    }`}
                    dir="ltr"
                  >
                    {fmtSignedUsd(cert.pnlUsd)}
                  </div>
                </div>
                <div className="panel rounded-xl p-2.5">
                  <div className="text-[10px] text-dim font-bold">{t(lang, 'نرخ برد', 'Win Rate')}</div>
                  <div className="text-base font-black num text-main mt-0.5">{cert.winRatePct}%</div>
                </div>
                <div className="panel rounded-xl p-2.5">
                  <div className="text-[10px] text-dim font-bold">{t(lang, 'ارزش خزانه', 'Vault Equity')}</div>
                  <div className="text-base font-black num text-main mt-0.5">{fmtUsd(cert.vaultEquityUsd, 2)}</div>
                </div>
              </div>

              <div className="panel rounded-xl p-3 space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-dim">{t(lang, 'کیف‌پول صادرکننده:', 'Issuer Wallet:')}</span>
                  <span className="font-mono font-bold text-main" dir="ltr">{cert.walletShort}</span>
                </div>
                {cert.tokenSymbol && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-dim">{t(lang, 'توکن معامله:', 'Token:')}</span>
                    <span className="font-black text-main">{cert.tokenSymbol} ({cert.chain?.toUpperCase()})</span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-dim">{t(lang, 'زمان صدور رسمی:', 'Issued At:')}</span>
                  <span className="font-mono text-sub" dir="ltr">
                    {new Date(cert.issuedAt).toLocaleString(lang === 'fa' ? 'fa-IR' : 'en-US')}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-dim">{t(lang, 'امضای دیجیتال:', 'Digital Signature:')}</span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(cert.signatureHash);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1400);
                    }}
                    className="font-mono text-[10px] text-blue-600 dark:text-sky-300 inline-flex items-center gap-1 hover:underline"
                    dir="ltr"
                  >
                    {cert.signatureHash.slice(0, 18)}…
                    {copied ? <CheckCircle2 className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border-2 border-rose-500/60 bg-rose-500/10 p-4 flex items-start gap-3">
              <ShieldAlert className="w-6 h-6 text-rose-500 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="text-sm font-black text-rose-600 dark:text-rose-300">
                  {t(lang, 'هشدار: کد استعلام نامعتبر است!', 'Warning: Unverified / Invalid Code!')}
                </div>
                <p className="text-xs text-sub leading-relaxed">{errorMsg}</p>
              </div>
            </div>
          )
        )}
      </div>
    </div>,
    document.body
  );
};
