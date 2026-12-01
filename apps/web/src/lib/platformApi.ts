import { ApiError, getAuthToken, setAuthToken } from './api';

export type UserRole = 'user' | 'admin' | 'owner';
export type SubscriptionPlanId = '1m' | '3m' | '6m' | '1y';
export type GatewayChainId = 'ethereum' | 'bsc' | 'base' | 'arbitrum' | 'solana' | 'tron';

export interface ActiveSubscriptionInfo {
  id: string;
  userId: string;
  planId: SubscriptionPlanId;
  status: 'active' | 'expired' | 'revoked';
  source: 'gateway' | 'admin_grant' | 'promo';
  startedAt: string;
  expiresAt: string;
  note?: string | null;
}

export interface AuthUserProfile {
  id: string;
  email: string | null;
  username: string | null;
  displayName: string;
  bio?: string | null;
  role: UserRole;
  isBlocked: boolean;
  authProvider: string;
  emailVerified: boolean;
  telegramId: string | null;
  telegramUsername: string | null;
  telegramPhotoUrl: string | null;
  primaryWallet: string | null;
  linkedEvmWallet: string | null;
  linkedSolanaWallet: string | null;
  linkedTronWallet: string | null;
  totpEnabled: boolean;
  hasPassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  activeSubscription: ActiveSubscriptionInfo | null;
}

export interface TelegramProfilePrefs {
  referralCode: string;
  referralCount: number;
  referralLink: string | null;
  dmTradeAlerts: boolean;
  uiMode: 'simple' | 'pro';
  botUsername: string | null;
  ownerSecretMatched: boolean;
}

export interface AuthProvidersPayload {
  needsOwnerBootstrap: boolean;
  siteLockEnabled: boolean;
  maintenanceMessageFa: string;
  maintenanceMessageEn: string;
  requireSubscriptionForLiveBots: boolean;
  providers: {
    telegramEnabled: boolean;
    telegramConfigured: boolean;
    botUsername: string;
    googleEnabled: boolean;
    googleConfigured: boolean;
    googleClientId: string | null;
    emailOtpEnabled: boolean;
    emailProvider: string;
    walletAuthEnabled: boolean;
    passwordEnabled: boolean;
    publicSignupEnabled: boolean;
  };
}

