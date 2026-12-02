import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Crown,
  Gift,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import type { Lang } from '../i18n';
import {
  platformApi,
  type AcceptedGatewayAsset,
  type ActiveSubscriptionInfo,
  type AuthUserProfile,
  type GatewayChainId,
  type GatewayPaymentOrder,
  type SubscriptionPlanId,
  type SubscriptionPlanItem,
} from '../lib/platformApi';
import {
  connectEvmWallet,
  connectSolanaWallet,
  connectTronWallet,
  sendEvmOnChainTx,
  sendSolanaGatewayTransfer,
  sendTronGatewayTransfer,
} from '../lib/web3';

const CHAIN_NAMES: Record<GatewayChainId, { fa: string; en: string }> = {
  bsc: { fa: 'BSC (BEP20)', en: 'BNB Smart Chain' },
  ethereum: { fa: 'Ethereum (ERC20)', en: 'Ethereum' },
  base: { fa: 'Base', en: 'Base' },
  arbitrum: { fa: 'Arbitrum', en: 'Arbitrum' },
  solana: { fa: 'Solana (SPL)', en: 'Solana' },
  tron: { fa: 'TRON (TRC20)', en: 'TRON' },
};

export function SubscriptionModal({
  open,
  lang,
  user,
  connectedWalletAddress,
  onClose,
  onOpenAuth,
  onSubscribed,
}: {
  open: boolean;
  lang: Lang;
  user: AuthUserProfile | null;
  connectedWalletAddress?: string;
  onClose: () => void;
  onOpenAuth: () => void;
  onSubscribed: () => Promise<void> | void;
}) {
  const isFa = lang === 'fa';
  const [loading, setLoading] = useState(false);
  const [plans, setPlans] = useState<SubscriptionPlanItem[]>([]);
  const [activeSub, setActiveSub] = useState<ActiveSubscriptionInfo | null>(null);
  const [acceptedAssets, setAcceptedAssets] = useState<AcceptedGatewayAsset[]>([]);
  const [configuredChains, setConfiguredChains] = useState<GatewayChainId[]>([]);
  const [orders, setOrders] = useState<GatewayPaymentOrder[]>([]);

  const [selectedPlanId, setSelectedPlanId] = useState<SubscriptionPlanId>('6m');
  const [selectedChain, setSelectedChain] = useState<GatewayChainId>('bsc');
  const [selectedAssetId, setSelectedAssetId] = useState<string>('bsc-usdt');
  const [promoCode, setPromoCode] = useState('');
  const [senderWallet, setSenderWallet] = useState('');
  const [quoteInfo, setQuoteInfo] = useState<{
    finalUsd: number;
    discountUsd: number;
    amountDisplay: string;
    symbol: string;
  } | null>(null);

  const [activeOrder, setActiveOrder] = useState<GatewayPaymentOrder | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [paying, setPaying] = useState(false);
  const pollRef = useRef<number | null>(null);
  const signedHintRef = useRef<string | undefined>(undefined);

  const loadStatus = async () => {
    setLoading(true);
    try {
      const res = await platformApi.getSubscriptionStatus();
      setPlans(res.plans || []);
      setActiveSub(res.activeSubscription);
      setAcceptedAssets(res.gateway.acceptedAssets || []);
      setConfiguredChains(res.gateway.configuredChains || []);
      setOrders(res.orders || []);
      if (res.gateway.configuredChains.length > 0 && !res.gateway.configuredChains.includes(selectedChain)) {
        setSelectedChain(res.gateway.configuredChains[0]);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) {
      if (pollRef.current) window.clearInterval(pollRef.current);
      return;
    }
    void loadStatus();
    if (connectedWalletAddress && !connectedWalletAddress.toLowerCase().startsWith('0xde00')) {
      setSenderWallet(connectedWalletAddress);
    } else if (user?.primaryWallet) {
      setSenderWallet(user.primaryWallet);
    }
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [open]);

  const chainAssets = useMemo(
    () => acceptedAssets.filter((a) => a.chain === selectedChain),
    [acceptedAssets, selectedChain]
  );

  useEffect(() => {
    if (chainAssets.length > 0 && !chainAssets.some((a) => a.id === selectedAssetId)) {
      setSelectedAssetId(chainAssets[0].id);
    }
  }, [chainAssets, selectedAssetId]);

  useEffect(() => {
    if (!open || !selectedPlanId || !selectedChain || !selectedAssetId) return;
    const asset = chainAssets.find((a) => a.id === selectedAssetId);
    if (!asset) return;
    void platformApi
      .quoteGateway({
        planId: selectedPlanId,
        chain: selectedChain,
        assetId: asset.id,
        assetSymbol: asset.symbol,
        assetAddress: asset.address,
        assetDecimals: asset.decimals,
        promoCode: promoCode.trim() || undefined,
      })
      .then((res) => {
        setQuoteInfo({
          finalUsd: res.finalUsd,
          discountUsd: res.discountUsd,
          amountDisplay: res.quote.amountDisplay,
          symbol: res.asset.symbol,
        });
      })
      .catch(() => setQuoteInfo(null));
  }, [open, selectedPlanId, selectedChain, selectedAssetId, promoCode, chainAssets]);

  // Automatic Gateway Verification Polling (no tx hash input from user!)
  useEffect(() => {
    if (!open || !activeOrder || activeOrder.status !== 'watching_chain') {
      if (pollRef.current) window.clearInterval(pollRef.current);
      return;
    }
    pollRef.current = window.setInterval(async () => {
      try {
        const res = await platformApi.verifyGatewayOrder(activeOrder.id, signedHintRef.current);
        setActiveOrder(res.order);
        if (res.confirmed) {
          if (pollRef.current) window.clearInterval(pollRef.current);
          setStatusMsg({
            ok: true,
            text: isFa
              ? 'پرداخت شما به‌صورت خودکار روی شبکه تایید شد و اشتراک فعال گردید!'
              : 'On-chain payment confirmed automatically! Subscription activated.',
          });
          await loadStatus();
          await onSubscribed();
        }
      } catch {
        // ignore transient errors while watching chain
      }
    }, 3500);
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [open, activeOrder?.id, activeOrder?.status]);

  if (!open) return null;

  const handleConnectPayingWallet = async () => {
    setStatusMsg(null);
    try {
      if (selectedChain === 'solana') {
        const res = await connectSolanaWallet();
        setSenderWallet(res.address);
      } else if (selectedChain === 'tron') {
        const res = await connectTronWallet();
        setSenderWallet(res.address);
      } else {
        const res = await connectEvmWallet('trustwallet');
        setSenderWallet(res.address);
      }
    } catch (err) {
      setStatusMsg({ ok: false, text: err instanceof Error ? err.message : 'Wallet connect failed' });
    }
  };

  const handleRedeemPromo = async () => {
    if (!user) {
      onOpenAuth();
      return;
    }
    if (!promoCode.trim()) return;
    setPaying(true);
    setStatusMsg(null);
    try {
      const res = await platformApi.redeemPromo(promoCode.trim());
      if (res.isDiscountOnly) {
        setStatusMsg({
          ok: true,
          text: isFa
            ? `کد تخفیف ${res.discountPct}% روی سفارش اعمال شد.`
            : `${res.discountPct}% discount applied to checkout.`,
        });
      } else {
        setStatusMsg({
          ok: true,
          text: isFa ? 'اشتراک هدیه با موفقیت فعال شد!' : 'Gift subscription activated!',
        });
        await loadStatus();
        await onSubscribed();
      }
    } catch (err) {
      setStatusMsg({ ok: false, text: err instanceof Error ? err.message : 'Promo failed' });
    } finally {
      setPaying(false);
    }
  };

  const handleDirectWalletPay = async () => {
    if (!user) {
      onOpenAuth();
      return;
    }
    const asset = chainAssets.find((a) => a.id === selectedAssetId);
    if (!asset) {
      setStatusMsg({
        ok: false,
        text: isFa
          ? 'هنوز هیچ کیف‌پول دریافت‌کننده‌ای در پنل مدیریت برای این شبکه متصل نشده است.'
          : 'No admin receiver wallet is configured for this chain yet.',
      });
      return;
    }
    let activeSender = senderWallet.trim();
    if (!activeSender) {
      await handleConnectPayingWallet();
      return;
    }

    setPaying(true);
    setStatusMsg(null);
    signedHintRef.current = undefined;
    try {
      const created = await platformApi.createGatewayOrder({
        planId: selectedPlanId,
        chain: selectedChain,
        assetId: asset.id,
        assetSymbol: asset.symbol,
        assetAddress: asset.address,
        assetDecimals: asset.decimals,
        senderWallet: activeSender,
        promoCode: promoCode.trim() || undefined,
      });
      setActiveOrder(created.order);

      // Prompt user's connected wallet to manually sign & send direct transfer to admin's wallet
      let txHash: string | undefined;
      if (created.paymentPayload.kind === 'evm' && created.paymentPayload.evmTx) {
        const { provider, address } = await connectEvmWallet('trustwallet');
        txHash = await sendEvmOnChainTx(
          provider,
          address,
          selectedChain as 'ethereum' | 'bsc' | 'base' | 'arbitrum',
          created.paymentPayload.evmTx
        );
      } else if (created.paymentPayload.kind === 'solana' && created.paymentPayload.solanaTransfer) {
        txHash = await sendSolanaGatewayTransfer({
          fromAddress: activeSender,
          toAddress: created.paymentPayload.solanaTransfer.to,
          mint: created.paymentPayload.solanaTransfer.mint,
          amountRaw: created.paymentPayload.solanaTransfer.amountRaw,
        });
      } else if (created.paymentPayload.kind === 'tron' && created.paymentPayload.tronTransfer) {
        txHash = await sendTronGatewayTransfer({
          fromAddress: activeSender,
          toAddress: created.paymentPayload.tronTransfer.to,
          tokenAddress: created.paymentPayload.tronTransfer.tokenAddress,
          amountRaw: created.paymentPayload.tronTransfer.amountRaw,
        });
      }

      signedHintRef.current = txHash;
      setStatusMsg({
        ok: true,
        text: isFa
          ? 'امضای کیف‌پول انجام شد! درگاه به‌صورت خودکار در حال استعلام و تایید تراکنش روی بلاکچین است...'
          : 'Transfer signed! Gateway is automatically verifying your transfer on-chain...',
      });

      const immediate = await platformApi.verifyGatewayOrder(created.order.id, txHash);
      setActiveOrder(immediate.order);
      if (immediate.confirmed) {
        setStatusMsg({
          ok: true,
          text: isFa
            ? 'پرداخت با موفقیت تایید و اشتراک شما فعال شد!'
            : 'Payment verified and subscription activated!',
        });
        await loadStatus();
        await onSubscribed();
      }
    } catch (err) {
      setStatusMsg({ ok: false, text: err instanceof Error ? err.message : 'Payment cancelled or failed' });
    } finally {
      setPaying(false);
    }
  };

  return (
    <div
      dir={isFa ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[120] bg-black/65 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto"
    >
      <div className="tg-card w-full max-w-3xl max-h-[92vh] overflow-y-auto p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--glass-border)]">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/35 grid place-items-center text-amber-500">
              <Crown className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-sm sm:text-base font-black">
                {isFa ? 'اشتراک ربات‌های واقعی و درگاه مستقیم کیف‌پول' : 'Pro Live Bots Subscription & Direct Gateway'}
              </h2>
              <p className="text-[11px] text-dim">
                {isFa
                  ? 'حالت دمو و نمایش موجودی ولت رایگان است • پرداخت مستقیم به کیف‌پول مدیر بدون نیاز به وارد کردن کد هش'
                  : 'Demo & Wallet Balance Viewing are free • Direct wallet-to-wallet checkout with auto verification'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl surface-soft border border-[var(--glass-border)] grid place-items-center text-sub hover:text-main cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!user && (
          <div className="p-3.5 rounded-2xl bg-blue-500/12 border border-blue-500/30 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold">
              {isFa
                ? 'برای خرید اشتراک و اتصال به ربات‌های واقعی، ابتدا وارد حساب خود شوید.'
                : 'Sign in first to link your subscription to your account.'}
            </span>
            <button
              type="button"
              onClick={onOpenAuth}
              className="btn-tg px-4 py-2 rounded-xl text-xs font-black cursor-pointer"
            >
              {isFa ? 'ورود / ثبت‌نام سریع' : 'Sign In / Register'}
            </button>
          </div>
        )}

        {activeSub && (
          <div className="p-3.5 rounded-2xl bg-emerald-500/12 border border-emerald-500/35 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-black text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {isFa ? `اشتراک فعال (${activeSub.planId.toUpperCase()})` : `Active Plan (${activeSub.planId.toUpperCase()})`}
              </span>
            </div>
            <span className="text-[11px] font-bold num text-sub">
              {isFa ? 'اعتبار تا:' : 'Expires:'} {new Date(activeSub.expiresAt).toLocaleDateString()}
            </span>
          </div>
        )}

        {statusMsg && (
          <div
            className={`p-3 rounded-xl text-xs font-bold border ${
              statusMsg.ok
                ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                : 'bg-rose-500/12 border-rose-500/35 text-rose-600 dark:text-rose-300'
            }`}
          >
            {statusMsg.text}
          </div>
        )}

        {/* 4 Plans */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {plans.map((p) => {
            const active = selectedPlanId === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedPlanId(p.id)}
                className={`p-3 rounded-2xl border text-start transition cursor-pointer ${
                  active
                    ? 'bg-blue-500/15 border-blue-500 ring-1 ring-blue-500/30'
                    : 'surface-soft border-[var(--glass-border)] hover:border-[var(--line-strong)]'
                }`}
              >
                <div className="text-xs font-black">{isFa ? p.nameFa : p.nameEn}</div>
                <div className="text-xl font-black num mt-1">${p.priceUsd}</div>
                <div className="text-[10px] text-dim num">{p.durationDays} {isFa ? 'روز' : 'days'}</div>
                {(isFa ? p.badgeFa : p.badgeEn) && (
                  <div className="mt-1.5 text-[9px] font-black text-blue-500 truncate">
                    {isFa ? p.badgeFa : p.badgeEn}
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {/* Promo / Gift Code */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Gift className="w-4 h-4 text-dim absolute top-1/2 -translate-y-1/2 start-3" />
            <input
              type="text"
              value={promoCode}
              onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
              placeholder={isFa ? 'کد تخفیف یا کد هدیه اشتراک...' : 'Promo or gift code...'}
              dir="ltr"
              className="w-full ps-9 pe-3 py-2.5 rounded-xl surface-soft border border-[var(--glass-border)] text-xs uppercase"
            />
          </div>
          <button
            type="button"
            disabled={paying || !promoCode.trim()}
            onClick={handleRedeemPromo}
            className="px-4 py-2.5 rounded-xl surface-soft border border-[var(--glass-border)] hover:border-blue-500 text-xs font-black cursor-pointer"
          >
            {isFa ? 'اعمال کد' : 'Apply'}
          </button>
        </div>

        {/* Direct Wallet-to-Wallet Gateway Box */}
        <div className="surface-soft rounded-2xl p-4 border border-[var(--glass-border)] space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="text-xs font-black flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              <span>{isFa ? 'درگاه مستقیم کیف‌پول به کیف‌پول (تایید خودکار آن‌چین)' : 'Direct Wallet-to-Wallet Gateway (Auto On-Chain Verify)'}</span>
            </div>
            <button
              type="button"
              onClick={handleConnectPayingWallet}
              className="text-[11px] font-black text-blue-500 inline-flex items-center gap-1 hover:underline cursor-pointer"
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>{senderWallet ? `${senderWallet.slice(0, 6)}...${senderWallet.slice(-4)}` : isFa ? 'اتصال کیف‌پول پرداخت' : 'Connect Wallet'}</span>
            </button>
          </div>

          {configuredChains.length === 0 ? (
            <div className="p-3 rounded-xl bg-amber-500/12 border border-amber-500/30 text-xs text-amber-600 dark:text-amber-300 font-bold">
              {isFa
                ? 'مدیر سایت هنوز کیف‌پول مقصد را در پنل مدیریت متصل نکرده است.'
                : 'Site admin has not connected a receiver wallet in Admin Panel yet.'}
            </div>
          ) : (
            <>
              {/* Chain Picker */}
              <div className="flex items-center gap-1.5 flex-wrap">
                {configuredChains.map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setSelectedChain(ch)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-black border cursor-pointer ${
                      selectedChain === ch
                        ? 'bg-blue-500 text-white border-blue-500'
                        : 'surface-soft border-[var(--glass-border)] text-sub'
                    }`}
                  >
                    {isFa ? CHAIN_NAMES[ch].fa : CHAIN_NAMES[ch].en}
                  </button>
                ))}
              </div>

              {/* Token / Stablecoin Picker */}
              <div className="flex items-center gap-1.5 flex-wrap">
                {chainAssets.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => setSelectedAssetId(a.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold border cursor-pointer ${
                      selectedAssetId === a.id
                        ? 'bg-emerald-500/15 border-emerald-500 text-emerald-600 dark:text-emerald-300'
                        : 'surface-soft border-[var(--glass-border)] text-sub'
                    }`}
                  >
                    {a.symbol}
                  </button>
                ))}
              </div>

              {quoteInfo && (
                <div className="p-3 rounded-xl bg-black/5 dark:bg-white/[0.04] flex items-center justify-between text-xs">
                  <span className="text-sub">{isFa ? 'مبلغ قابل پرداخت با تایید کیف‌پول:' : 'Exact Direct Transfer Amount:'}</span>
                  <span className="font-black num text-sm">
                    {quoteInfo.amountDisplay} {quoteInfo.symbol}{' '}
                    <span className="text-[11px] text-dim font-bold">(${quoteInfo.finalUsd})</span>
                  </span>
                </div>
              )}

              <button
                type="button"
                disabled={paying || loading}
                onClick={handleDirectWalletPay}
                className="w-full btn-tg py-3 rounded-xl text-xs font-black flex items-center justify-center gap-2 cursor-pointer"
              >
                {paying ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                <span>
                  {senderWallet
                    ? isFa
                      ? 'پرداخت مستقیم و تایید با کیف‌پول'
                      : 'Sign & Pay Directly with Wallet'
                    : isFa
                      ? 'اتصال کیف‌پول برای پرداخت'
                      : 'Connect Wallet to Pay'}
                </span>
              </button>
            </>
          )}

          {/* Live Bank-Gateway Auto Watcher */}
          {activeOrder && activeOrder.status === 'watching_chain' && (
            <div className="p-3 rounded-xl bg-blue-500/12 border border-blue-500/35 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 font-bold text-blue-600 dark:text-sky-300">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>
                  {isFa
                    ? `در انتظار تشخیص خودکار ${activeOrder.expectedAmountDisplay} ${activeOrder.assetSymbol} روی شبکه ${activeOrder.chain.toUpperCase()}...`
                    : `Auto-detecting ${activeOrder.expectedAmountDisplay} ${activeOrder.assetSymbol} on ${activeOrder.chain.toUpperCase()}...`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void platformApi.verifyGatewayOrder(activeOrder.id, signedHintRef.current).then((r) => setActiveOrder(r.order))}
                className="p-1.5 rounded-lg surface-soft text-blue-500 cursor-pointer"
                title={isFa ? 'استعلام فوری' : 'Check Now'}
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Recent Gateway Orders */}
        {orders.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-black text-dim">{isFa ? 'تاریخچه پرداخت‌های درگاه' : 'Gateway Order History'}</div>
            <div className="space-y-1.5 max-h-36 overflow-y-auto">
              {orders.slice(0, 5).map((o) => (
                <div
                  key={o.id}
                  className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] flex items-center justify-between text-[11px]"
                >
                  <span className="num font-bold">
                    {o.planId.toUpperCase()} • {o.expectedAmountDisplay} {o.assetSymbol} ({o.chain})
                  </span>
                  <span
                    className={`font-black px-2 py-0.5 rounded-full text-[10px] ${
                      o.status === 'confirmed'
                        ? 'bg-emerald-500/15 text-emerald-500'
                        : o.status === 'watching_chain'
                          ? 'bg-blue-500/15 text-blue-500'
                          : 'bg-rose-500/15 text-rose-500'
                    }`}
                  >
                    {o.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
