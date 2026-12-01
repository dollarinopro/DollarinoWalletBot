import { useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  Bot,
  Radar,
  ShieldCheck,
  TrendingUp,
  X,
} from 'lucide-react';
import type { VaultId, WalletSessionState } from '@dollarino/core';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import { fmtUsd } from '../lib/format';

export type VaultModalMode = 'deposit' | 'withdraw' | 'transfer';

const VAULT_META: Record<
  VaultId,
  {
    fa: string;
    en: string;
    subFa: string;
    subEn: string;
    color: string;
    ring: string;
    Icon: typeof Bot;
  }
> = {
  copy: {
    fa: 'خزانه کپی‌ترید',
    en: 'Copy-Trade Vault',
    subFa: 'ربات‌های کپی نهنگ‌ها',
    subEn: 'Whale copy bots',
    color: 'text-sky-400',
    ring: 'border-sky-500/45 bg-sky-500/12',
    Icon: Bot,
  },
  radar: {
    fa: 'خزانه رادار دکس‌اسکنر',
    en: 'DexScreener Radar Vault',
    subFa: 'اسکلپ زنده و خرید روی چارت',
    subEn: 'Live radar & chart scalps',
    color: 'text-violet-400',
    ring: 'border-violet-500/45 bg-violet-500/12',
    Icon: Radar,
  },
  compound: {
    fa: 'خزانه سود مرکب',
    en: 'Compound Plan Vault',
    subFa: 'استراتژی ۷۰/۲۰/۱۰ هوشمند',
    subEn: '70/20/10 compound engine',
    color: 'text-emerald-400',
    ring: 'border-emerald-500/45 bg-emerald-500/12',
    Icon: TrendingUp,
  },
};

export function getSubVaultFree(session: WalletSessionState, vault: VaultId): number {
  if (vault === 'radar') return session.radarVaultBalanceUsd ?? session.vaults?.radar?.freeBalanceUsd ?? 0;
  if (vault === 'compound') return session.compoundVaultBalanceUsd ?? session.vaults?.compound?.freeBalanceUsd ?? 0;
  return session.copyVaultBalanceUsd ?? session.vaults?.copy?.freeBalanceUsd ?? session.vaultBalanceUsd ?? 0;
}