export interface SubscriptionPlanItem {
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

export interface AcceptedGatewayAsset {
  id: string;
  chain: GatewayChainId;
  symbol: string;
  name: string;
  address: string | null;
  decimals: number;
  enabled: boolean;
  isStablecoin: boolean;
}

export interface GatewayPaymentOrder {
  id: string;
  userId: string;
  userLabel?: string;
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
  status: 'watching_chain' | 'confirmed' | 'expired' | 'cancelled';
  detectedTxHash: string | null;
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

async function pFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  const tok = getAuthToken();
  if (tok && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${tok}`);
  }
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(path, { ...init, headers, credentials: 'include' });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; code?: string } & T;
  if (!res.ok || json.ok === false) {
    throw new ApiError(json.error || `Request failed (${res.status})`, res.status, json.code);
  }
  return json;
}

export const platformApi = {
  // Public Docs & Landing
  getPublicFeatures() {
    return pFetch<{
      version: string;
      siteLockEnabled: boolean;
      maintenanceMessageFa: string;
      maintenanceMessageEn: string;
      requireSubscriptionForLiveBots: boolean;
      docs: FeatureDocItem[];
      plans: SubscriptionPlanItem[];
    }>('/api/docs/features');
  },

  // Auth
  getProviders() {
    return pFetch<AuthProvidersPayload>('/api/auth/providers');
  },

  async bootstrapOwner(body: { email?: string; username: string; password: string; displayName?: string }) {
    const res = await pFetch<{ token: string; user: AuthUserProfile }>('/api/auth/bootstrap-owner', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    if (res.token) setAuthToken(res.token);
    return res;
  },

  async getMe(): Promise<{ authenticated: boolean; user: AuthUserProfile | null }> {
    const headers = new Headers();
    const tok = getAuthToken();
    if (tok) headers.set('Authorization', `Bearer ${tok}`);
    const res = await fetch('/api/auth/me', { headers, credentials: 'include' });
    const json = (await res.json().catch(() => ({ authenticated: false, user: null }))) as {
      authenticated: boolean;
      user: AuthUserProfile | null;
    };
    return json;
  },

  async logout() {
    await pFetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    setAuthToken(null);
  },

  async logoutAll() {
    await pFetch('/api/auth/logout-all', { method: 'POST' });
    setAuthToken(null);
  },

  async registerPassword(body: { email: string; username?: string; password: string; displayName?: string }) {
    const res = await pFetch<{ requires2fa?: boolean; token?: string; user?: AuthUserProfile }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    if (res.token) setAuthToken(res.token);
    return res;
  },

  async loginPassword(body: { identifier: string; password: string }) {
    const res = await pFetch<{
      requires2fa: boolean;
      challengeToken?: string;
      token?: string;
      user?: AuthUserProfile;
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    if (res.token) setAuthToken(res.token);
    return res;
  },

  sendEmailOtp(email: string) {
    return pFetch<{ mode: 'resend' | 'webhook' | 'demo_preview'; previewCode?: string; detail?: string }>(
      '/api/auth/email-otp/send',
      { method: 'POST', body: JSON.stringify({ email }) }
    );
  },

  async verifyEmailOtp(email: string, code: string, displayName?: string) {
    const res = await pFetch<{
      requires2fa: boolean;
      challengeToken?: string;
      token?: string;
      user?: AuthUserProfile;
    }>('/api/auth/email-otp/verify', {
      method: 'POST',
      body: JSON.stringify({ email, code, displayName }),
    });
    if (res.token) setAuthToken(res.token);
    return res;
  },

  async googleSignIn(credential: string) {
    const res = await pFetch<{
      requires2fa: boolean;
      challengeToken?: string;
      token?: string;
      user?: AuthUserProfile;
    }>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ credential }),
    });
    if (res.token) setAuthToken(res.token);
    return res;
  },

  async telegramWebAppAuth(initData: string) {
    const res = await pFetch<{
      requires2fa: boolean;
      challengeToken?: string;
      token?: string;
      user?: AuthUserProfile;
    }>('/api/auth/telegram-webapp', {
      method: 'POST',
      body: JSON.stringify({ initData }),
    });
    if (res.token) setAuthToken(res.token);
    return res;
  },

  getProfile() {
    return pFetch<{ user: AuthUserProfile; profilePrefs: TelegramProfilePrefs }>('/api/auth/profile');
  },

  updateProfile(body: {
    displayName?: string;
    username?: string;
    bio?: string;
    dmTradeAlerts?: boolean;
    uiMode?: 'simple' | 'pro';
  }) {
    return pFetch<{ user: AuthUserProfile; profilePrefs: TelegramProfilePrefs }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  startTelegramBotLink() {
    return pFetch<{ code: string; deepLink: string; botUsername: string }>('/api/auth/telegram-bot-link', {
      method: 'POST',
    });
  },

  async pollTelegramBotLink(code: string) {
    const res = await pFetch<{
      status?: 'pending' | 'expired';
      requires2fa?: boolean;
      challengeToken?: string;
      token?: string;
      user?: AuthUserProfile;
    }>(`/api/auth/telegram-bot-link/${encodeURIComponent(code)}`);
    if (res.token) setAuthToken(res.token);
    return res;
  },

  requestWalletAuthNonce(walletAddress: string) {
    return pFetch<{ challenge: { nonce: string; message: string; walletKind: string } }>('/api/auth/wallet/nonce', {
      method: 'POST',
      body: JSON.stringify({ walletAddress }),
    });
  },

  async verifyWalletSignIn(body: { walletAddress: string; signature: string; nonce: string; provider?: string }) {
    const res = await pFetch<{
      requires2fa: boolean;
      challengeToken?: string;
      token?: string;
      user?: AuthUserProfile;
    }>('/api/auth/wallet/verify', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    if (res.token) setAuthToken(res.token);
    return res;
  },

  async verify2faLogin(challengeToken: string, code: string) {
    const res = await pFetch<{ token: string; user: AuthUserProfile }>('/api/auth/2fa/verify-login', {
      method: 'POST',
      body: JSON.stringify({ challengeToken, code }),
    });
    if (res.token) setAuthToken(res.token);
    return res;
  },

  setup2fa() {
    return pFetch<{ secret: string; otpauthUri: string }>('/api/auth/2fa/setup', { method: 'POST' });
  },

  enable2fa(code: string) {
    return pFetch<{ enabled: boolean; user: AuthUserProfile }>('/api/auth/2fa/enable', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
  },

  disable2fa(code: string) {
    return pFetch<{ enabled: boolean; user: AuthUserProfile }>('/api/auth/2fa/disable', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
  },

  sendProfileEmailOtp(email: string) {
    return pFetch<{ mode: 'resend' | 'webhook' | 'demo_preview'; previewCode?: string; detail?: string }>(
      '/api/auth/profile/email-otp/send',
      { method: 'POST', body: JSON.stringify({ email }) }
    );
  },

  verifyProfileEmailOtp(email: string, code: string) {
    return pFetch<{ user: AuthUserProfile }>('/api/auth/profile/email-otp/verify', {
      method: 'POST',
      body: JSON.stringify({ email, code }),
    });
  },

  setProfilePassword(body: { currentPassword?: string; newPassword: string; username?: string }) {
    return pFetch<{ user: AuthUserProfile }>('/api/auth/profile/set-password', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  startProfileTelegramLink() {
    return pFetch<{ code: string; deepLink: string; botUsername: string }>('/api/auth/profile/telegram-link/start', {
      method: 'POST',
    });
  },

  pollProfileTelegramLink(code: string) {
    return pFetch<{ status: 'pending' | 'linked' | 'expired'; user?: AuthUserProfile }>(
      `/api/auth/profile/telegram-link/poll/${encodeURIComponent(code)}`
    );
  },

  linkWallet(
    walletOrPayload:
      | string
      | { walletAddress: string; signature?: string; nonce?: string; provider?: string; setAsPrimary?: boolean }
  ) {
    const body =
      typeof walletOrPayload === 'string' ? { walletAddress: walletOrPayload } : walletOrPayload;
    return pFetch<{ user: AuthUserProfile }>('/api/auth/link-wallet', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  async deleteAccount(confirmText: string) {
    const res = await pFetch<{ deleted: boolean }>('/api/auth/account', {
      method: 'DELETE',
      body: JSON.stringify({ confirmText }),
    });
    setAuthToken(null);
    return res;
  },

  // Subscriptions & Direct Wallet Gateway
  getSubscriptionStatus() {
    return pFetch<{
      requireSubscriptionForLiveBots: boolean;
      isAdminExempt: boolean;
      activeSubscription: ActiveSubscriptionInfo | null;
      plans: SubscriptionPlanItem[];
      history: ActiveSubscriptionInfo[];
      orders: GatewayPaymentOrder[];
      gateway: {
        configured: boolean;
        configuredChains: GatewayChainId[];
        enabledChains: GatewayChainId[];
        receivers: { evmConfigured: boolean; solanaConfigured: boolean; tronConfigured: boolean };
        acceptedAssets: AcceptedGatewayAsset[];
      };
    }>('/api/subscriptions/status');
  },

  quoteGateway(body: {
    planId: SubscriptionPlanId;
    chain: GatewayChainId;
    assetId?: string;
    assetSymbol?: string;
    assetAddress?: string | null;
    assetDecimals?: number;
    promoCode?: string;
  }) {
    return pFetch<{
      plan: SubscriptionPlanItem;
      appliedPromo: string | null;
      discountUsd: number;
      finalUsd: number;
      asset: AcceptedGatewayAsset;
      quote: { usdPrice: number; amountDecimal: number; amountDisplay: string; amountRaw: string; priceSource: string };
      receiverConfigured: boolean;
    }>('/api/subscriptions/gateway/quote', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  redeemPromo(code: string) {
    return pFetch<{ isDiscountOnly: boolean; discountPct?: number; code?: string; subscription?: ActiveSubscriptionInfo }>(
      '/api/subscriptions/promo/redeem',
      { method: 'POST', body: JSON.stringify({ code }) }
    );
  },

  createGatewayOrder(body: {
    planId: SubscriptionPlanId;
    chain: GatewayChainId;
    assetId?: string;
    assetSymbol?: string;
    assetAddress?: string | null;
    assetDecimals?: number;
    senderWallet: string;
    promoCode?: string;
  }) {
    return pFetch<{
      order: GatewayPaymentOrder;
      paymentPayload: {
        kind: 'evm' | 'solana' | 'tron';
        chain: GatewayChainId;
        evmTx?: { to: string; data: string; value: string };
        solanaTransfer?: { to: string; mint: string | null; amountRaw: string; decimals: number; amountDisplay: string };
        tronTransfer?: { to: string; tokenAddress: string | null; amountRaw: string; decimals: number };
      };
    }>('/api/subscriptions/gateway/orders', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  verifyGatewayOrder(orderId: string, walletSignedTxHash?: string) {
    return pFetch<{
      confirmed: boolean;
      order: GatewayPaymentOrder;
      subscription?: ActiveSubscriptionInfo | null;
      reason?: string;
    }>(`/api/subscriptions/gateway/orders/${encodeURIComponent(orderId)}/verify`, {
      method: 'POST',
      body: JSON.stringify({ walletSignedTxHash }),
    });
  },

  // Admin Panel APIs
  admin: {
    getOverview() {
      return pFetch<{
        metrics: Record<string, number>;
        readiness: Record<string, boolean>;
        recentAuditLogs: Array<{ id: string; actorLabel: string; action: string; targetId: string | null; detailJson: string | null; createdAt: string }>;
      }>('/api/admin/overview');
    },
    getUsers() {
      return pFetch<{ users: AuthUserProfile[] }>('/api/admin/users');
    },
    updateUser(id: string, body: { isBlocked?: boolean; role?: UserRole }) {
      return pFetch<{ user: AuthUserProfile }>(`/api/admin/users/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
    },
    grantUserSub(id: string, planId: SubscriptionPlanId, customDays?: number) {
      return pFetch<{ user: AuthUserProfile }>(`/api/admin/users/${encodeURIComponent(id)}/grant-subscription`, {
        method: 'POST',
        body: JSON.stringify({ planId, customDays }),
      });
    },
    revokeUserSub(id: string) {
      return pFetch<{ user: AuthUserProfile }>(`/api/admin/users/${encodeURIComponent(id)}/revoke-subscription`, {
        method: 'POST',
      });
    },
    pauseUserBots(id: string) {
      return pFetch<{ paused: number }>(`/api/admin/users/${encodeURIComponent(id)}/pause-bots`, { method: 'POST' });
    },
    deleteUser(id: string) {
      return pFetch<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },
    getSettings() {
      return pFetch<{ settings: any; plans: SubscriptionPlanItem[] }>('/api/admin/settings');
    },
    updateSettings(patch: Record<string, unknown>) {
      return pFetch<{ settings: any }>('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
    },
    updatePlan(id: SubscriptionPlanId, patch: Partial<SubscriptionPlanItem>) {
      return pFetch<{ plan: SubscriptionPlanItem }>(`/api/admin/plans/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
    },
    getPromos() {
      return pFetch<{ promos: Array<{ code: string; discountPct: number; grantPlanId: SubscriptionPlanId | null; maxUses: number; usedCount: number; isActive: boolean }> }>('/api/admin/promos');
    },
    savePromo(body: { code: string; discountPct: number; grantPlanId?: SubscriptionPlanId | null; maxUses?: number }) {
      return pFetch('/api/admin/promos', { method: 'POST', body: JSON.stringify(body) });
    },
    deletePromo(code: string) {
      return pFetch(`/api/admin/promos/${encodeURIComponent(code)}`, { method: 'DELETE' });
    },
    getGatewayOrders() {
      return pFetch<{ orders: GatewayPaymentOrder[] }>('/api/admin/gateway/orders');
    },
    recheckGatewayOrder(id: string) {
      return pFetch<{ confirmed: boolean; order: GatewayPaymentOrder; reason?: string }>(
        `/api/admin/gateway/orders/${encodeURIComponent(id)}/recheck`,
        { method: 'POST' }
      );
    },
    confirmGatewayOrder(id: string) {
      return pFetch<{ order: GatewayPaymentOrder }>(`/api/admin/gateway/orders/${encodeURIComponent(id)}/confirm`, {
        method: 'POST',
      });
    },
    testTelegramBot(botToken?: string, webAppUrl?: string) {
      return pFetch<{ bot: { username?: string; first_name?: string; id?: number }; savedToken?: boolean }>('/api/admin/telegram/test', {
        method: 'POST',
        body: JSON.stringify({ botToken, webAppUrl }),
      });
    },
    setTelegramWebhook(webhookUrl?: string, botToken?: string, webAppUrl?: string) {
      return pFetch<{ webhookUrl: string; description?: string }>('/api/admin/telegram/set-webhook', {
        method: 'POST',
        body: JSON.stringify({ webhookUrl, botToken, webAppUrl }),
      });
    },
    deleteTelegramWebhook() {
      return pFetch<{ pollingEnabled: boolean }>('/api/admin/telegram/delete-webhook', {
        method: 'POST',
      });
    },
    testTelegramResultCard(payload?: { tokenSymbol?: string; chain?: string; roiPct?: number }) {
      return pFetch<{ sentChannel: boolean; sentDmCount: number; error?: string }>('/api/admin/telegram/test-result', {
        method: 'POST',
        body: JSON.stringify(payload || {}),
      });
    },
    triggerTelegram24hDigest() {
      return pFetch<{ sent: boolean; totalTrades: number; netRoiPct: number; error?: string }>('/api/admin/telegram/digest-24h', {
        method: 'POST',
      });
    },
    publishTelegramNews(payload: {
      category: 'release' | 'bugfix' | 'feature' | 'guide';
      version?: string;
      title: string;
      summary: string;
      bullets?: string[];
      linkUrl?: string;
    }) {
      return pFetch<{ sent: boolean; messageId?: number; error?: string }>('/api/admin/telegram/publish-news', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    broadcastTelegram(message: string) {
      return pFetch<{ sent: number; failed: number; totalTargets: number }>('/api/admin/telegram/broadcast', {
        method: 'POST',
        body: JSON.stringify({ message }),
      });
    },
    sendUserTelegramDm(userId: string, message: string) {
      return pFetch<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(userId)}/telegram-dm`, {
        method: 'POST',
        body: JSON.stringify({ message }),
      });
    },
    getDocs() {
      return pFetch<{ docs: FeatureDocItem[] }>('/api/admin/docs');
    },
    saveDoc(doc: Partial<FeatureDocItem>) {
      return pFetch<{ doc: FeatureDocItem }>('/api/admin/docs', {
        method: 'POST',
        body: JSON.stringify(doc),
      });
    },
    deleteDoc(id: string) {
      return pFetch(`/api/admin/docs/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },
    exportBackup() {
      return pFetch<{ exportedAt: string; platformState: unknown }>('/api/admin/backup');
    },
    restoreBackup(platformState: unknown) {
      return pFetch('/api/admin/restore', {
        method: 'POST',
        body: JSON.stringify({ platformState }),
      });
    },
    pruneAuditLogs() {
      return pFetch<{ removed: number }>('/api/admin/audit/prune', { method: 'POST' });
    },
    syncTelegramMenu() {
      return pFetch<{ ok: boolean; synced?: boolean }>('/api/admin/telegram/sync-menu', { method: 'POST' });
    },
    getUserDetails(userId: string) {
      return pFetch<{
        user: AuthUserProfile;
        primaryWallet: string;
        wallets: Array<{
          walletAddress: string;
          executionMode: string;
          killSwitchEngaged: boolean;
          mainWalletBalanceUsd: number;
          copyVaultBalanceUsd: number;
          radarVaultBalanceUsd: number;
          activeRulesCount: number;
          totalRulesCount: number;
          openPositionsCount: number;
          closedPositionsCount: number;
          unrealizedPnlUsd: number;
        }>;
        aiMemory: {
          userMemory: {
            interactionCount: number;
            factsFa: string[];
            factsEn: string[];
            preferredChains: string[];
            observedMistakesFa: string[];
          };
          global: any;
        };
      }>(`/api/admin/users/${encodeURIComponent(userId)}/details`);
    },
    adjustUserDemoBalance(
      userId: string,
      body: {
        walletAddress?: string;
        mainWalletBalanceUsd?: number;
        copyVaultBalanceUsd?: number;
        radarVaultBalanceUsd?: number;
      }
    ) {
      return pFetch<{ walletAddress: string; session: any }>(
        `/api/admin/users/${encodeURIComponent(userId)}/demo-balance`,
        { method: 'POST', body: JSON.stringify(body) }
      );
    },
    clearUserAiMemory(userId: string) {
      return pFetch<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(userId)}/clear-ai-memory`, {
        method: 'POST',
      });
    },
    getMonitor() {
      return pFetch<{
        walletsScanned: number;
        activeRules: Array<{
          id: string;
          walletAddress: string;
          traderName: string;
          chain: string;
          mode: string;
          allocatedBudgetUsd: number;
          status: string;
        }>;
        openPositions: Array<{
          id: string;
          walletAddress: string;
          tokenSymbol: string;
          tokenName: string;
          chain: string;
          mode: string;
          source: string;
          traderName: string;
          initialAmountUsd: number;
          entryPriceUsd: number;
          currentPriceUsd: number;
          unrealizedPnlUsd: number;
          unrealizedPnlPct: number;
          openedAt: string;
        }>;
        aiGlobal: {
          iqScore: number;
          intelligenceScore: number;
          evolutionCycles: number;
          totalActiveBotHours: number;
          totalMarketScans: number;
          totalTradesLearned: number;
          globalWinRatePct: number;
          tokensTracked: number;
          chainCalibration: Record<
            string,
            {
              trades: number;
              wins: number;
              avgRoiPct: number;
              recommendedMinLiquidityUsd?: number;
              recommendedSlPct?: number;
              recommendedTp1Pct?: number;
            }
          >;
          recentLessons: Array<{ id: string; category: string; chain?: string; lessonFa: string; lessonEn: string; impactWeight: number; timestamp: string }>;
        };
      }>('/api/admin/monitor');
    },
    forceClosePosition(walletAddress: string, positionId: string) {
      return pFetch<{ position: any }>(
        `/api/admin/monitor/positions/${encodeURIComponent(walletAddress)}/${encodeURIComponent(positionId)}/close`,
        { method: 'POST' }
      );
    },
    globalKillSwitch() {
      return pFetch<{ walletsCount: number; pausedRules: number }>('/api/admin/monitor/global-kill-switch', {
        method: 'POST',
      });
    },
    getAiModels() {
      return pFetch<{ agents: any[]; rolePresets: any[]; providers: any[] }>('/api/admin/ai/models');
    },
    saveAiModel(body: Record<string, any>) {
      return pFetch<{ agent: any; agents: any[] }>('/api/admin/ai/models', {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
    patchAiModel(id: string, body: Record<string, any>) {
      return pFetch<{ agent: any; agents: any[] }>(`/api/admin/ai/models/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
    },
    deleteAiModel(id: string) {
      return pFetch<{ ok: boolean; agents: any[] }>(`/api/admin/ai/models/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
    },
    securityScan(chain: string, tokenAddress: string) {
      return pFetch<{ report: any }>('/api/admin/security/scan', {
        method: 'POST',
        body: JSON.stringify({ chain, tokenAddress }),
      });
    },
    getGlobalShield() {
      return pFetch<{
        totalScans: number;
        totalBlocked: number;
        globalMinSafetyFloor: number;
        globalBlacklist: Array<{
          chain: string;
          tokenAddress: string;
          tokenSymbol: string;
          reason: string;
          addedBy: string;
          addedAt: string;
        }>;
        recentBlockedEvents: Array<{
          id: string;
          walletAddress: string;
          chain: string;
          tokenAddress: string;
          tokenSymbol: string;
          source: string;
          safetyScore: number;
          reasons: string[];
          blockedAt: string;
        }>;
      }>('/api/admin/security/shield');
    },
    addGlobalBlacklist(body: { chain: string; tokenAddress: string; tokenSymbol?: string; reason?: string }) {
      return pFetch('/api/admin/security/blacklist', {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
    removeGlobalBlacklist(chain: string, tokenAddress: string) {
      return pFetch(`/api/admin/security/blacklist/${encodeURIComponent(chain)}/${encodeURIComponent(tokenAddress)}`, {
        method: 'DELETE',
      });
    },
    setGlobalShieldFloor(minSafetyScore: number) {
      return pFetch('/api/admin/security/floor', {
        method: 'PATCH',
        body: JSON.stringify({ minSafetyScore }),
      });
    },
  },
};
