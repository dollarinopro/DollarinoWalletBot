import { Hono } from 'hono';
import type { Env } from '../env.js';
import {
  ensurePlatformHydrated,
  getActiveSubscriptionForUser,
  getGatewayOrder,
  getPlatformSettings,
  getPromoCode,
  grantUserSubscription,
  listAllSubscriptions,
  listGatewayOrders,
  listSubscriptionPlans,
  saveGatewayOrder,
  upsertPromoCode,
  type GatewayChainId,
  type GatewayPaymentOrder,
  type SubscriptionPlanId,
} from '../db/platform-store.js';
import { randomId } from '../services/crypto-utils.js';
import { requireAuth, resolveSessionUser } from '../services/auth-middleware.js';
import {
  buildWalletPaymentPayload,
  quoteGatewayAmount,
  verifyGatewayOrderOnChain,
} from '../services/gateway-verifier.js';
import {
  isValidEvmAddress,
  isValidSolanaAddress,
  isValidTronAddress,
} from '../services/wallet-auth.js';

function receiverForChain(
  chain: GatewayChainId,
  gw: ReturnType<typeof getPlatformSettings>['gatewaySettings']
): string {
  if (chain === 'solana') return gw.receiverSolana.trim();
  if (chain === 'tron') return gw.receiverTron.trim();
  return gw.receiverEvm.trim();
}

function validateSenderForChain(chain: GatewayChainId, senderWallet: string): boolean {
  if (chain === 'solana') return isValidSolanaAddress(senderWallet);
  if (chain === 'tron') return isValidTronAddress(senderWallet);
  return isValidEvmAddress(senderWallet);
}