export function VaultTransferModal({
  open,
  lang,
  session,
  initialMode = 'deposit',
  initialVault = 'copy',
  onClose,
  onDeposit,
  onWithdraw,
  onTransfer,
}: {
  open: boolean;
  lang: Lang;
  session: WalletSessionState;
  initialMode?: VaultModalMode;
  initialVault?: VaultId;
  onClose: () => void;
  onDeposit: (amountUsd: number, vault: VaultId) => Promise<void>;
  onWithdraw: (amountUsd: number, vault: VaultId) => Promise<void>;
  onTransfer: (fromVault: VaultId, toVault: VaultId, amountUsd: number) => Promise<void>;
}) {
  const [mode, setMode] = useState<VaultModalMode>(initialMode);
  const [vault, setVault] = useState<VaultId>(initialVault === 'compound' ? 'copy' : initialVault);
  const [toVault, setToVault] = useState<VaultId>(initialVault === 'radar' ? 'copy' : 'radar');
  const [amount, setAmount] = useState('50');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const safeVault: VaultId = initialVault === 'compound' ? 'copy' : initialVault;
    setMode(initialMode);
    setVault(safeVault);
    setToVault(safeVault === 'radar' ? 'copy' : 'radar');
    const maxAvail =
      initialMode === 'deposit'
        ? session.mainWalletBalanceUsd
        : getSubVaultFree(session, safeVault);
    const suggested = Math.min(50, Math.max(10, Math.floor(maxAvail)));
    setAmount(String(suggested > 0 ? suggested : 25));
  }, [open, initialMode, initialVault, session]);

  if (!open) return null;

  const availableSourceUsd =
    mode === 'deposit' ? session.mainWalletBalanceUsd : getSubVaultFree(session, vault);
  const parsedAmount = Number(amount || 0);
  const invalid =
    !Number.isFinite(parsedAmount) ||
    parsedAmount < 1 ||
    parsedAmount > availableSourceUsd ||
    (mode === 'transfer' && vault === toVault);

  const handleSubmit = async () => {
    if (invalid || busy) return;
    setBusy(true);
    try {
      if (mode === 'deposit') {
        await onDeposit(parsedAmount, vault);
      } else if (mode === 'withdraw') {
        await onWithdraw(parsedAmount, vault);
      } else {
        await onTransfer(vault, toVault, parsedAmount);
      }
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const vaultList: VaultId[] = ['copy', 'radar'];

  return (
    <div
      dir={lang === 'fa' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[85] bg-slate-950/70 backdrop-blur-md grid place-items-center p-4"
      onClick={onClose}
    >
      <div
        className="panel-elevated rounded-[28px] w-full max-w-md p-5 space-y-4 shadow-2xl border border-white/10"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-black text-base text-main">
              {t(lang, 'مدیریت خزانه‌های مجزا و بودجه دلارینو', 'Manage Isolated Dollarino Vaults')}
            </h3>
            <p className="text-[11px] text-dim mt-0.5">
              {t(
                lang,
                'خزانه کپی‌ترید و خزانه رادار دکس بودجه جدا دارند و استراتژی سود مرکب روی رشد سود عمل می‌کند.',
                'Copy-Trade and Live DexScreener Radar use isolated budgets, while Compound Strategy scales profits.'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-xl surface-soft grid place-items-center text-dim hover:text-main shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl surface-soft">
          {(
            [
              { id: 'deposit', labelFa: 'شارژ خزانه', labelEn: 'Deposit', Icon: ArrowDownToLine },
              { id: 'withdraw', labelFa: 'برداشت به ولت', labelEn: 'Withdraw', Icon: ArrowUpFromLine },
              { id: 'transfer', labelFa: 'انتقال بین خزانه‌ها', labelEn: 'Transfer', Icon: ArrowLeftRight },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={`py-2 px-2 rounded-xl text-[11px] font-black inline-flex items-center justify-center gap-1 transition cursor-pointer ${
                mode === m.id
                  ? 'bg-blue-600 text-white shadow'
                  : 'text-sub hover:text-main'
              }`}
            >
              <m.Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t(lang, m.labelFa, m.labelEn)}</span>
            </button>
          ))}
        </div>

        {/* Vault Selector */}
        <div className="space-y-2">
          <div className="text-[11px] font-extrabold text-dim">
            {mode === 'deposit'
              ? t(lang, 'خزانه مقصد شارژ را انتخاب کنید:', 'Select destination vault:')
              : mode === 'withdraw'
                ? t(lang, 'از کدام خزانه به کیف‌پول اصلی برداشت شود؟', 'Withdraw from which vault?')
                : t(lang, 'خزانه مبدا انتقال:', 'Source vault:')}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {vaultList.map((vid) => {
              const meta = VAULT_META[vid];
              const active = vault === vid;
              const freeBal = getSubVaultFree(session, vid);
              return (
                <button
                  key={vid}
                  type="button"
                  onClick={() => {
                    setVault(vid);
                    if (mode === 'transfer' && toVault === vid) {
                      setToVault(vaultList.find((x) => x !== vid) || 'copy');
                    }
                  }}
                  className={`p-2.5 rounded-2xl border text-right transition cursor-pointer ${
                    active ? meta.ring : 'surface-soft border-transparent hover:border-[var(--line-strong)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <meta.Icon className={`w-4 h-4 ${meta.color}`} />
                    {active && <span className="w-2 h-2 rounded-full bg-emerald-400" />}
                  </div>
                  <div className="text-[11px] font-black text-main leading-tight">
                    {t(lang, meta.fa, meta.en)}
                  </div>
                  <div className="text-[11px] font-black num text-sub mt-1">
                    {fmtUsd(freeBal, 2)}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Destination vault when in Transfer mode */}
        {mode === 'transfer' && (
          <div className="space-y-2">
            <div className="text-[11px] font-extrabold text-dim">
              {t(lang, 'خزانه مقصد انتقال:', 'Destination vault:')}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {vaultList
                .filter((vid) => vid !== vault)
                .map((vid) => {
                  const meta = VAULT_META[vid];
                  const active = toVault === vid;
                  return (
                    <button
                      key={vid}
                      type="button"
                      onClick={() => setToVault(vid)}
                      className={`p-2.5 rounded-2xl border flex items-center justify-between gap-2 transition cursor-pointer ${
                        active ? meta.ring : 'surface-soft border-transparent hover:border-[var(--line-strong)]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5 text-xs font-black text-main">
                        <meta.Icon className={`w-4 h-4 ${meta.color}`} />
                        {t(lang, meta.fa, meta.en)}
                      </span>
                      <span className="text-[11px] font-black num text-dim">
                        {fmtUsd(getSubVaultFree(session, vid), 2)}
                      </span>
                    </button>
                  );
                })}
            </div>
          </div>
        )}

        {/* Source Balance Pill */}
        <div className="surface-soft rounded-2xl p-3 flex items-center justify-between text-xs">
          <span className="text-dim font-bold">
            {mode === 'deposit'
              ? t(lang, 'موجودی آزاد کیف‌پول اصلی:', 'Main Wallet Balance:')
              : t(lang, `نقد آزاد ${VAULT_META[vault].fa}:`, `${VAULT_META[vault].en} Free Cash:`)}
          </span>
          <span className="num font-black text-main">{fmtUsd(availableSourceUsd, 2)}</span>
        </div>

        {/* Amount Input + Quick Presets */}
        <div className="space-y-2">
          <input
            type="number"
            min="1"
            step="1"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            dir="ltr"
            className="w-full dl-input rounded-2xl px-4 py-3 text-base font-black num text-center"
            placeholder="50"
          />
          <div className="grid grid-cols-5 gap-1.5">
            {[25, 50, 100, 250].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setAmount(String(v))}
                className="py-1.5 rounded-xl surface-soft hover:border-[var(--line-strong)] text-xs font-extrabold num text-main cursor-pointer"
              >
                ${v}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setAmount(String(Math.floor(availableSourceUsd)))}
              className="py-1.5 rounded-xl bg-amber-500/15 border border-amber-500/35 text-[11px] font-black text-amber-500 cursor-pointer"
            >
              MAX
            </button>
          </div>
        </div>

        {/* Submit */}
        <button
          type="button"
          disabled={busy || invalid}
          onClick={() => void handleSubmit()}
          className="w-full btn-gold py-3 rounded-2xl text-sm font-black disabled:opacity-50 cursor-pointer"
        >
          {busy
            ? '...'
            : mode === 'deposit'
              ? t(lang, `واریز $${parsedAmount || 0} به ${VAULT_META[vault].fa}`, `Deposit $${parsedAmount || 0} to ${VAULT_META[vault].en}`)
              : mode === 'withdraw'
                ? t(lang, `برداشت $${parsedAmount || 0} از ${VAULT_META[vault].fa} به ولت`, `Withdraw $${parsedAmount || 0} to Main Wallet`)
                : t(lang, `انتقال $${parsedAmount || 0} ← ${VAULT_META[toVault].fa}`, `Transfer $${parsedAmount || 0} → ${VAULT_META[toVault].en}`)}
        </button>

        <div className="flex items-center gap-1.5 text-[10px] text-dim justify-center">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>
            {t(
              lang,
              'موجودی هر خزانه کاملاً مجزا است؛ ربات یک بخش هرگز به خزانه بخش دیگر دسترسی ندارد.',
              'Each vault is 100% isolated — no engine can ever touch another vault’s funds.'
            )}
          </span>
        </div>
      </div>
    </div>
  );
}
