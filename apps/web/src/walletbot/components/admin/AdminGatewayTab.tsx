import { useMemo, useState } from 'react';
import { CheckCircle2, Download, Gift, Plus, RefreshCw, Save, Trash2, Wallet } from 'lucide-react';
import type { Lang } from '../../i18n';
import {
  platformApi,
  type AcceptedGatewayAsset,
  type GatewayChainId,
  type GatewayPaymentOrder,
  type SubscriptionPlanItem,
} from '../../lib/platformApi';
import { connectEvmWallet, connectSolanaWallet, connectTronWallet } from '../../lib/web3';

const ALL_CHAINS: GatewayChainId[] = ['bsc', 'ethereum', 'base', 'arbitrum', 'solana', 'tron'];

export function AdminGatewayTab({
  lang,
  settings,
  plans,
  promos,
  orders,
  onReload,
  onNotify,
}: {
  lang: Lang;
  settings: any;
  plans: SubscriptionPlanItem[];
  promos: Array<{ code: string; discountPct: number; grantPlanId: string | null; maxUses: number; usedCount: number; isActive: boolean }>;
  orders: GatewayPaymentOrder[];
  onReload: () => Promise<void>;
  onNotify: (msg: string, ok?: boolean) => void;
}) {
  const isFa = lang === 'fa';
  const gw = settings?.gatewaySettings || {
    receiverEvm: '',
    receiverSolana: '',
    receiverTron: '',
    enabledChains: ALL_CHAINS,
    acceptedAssets: [] as AcceptedGatewayAsset[],
    tolerancePct: 1.5,
  };

  const [receiverEvm, setReceiverEvm] = useState<string>(gw.receiverEvm || '');
  const [receiverSolana, setReceiverSolana] = useState<string>(gw.receiverSolana || '');
  const [receiverTron, setReceiverTron] = useState<string>(gw.receiverTron || '');
  const [enabledChains, setEnabledChains] = useState<GatewayChainId[]>(gw.enabledChains || ALL_CHAINS);
  const [assets, setAssets] = useState<AcceptedGatewayAsset[]>(gw.acceptedAssets || []);
  const [requireSub, setRequireSub] = useState<boolean>(settings?.requireSubscriptionForLiveBots !== false);
  const [saving, setSaving] = useState(false);

  // Custom token form
  const [customChain, setCustomChain] = useState<GatewayChainId>('bsc');
  const [customSymbol, setCustomSymbol] = useState('');
  const [customAddr, setCustomAddr] = useState('');
  const [customDecimals, setCustomDecimals] = useState('18');

  // Plan price drafts
  const [planPrices, setPlanPrices] = useState<Record<string, number>>(
    Object.fromEntries(plans.map((p) => [p.id, p.priceUsd]))
  );

  // Promo form
  const [promoCode, setPromoCode] = useState('');
  const [promoDiscount, setPromoDiscount] = useState('25');
  const [promoGrantPlan, setPromoGrantPlan] = useState('');
  const [orderFilter, setOrderFilter] = useState<'all' | 'confirmed' | 'watching_chain' | 'other'>('all');

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (orderFilter === 'confirmed') return o.status === 'confirmed';
      if (orderFilter === 'watching_chain') return o.status === 'watching_chain';
      if (orderFilter === 'other') return o.status !== 'confirmed' && o.status !== 'watching_chain';
      return true;
    });
  }, [orders, orderFilter]);

  const confirmedRevenue = useMemo(
    () => orders.filter((o) => o.status === 'confirmed').reduce((acc, o) => acc + Number(o.finalUsd || 0), 0),
    [orders]
  );

  const exportOrdersCsv = () => {
    const rows = [
      ['id', 'user', 'planId', 'chain', 'assetSymbol', 'finalUsd', 'status', 'txHash', 'createdAt'],
      ...filteredOrders.map((o) => [
        o.id,
        o.userLabel || o.userId,
        o.planId,
        o.chain,
        o.assetSymbol,
        o.finalUsd,
        o.status,
        o.detectedTxHash || '',
        o.createdAt,
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, "'")}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dollarino-orders-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleConnectAdminWallet = async (kind: 'evm' | 'solana' | 'tron') => {
    try {
      if (kind === 'evm') {
        const res = await connectEvmWallet('trustwallet');
        setReceiverEvm(res.address);
        onNotify(isFa ? `کیف‌پول EVM متصل شد: ${res.address.slice(0, 8)}...` : `EVM wallet connected`, true);
      } else if (kind === 'solana') {
        const res = await connectSolanaWallet();
        setReceiverSolana(res.address);
        onNotify(isFa ? `کیف‌پول Solana متصل شد` : `Solana wallet connected`, true);
      } else {
        const res = await connectTronWallet();
        setReceiverTron(res.address);
        onNotify(isFa ? `کیف‌پول TRON متصل شد` : `TRON wallet connected`, true);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Connect failed', false);
    }
  };

  const handleSaveGateway = async () => {
    setSaving(true);
    try {
      await platformApi.admin.updateSettings({
        requireSubscriptionForLiveBots: requireSub,
        gatewaySettings: {
          ...gw,
          receiverEvm: receiverEvm.trim(),
          receiverSolana: receiverSolana.trim(),
          receiverTron: receiverTron.trim(),
          enabledChains,
          acceptedAssets: assets,
        },
      });
      onNotify(isFa ? 'تنظیمات درگاه و کیف‌پول مدیر ذخیره شد.' : 'Gateway & receiver wallets saved.', true);
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Save failed', false);
    } finally {
      setSaving(false);
    }
  };

  const handleAddCustomToken = () => {
    const sym = customSymbol.trim().toUpperCase();
    const addr = customAddr.trim();
    if (!sym || !addr) return;
    const newItem: AcceptedGatewayAsset = {
      id: `custom-${customChain}-${sym.toLowerCase()}-${Date.now()}`,
      chain: customChain,
      symbol: sym,
      name: `${sym} (Custom)`,
      address: addr,
      decimals: Number(customDecimals || 18),
      enabled: true,
      isStablecoin: ['USDT', 'USDC', 'DAI', 'USDD'].includes(sym),
    };
    setAssets((prev) => [newItem, ...prev]);
    setCustomSymbol('');
    setCustomAddr('');
  };

  const handleSavePlanPrice = async (plan: SubscriptionPlanItem) => {
    try {
      await platformApi.admin.updatePlan(plan.id, { priceUsd: Number(planPrices[plan.id] ?? plan.priceUsd) });
      onNotify(isFa ? `قیمت پلن ${plan.nameFa} بروزرسانی شد.` : `Plan ${plan.id} updated.`, true);
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Update failed', false);
    }
  };

  const handleCreatePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await platformApi.admin.savePromo({
        code: promoCode,
        discountPct: promoGrantPlan ? 100 : Number(promoDiscount),
        grantPlanId: (promoGrantPlan || null) as any,
        maxUses: 100,
      });
      setPromoCode('');
      onNotify(isFa ? 'کد تخفیف/هدیه ساخته شد.' : 'Promo code created.', true);
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed', false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. Admin Receiver Wallets (1-click connect inside site!) */}
      <div className="tg-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black flex items-center gap-2">
              <Wallet className="w-4 h-4 text-blue-500" />
              <span>{isFa ? 'کیف‌پول‌های دریافت‌کننده درگاه (کیف‌پول مدیر)' : 'Admin Gateway Receiver Wallets'}</span>
            </h3>
            <p className="text-[11px] text-dim">
              {isFa
                ? 'با کلیک روی اتصال، کیف‌پول خودتان را به‌عنوان حساب مقصد پرداخت مستقیم کاربران ثبت کنید.'
                : 'Connect your personal EVM / Solana / TRON wallets directly as subscription payment receivers.'}
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
            <input
              type="checkbox"
              checked={requireSub}
              onChange={(e) => setRequireSub(e.target.checked)}
              className="w-4 h-4 accent-blue-500"
            />
            <span>{isFa ? 'الزام اشتراک برای ربات‌های واقعی' : 'Require Sub for Live Bots'}</span>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {/* EVM */}
          <div className="surface-soft rounded-xl p-3 border border-[var(--glass-border)] space-y-2">
            <div className="flex items-center justify-between text-xs font-black">
              <span>EVM (BSC / ETH / Base / ARB)</span>
              <button
                type="button"
                onClick={() => void handleConnectAdminWallet('evm')}
                className="text-[11px] text-blue-500 hover:underline cursor-pointer"
              >
                {isFa ? 'اتصال ولت مدیر' : 'Connect Wallet'}
              </button>
            </div>
            <input
              type="text"
              value={receiverEvm}
              onChange={(e) => setReceiverEvm(e.target.value)}
              placeholder="0x..."
              dir="ltr"
              className="w-full px-2.5 py-2 rounded-lg surface-soft border border-[var(--glass-border)] text-[11px] num"
            />
          </div>

          {/* Solana */}
          <div className="surface-soft rounded-xl p-3 border border-[var(--glass-border)] space-y-2">
            <div className="flex items-center justify-between text-xs font-black">
              <span>Solana (SOL & SPL)</span>
              <button
                type="button"
                onClick={() => void handleConnectAdminWallet('solana')}
                className="text-[11px] text-purple-500 hover:underline cursor-pointer"
              >
                {isFa ? 'اتصال ولت مدیر' : 'Connect Wallet'}
              </button>
            </div>
            <input
              type="text"
              value={receiverSolana}
              onChange={(e) => setReceiverSolana(e.target.value)}
              placeholder="Solana Base58..."
              dir="ltr"
              className="w-full px-2.5 py-2 rounded-lg surface-soft border border-[var(--glass-border)] text-[11px] num"
            />
          </div>

          {/* Tron */}
          <div className="surface-soft rounded-xl p-3 border border-[var(--glass-border)] space-y-2">
            <div className="flex items-center justify-between text-xs font-black">
              <span>TRON (TRX & TRC20)</span>
              <button
                type="button"
                onClick={() => void handleConnectAdminWallet('tron')}
                className="text-[11px] text-rose-500 hover:underline cursor-pointer"
              >
                {isFa ? 'اتصال ولت مدیر' : 'Connect Wallet'}
              </button>
            </div>
            <input
              type="text"
              value={receiverTron}
              onChange={(e) => setReceiverTron(e.target.value)}
              placeholder="T..."
              dir="ltr"
              className="w-full px-2.5 py-2 rounded-lg surface-soft border border-[var(--glass-border)] text-[11px] num"
            />
          </div>
        </div>

        {/* Enabled Chains */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-black text-sub">{isFa ? 'شبکه‌های فعال در درگاه:' : 'Enabled Chains:'}</div>
          <div className="flex flex-wrap gap-1.5">
            {ALL_CHAINS.map((ch) => {
              const active = enabledChains.includes(ch);
              return (
                <button
                  key={ch}
                  type="button"
                  onClick={() =>
                    setEnabledChains((prev) => (prev.includes(ch) ? prev.filter((x) => x !== ch) : [...prev, ch]))
                  }
                  className={`px-3 py-1 rounded-lg text-[11px] font-black border cursor-pointer ${
                    active ? 'bg-blue-500 text-white border-blue-500' : 'surface-soft border-[var(--glass-border)] text-dim'
                  }`}
                >
                  {ch.toUpperCase()}
                </button>
              );
            })}
          </div>
        </div>

        {/* Accepted Tokens + Add Custom Token */}
        <div className="space-y-2">
          <div className="text-[11px] font-black text-sub">
            {isFa ? 'توکن‌ها و استیبل‌کوین‌های مجاز در درگاه:' : 'Accepted Tokens & Stablecoins:'}
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-1">
            {assets.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() =>
                  setAssets((prev) => prev.map((x) => (x.id === a.id ? { ...x, enabled: !x.enabled } : x)))
                }
                className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold border cursor-pointer ${
                  a.enabled
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-600 dark:text-emerald-300'
                    : 'surface-soft border-[var(--glass-border)] text-dim opacity-60'
                }`}
              >
                {a.chain.toUpperCase()} · {a.symbol}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <select
              value={customChain}
              onChange={(e) => setCustomChain(e.target.value as GatewayChainId)}
              className="px-2.5 py-1.5 rounded-lg surface-soft border border-[var(--glass-border)] text-xs font-bold"
            >
              {ALL_CHAINS.map((c) => (
                <option key={c} value={c}>{c.toUpperCase()}</option>
              ))}
            </select>
            <input
              type="text"
              value={customSymbol}
              onChange={(e) => setCustomSymbol(e.target.value)}
              placeholder="Symbol (e.g. PEPE)"
              dir="ltr"
              className="w-28 px-2.5 py-1.5 rounded-lg surface-soft border border-[var(--glass-border)] text-xs"
            />
            <input
              type="text"
              value={customAddr}
              onChange={(e) => setCustomAddr(e.target.value)}
              placeholder="Token Contract / Mint"
              dir="ltr"
              className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg surface-soft border border-[var(--glass-border)] text-xs"
            />
            <input
              type="number"
              value={customDecimals}
              onChange={(e) => setCustomDecimals(e.target.value)}
              placeholder="Decimals"
              className="w-20 px-2.5 py-1.5 rounded-lg surface-soft border border-[var(--glass-border)] text-xs"
            />
            <button
              type="button"
              onClick={handleAddCustomToken}
              className="px-3 py-1.5 rounded-lg surface-soft border border-[var(--glass-border)] text-xs font-black flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isFa ? 'افزودن توکن' : 'Add Token'}</span>
            </button>
          </div>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={handleSaveGateway}
          className="btn-tg px-5 py-2.5 rounded-xl text-xs font-black flex items-center gap-2 cursor-pointer"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? '...' : isFa ? 'ذخیره تنظیمات درگاه و ولت مدیر' : 'Save Gateway Config'}</span>
        </button>
      </div>

      {/* 2. Plan Prices + Promo Codes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="tg-card p-4 space-y-2.5">
          <div className="text-xs font-black">{isFa ? 'مدیریت قیمت پلن‌های اشتراک ($)' : 'Subscription Plan Pricing ($)'}</div>
          <div className="space-y-2">
            {plans.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-2 p-2 rounded-xl surface-soft border border-[var(--glass-border)]">
                <span className="text-xs font-bold">{isFa ? p.nameFa : p.nameEn} ({p.durationDays}d)</span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    step="0.5"
                    value={planPrices[p.id] ?? p.priceUsd}
                    onChange={(e) => setPlanPrices((prev) => ({ ...prev, [p.id]: Number(e.target.value) }))}
                    className="w-20 px-2 py-1 rounded-lg surface-soft border border-[var(--glass-border)] text-xs num font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSavePlanPrice(p)}
                    className="px-2.5 py-1 rounded-lg bg-blue-500 text-white text-[11px] font-black cursor-pointer"
                  >
                    {isFa ? 'ثبت' : 'Save'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="tg-card p-4 space-y-2.5">
          <div className="text-xs font-black flex items-center gap-1.5">
            <Gift className="w-4 h-4 text-amber-500" />
            <span>{isFa ? 'کد تخفیف و کد هدیه اشتراک' : 'Promo & Gift Codes'}</span>
          </div>
          <form onSubmit={handleCreatePromo} className="flex flex-wrap items-center gap-1.5">
            <input
              type="text"
              value={promoCode}
              onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
              placeholder="VIP50"
              dir="ltr"
              className="w-28 px-2.5 py-1.5 rounded-lg surface-soft border border-[var(--glass-border)] text-xs uppercase"
              required
            />
            <input
              type="number"
              value={promoDiscount}
              onChange={(e) => setPromoDiscount(e.target.value)}
              placeholder="% Off"
              className="w-20 px-2.5 py-1.5 rounded-lg surface-soft border border-[var(--glass-border)] text-xs"
            />
            <select
              value={promoGrantPlan}
              onChange={(e) => setPromoGrantPlan(e.target.value)}
              className="px-2 py-1.5 rounded-lg surface-soft border border-[var(--glass-border)] text-xs"
            >
              <option value="">{isFa ? 'فقط تخفیف ٪' : 'Discount % Only'}</option>
              <option value="1m">{isFa ? 'هدیه ۱ ماهه' : 'Gift 1M'}</option>
              <option value="3m">{isFa ? 'هدیه ۳ ماهه' : 'Gift 3M'}</option>
              <option value="6m">{isFa ? 'هدیه ۶ ماهه' : 'Gift 6M'}</option>
              <option value="1y">{isFa ? 'هدیه ۱ ساله' : 'Gift 1Y'}</option>
            </select>
            <button type="submit" className="px-3 py-1.5 rounded-lg btn-tg text-xs font-black cursor-pointer">
              {isFa ? 'ساخت' : 'Add'}
            </button>
          </form>
          <div className="space-y-1 max-h-36 overflow-y-auto">
            {promos.map((pr) => (
              <div key={pr.code} className="px-2.5 py-1.5 rounded-lg surface-soft flex items-center justify-between text-[11px]">
                <span className="font-black num">
                  {pr.code} — {pr.grantPlanId ? `GIFT ${pr.grantPlanId.toUpperCase()}` : `${pr.discountPct}% OFF`} ({pr.usedCount}/{pr.maxUses})
                </span>
                <button
                  type="button"
                  onClick={() => void platformApi.admin.deletePromo(pr.code).then(onReload)}
                  className="text-rose-500 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 3. Gateway Orders Table */}
      <div className="tg-card p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-black">{isFa ? 'تراکنش‌های درگاه مستقیم کیف‌پول' : 'Direct Wallet Gateway Orders'}</span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 text-[10px] font-black num">
              ${confirmedRevenue.toFixed(2)} {isFa ? 'درآمد تاییدشده' : 'confirmed'}
            </span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {[
              { id: 'all' as const, fa: 'همه', en: 'All' },
              { id: 'confirmed' as const, fa: 'تاییدشده', en: 'Confirmed' },
              { id: 'watching_chain' as const, fa: 'در انتظار', en: 'Watching' },
              { id: 'other' as const, fa: 'سایر', en: 'Other' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setOrderFilter(f.id)}
                className={`px-2 py-1 rounded-lg text-[10px] font-black cursor-pointer ${
                  orderFilter === f.id ? 'bg-blue-500 text-white' : 'surface-soft text-sub'
                }`}
              >
                {isFa ? f.fa : f.en}
              </button>
            ))}
            <button
              type="button"
              onClick={exportOrdersCsv}
              className="px-2 py-1 rounded-lg surface-soft border border-[var(--glass-border)] text-[10px] font-black flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3 h-3" />
              <span>CSV</span>
            </button>
          </div>
        </div>
        {filteredOrders.length === 0 ? (
          <p className="text-xs text-dim">{isFa ? 'تراکنشی در این فیلتر یافت نشد.' : 'No matching gateway orders.'}</p>
        ) : (
          <div className="space-y-1.5 max-h-72 overflow-y-auto">
            {filteredOrders.map((o) => (
              <div
                key={o.id}
                className="p-2.5 rounded-xl surface-soft border border-[var(--glass-border)] flex flex-wrap items-center justify-between gap-2 text-[11px]"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="font-black">
                    {o.userLabel || o.userId} • {o.planId.toUpperCase()} • {o.expectedAmountDisplay} {o.assetSymbol} ({o.chain})
                  </div>
                  <div className="text-[10px] text-dim num truncate" dir="ltr">
                    {o.senderWallet.slice(0, 8)}... → {o.receiverWallet.slice(0, 8)}...
                    {o.detectedTxHash ? ` | tx: ${o.detectedTxHash.slice(0, 12)}...` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <span
                    className={`px-2 py-0.5 rounded-full font-black text-[10px] ${
                      o.status === 'confirmed'
                        ? 'bg-emerald-500/15 text-emerald-500'
                        : o.status === 'watching_chain'
                          ? 'bg-blue-500/15 text-blue-500'
                          : 'bg-slate-500/15 text-dim'
                    }`}
                  >
                    {o.status}
                  </span>
                  {o.status !== 'confirmed' && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          void platformApi.admin
                            .recheckGatewayOrder(o.id)
                            .then((r) => {
                              onNotify(r.confirmed ? 'Confirmed on-chain!' : r.reason || 'Not detected yet', r.confirmed);
                              return onReload();
                            })
                        }
                        className="p-1.5 rounded-lg surface-soft border border-[var(--glass-border)] cursor-pointer"
                        title={isFa ? 'استعلام مجدد شبکه' : 'Re-scan chain'}
                      >
                        <RefreshCw className="w-3.5 h-3.5 text-blue-500" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void platformApi.admin
                            .confirmGatewayOrder(o.id)
                            .then(() => {
                              onNotify(isFa ? 'تایید دستی انجام شد' : 'Manually confirmed', true);
                              return onReload();
                            })
                        }
                        className="p-1.5 rounded-lg bg-emerald-500/15 text-emerald-500 cursor-pointer"
                        title={isFa ? 'تایید دستی' : 'Force Confirm'}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