export function createSubscriptionRoutes() {
  const app = new Hono<{ Bindings: Env }>();

  app.get('/status', async (c) => {
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const user = await resolveSessionUser(c);
    const settings = getPlatformSettings();
    const plans = listSubscriptionPlans().filter((p) => p.isActive);
    const activeSubscription = user ? getActiveSubscriptionForUser(user.id) : null;
    const history = user ? listAllSubscriptions(user.id).slice(0, 12) : [];
    const orders = user ? listGatewayOrders(user.id).slice(0, 12) : [];

    const gw = settings.gatewaySettings;
    const configuredChains = gw.enabledChains.filter((ch) => Boolean(receiverForChain(ch, gw)));
    const acceptedAssets = gw.acceptedAssets.filter(
      (a) => a.enabled && gw.enabledChains.includes(a.chain) && Boolean(receiverForChain(a.chain, gw))
    );

    return c.json({
      ok: true,
      requireSubscriptionForLiveBots: settings.requireSubscriptionForLiveBots,
      isAdminExempt: user?.role === 'owner' || user?.role === 'admin',
      activeSubscription,
      plans,
      history,
      orders,
      gateway: {
        configured: configuredChains.length > 0,
        configuredChains,
        enabledChains: gw.enabledChains,
        receivers: {
          evmConfigured: Boolean(gw.receiverEvm.trim()),
          solanaConfigured: Boolean(gw.receiverSolana.trim()),
          tronConfigured: Boolean(gw.receiverTron.trim()),
        },
        acceptedAssets,
      },
    });
  });

  // Preview live token price quote for a selected plan + chain + asset
  app.post('/gateway/quote', async (c) => {
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const body = (await c.req.json().catch(() => ({}))) as {
      planId?: SubscriptionPlanId;
      chain?: GatewayChainId;
      assetId?: string;
      assetSymbol?: string;
      assetAddress?: string | null;
      assetDecimals?: number;
      promoCode?: string;
    };
    const plans = listSubscriptionPlans();
    const plan = plans.find((p) => p.id === body.planId && p.isActive);
    if (!plan) return c.json({ ok: false, error: 'پلن انتخاب‌شده یافت نشد.' }, 400);

    const settings = getPlatformSettings();
    const gw = settings.gatewaySettings;
    const chain = body.chain || 'bsc';
    const asset =
      gw.acceptedAssets.find((a) => a.id === body.assetId) ||
      gw.acceptedAssets.find((a) => a.chain === chain && a.symbol.toUpperCase() === (body.assetSymbol || 'USDT').toUpperCase()) ||
      (body.assetSymbol
        ? {
            id: `custom-${chain}-${body.assetSymbol}`,
            chain,
            symbol: body.assetSymbol.toUpperCase(),
            name: body.assetSymbol.toUpperCase(),
            address: body.assetAddress ?? null,
            decimals: Number(body.assetDecimals ?? (chain === 'solana' ? 6 : 18)),
            enabled: true,
            isStablecoin: ['USDT', 'USDC', 'DAI', 'USDD'].includes(body.assetSymbol.toUpperCase()),
          }
        : undefined);

    if (!asset) return c.json({ ok: false, error: 'توکن پرداختی معتبر نیست.' }, 400);

    let discountUsd = 0;
    let appliedPromo: string | null = null;
    if (body.promoCode?.trim()) {
      const promo = getPromoCode(body.promoCode);
      if (
        promo &&
        promo.isActive &&
        promo.usedCount < promo.maxUses &&
        (!promo.expiresAt || Date.parse(promo.expiresAt) > Date.now())
      ) {
        appliedPromo = promo.code;
        discountUsd = Math.round(((plan.priceUsd * promo.discountPct) / 100) * 100) / 100;
      }
    }

    const finalUsd = Math.max(0.5, Math.round((plan.priceUsd - discountUsd) * 100) / 100);
    const quote = await quoteGatewayAmount({
      usdTotal: finalUsd,
      chain: asset.chain,
      symbol: asset.symbol,
      address: asset.address,
      decimals: asset.decimals,
      isStablecoin: asset.isStablecoin,
    });

    return c.json({
      ok: true,
      plan,
      appliedPromo,
      discountUsd,
      finalUsd,
      asset,
      quote,
      receiverConfigured: Boolean(receiverForChain(asset.chain, gw)),
    });
  });

  // Redeem 100% Gift Plan Promo Code
  app.post('/promo/redeem', requireAuth, async (c) => {
    const env = c.env ?? {};
    const user = await resolveSessionUser(c);
    if (!user) return c.json({ ok: false }, 401);
    const body = (await c.req.json().catch(() => ({}))) as { code?: string };
    const promo = body.code ? getPromoCode(body.code) : null;
    if (!promo || !promo.isActive || promo.usedCount >= promo.maxUses) {
      return c.json({ ok: false, error: 'کد هدیه نامعتبر یا منقضی شده است.' }, 400);
    }
    if (promo.expiresAt && Date.parse(promo.expiresAt) < Date.now()) {
      return c.json({ ok: false, error: 'کد هدیه منقضی شده است.' }, 400);
    }
    if (!promo.grantPlanId && promo.discountPct < 100) {
      return c.json({
        ok: true,
        isDiscountOnly: true,
        discountPct: promo.discountPct,
        code: promo.code,
      });
    }
    promo.usedCount += 1;
    await upsertPromoCode(env, promo);
    const sub = await grantUserSubscription(env, {
      userId: user.id,
      planId: promo.grantPlanId || '1m',
      source: 'promo',
      note: `Promo code: ${promo.code}`,
    });
    return c.json({ ok: true, isDiscountOnly: false, subscription: sub });
  });

  // Create Direct Wallet-to-Wallet Gateway Order (returns ready-to-sign tx payload)
  app.post('/gateway/orders', requireAuth, async (c) => {
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const user = await resolveSessionUser(c);
    if (!user) return c.json({ ok: false }, 401);

    const body = (await c.req.json().catch(() => ({}))) as {
      planId?: SubscriptionPlanId;
      chain?: GatewayChainId;
      assetId?: string;
      assetSymbol?: string;
      assetAddress?: string | null;
      assetDecimals?: number;
      senderWallet?: string;
      promoCode?: string;
    };

    const plans = listSubscriptionPlans();
    const plan = plans.find((p) => p.id === body.planId && p.isActive);
    if (!plan) return c.json({ ok: false, error: 'پلن اشتراک انتخاب‌شده یافت نشد.' }, 400);

    const chain = body.chain || 'bsc';
    const settings = getPlatformSettings();
    const gw = settings.gatewaySettings;
    if (!gw.enabledChains.includes(chain)) {
      return c.json({ ok: false, error: 'این شبکه در درگاه پرداخت غیرفعال است.' }, 400);
    }

    const receiverWallet = receiverForChain(chain, gw);
    if (!receiverWallet) {
      return c.json(
        {
          ok: false,
          error: 'کیف‌پول دریافت‌کننده مدیر برای این شبکه هنوز در پنل مدیریت متصل نشده است.',
        },
        400
      );
    }

    const senderWallet = (body.senderWallet || '').trim();
    if (!validateSenderForChain(chain, senderWallet)) {
      return c.json(
        {
          ok: false,
          error: `آدرس کیف‌پول مبدا برای شبکه ${chain.toUpperCase()} معتبر نیست. لطفاً ابتدا کیف‌پول خود را متصل کنید.`,
        },
        400
      );
    }

    const asset =
      gw.acceptedAssets.find((a) => a.id === body.assetId && a.enabled) ||
      gw.acceptedAssets.find(
        (a) => a.chain === chain && a.enabled && a.symbol.toUpperCase() === (body.assetSymbol || 'USDT').toUpperCase()
      ) ||
      (body.assetSymbol && body.assetAddress
        ? {
            id: `custom-${chain}-${body.assetSymbol}`,
            chain,
            symbol: body.assetSymbol.toUpperCase(),
            name: body.assetSymbol.toUpperCase(),
            address: body.assetAddress,
            decimals: Number(body.assetDecimals ?? (chain === 'solana' ? 6 : 18)),
            enabled: true,
            isStablecoin: false,
          }
        : undefined);

    if (!asset) {
      return c.json({ ok: false, error: 'توکن یا استیبل‌کوین انتخاب‌شده در لیست مجاز درگاه نیست.' }, 400);
    }

    let discountUsd = 0;
    let appliedPromo: string | null = null;
    if (body.promoCode?.trim()) {
      const promo = getPromoCode(body.promoCode);
      if (promo && promo.isActive && promo.usedCount < promo.maxUses) {
        appliedPromo = promo.code;
        discountUsd = Math.round(((plan.priceUsd * promo.discountPct) / 100) * 100) / 100;
      }
    }

    const finalUsd = Math.max(0.5, Math.round((plan.priceUsd - discountUsd) * 100) / 100);
    const quote = await quoteGatewayAmount({
      usdTotal: finalUsd,
      chain: asset.chain,
      symbol: asset.symbol,
      address: asset.address,
      decimals: asset.decimals,
      isStablecoin: asset.isStablecoin,
    });

    const nowMs = Date.now();
    const order: GatewayPaymentOrder = {
      id: randomId('gw_'),
      userId: user.id,
      planId: plan.id,
      promoCode: appliedPromo,
      expectedUsd: plan.priceUsd,
      discountUsd,
      finalUsd,
      chain: asset.chain,
      assetSymbol: asset.symbol,
      assetAddress: asset.address,
      assetDecimals: asset.decimals,
      expectedAmountRaw: quote.amountRaw,
      expectedAmountDisplay: quote.amountDisplay,
      senderWallet,
      receiverWallet,
      minBlockTimeMs: nowMs - 15_000,
      status: 'watching_chain',
      detectedTxHash: null,
      detectedAmountRaw: null,
      detectedAt: null,
      confirmedAt: null,
      expiresAt: new Date(nowMs + 25 * 60_000).toISOString(),
      createdAt: new Date(nowMs).toISOString(),
    };

    await saveGatewayOrder(env, order);
    const paymentPayload = buildWalletPaymentPayload(order);

    return c.json({
      ok: true,
      order,
      quote,
      paymentPayload,
    });
  });

  app.get('/gateway/orders', requireAuth, async (c) => {
    const user = await resolveSessionUser(c);
    if (!user) return c.json({ ok: false }, 401);
    return c.json({ ok: true, orders: listGatewayOrders(user.id) });
  });

  // Automatic Bank-Gateway On-Chain Verification (NO tx hash prompt needed for user!)
  app.post('/gateway/orders/:id/verify', requireAuth, async (c) => {
    const env = c.env ?? {};
    await ensurePlatformHydrated(env);
    const user = await resolveSessionUser(c);
    if (!user) return c.json({ ok: false }, 401);

    const order = getGatewayOrder(c.req.param('id') || '');
    if (!order || (order.userId !== user.id && user.role !== 'admin' && user.role !== 'owner')) {
      return c.json({ ok: false, error: 'سفارش پرداخت یافت نشد.' }, 404);
    }
    if (order.status === 'confirmed') {
      return c.json({
        ok: true,
        confirmed: true,
        order,
        subscription: getActiveSubscriptionForUser(order.userId),
      });
    }
    if (Date.parse(order.expiresAt) < Date.now() && order.status === 'watching_chain') {
      order.status = 'expired';
      await saveGatewayOrder(env, order);
      return c.json({ ok: false, confirmed: false, order, error: 'مهلت زمانی این سفارش به پایان رسیده است.' }, 410);
    }

    const body = (await c.req.json().catch(() => ({}))) as { walletSignedTxHash?: string };
    const settings = getPlatformSettings();
    const check = await verifyGatewayOrderOnChain(
      order,
      settings.gatewaySettings.tolerancePct,
      body.walletSignedTxHash
    );

    if (!check.confirmed) {
      return c.json({
        ok: true,
        confirmed: false,
        order,
        reason: check.reason || 'در انتظار تایید تراکنش روی شبکه بلاکچین...',
      });
    }

    const nowIso = new Date().toISOString();
    order.status = 'confirmed';
    order.detectedTxHash = check.txHash || null;
    order.detectedAmountRaw = check.amountRaw || order.expectedAmountRaw;
    order.detectedAt = nowIso;
    order.confirmedAt = nowIso;
    await saveGatewayOrder(env, order);

    if (order.promoCode) {
      const promo = getPromoCode(order.promoCode);
      if (promo) {
        promo.usedCount += 1;
        await upsertPromoCode(env, promo);
      }
    }

    const subscription = await grantUserSubscription(env, {
      userId: order.userId,
      planId: order.planId,
      source: 'gateway',
      paymentIntentId: order.id,
      note: `Auto-verified ${order.expectedAmountDisplay} ${order.assetSymbol} on ${order.chain}`,
    });

    return c.json({
      ok: true,
      confirmed: true,
      order,
      subscription,
    });
  });

  app.post('/gateway/orders/:id/cancel', requireAuth, async (c) => {
    const env = c.env ?? {};
    const user = await resolveSessionUser(c);
    if (!user) return c.json({ ok: false }, 401);
    const order = getGatewayOrder(c.req.param('id') || '');
    if (!order || order.userId !== user.id) return c.json({ ok: false }, 404);
    if (order.status === 'watching_chain') {
      order.status = 'cancelled';
      await saveGatewayOrder(env, order);
    }
    return c.json({ ok: true, order });
  });

  return app;
}
