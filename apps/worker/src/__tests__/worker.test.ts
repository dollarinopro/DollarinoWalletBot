import { describe, expect, it } from 'vitest';
import { english, generateMnemonic, mnemonicToAccount } from 'viem/accounts';
import { upsertUser } from '../db/platform-store.js';
import { createApp } from '../index.js';
import { getAuthSecret } from '../services/auth-middleware.js';
import { signJwt } from '../services/crypto-utils.js';
import { encodeBase58, isDemoSandboxWalletAddress, isRealOnChainWalletAddress } from '../services/wallet-auth.js';

async function makeAdminHeaders(walletAddress: string) {
  const nowIso = new Date().toISOString();
  const adminUser = await upsertUser({} as never, {
    id: 'usr_test_admin',
    email: 'admin-test@dollarino.local',
    username: 'test_admin',
    displayName: 'Test Admin',
    passwordHash: null,
    role: 'admin',
    isBlocked: false,
    authProvider: 'password',
    emailVerified: true,
    telegramId: null,
    telegramUsername: null,
    telegramPhotoUrl: null,
    primaryWallet: walletAddress,
    linkedEvmWallet: null,
    linkedSolanaWallet: null,
    linkedTronWallet: null,
    totpEnabled: false,
    totpSecret: null,
    tokenVersion: 1,
    lastLoginAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  const token = await signJwt(
    { sub: adminUser.id, role: adminUser.role, tv: adminUser.tokenVersion, purpose: 'session' },
    getAuthSecret({}),
    3600
  );
  return {
    'Content-Type': 'application/json',
    'X-Wallet-Address': walletAddress,
    Authorization: `Bearer ${token}`,
  };
}

describe('@dollarino/worker API end-to-end flows', () => {
  const app = createApp();
  const wallet = '0xTestWallet11111111111111111111111111111111';

  it('connects wallet, enforces isolated $10 vault budget, simulates 7D/30D, and executes kill switch', async () => {
    // 1. Health check
    const health = await app.request('/api/health');
    expect(health.status).toBe(200);
    const healthJson = (await health.json()) as { ok: boolean };
    expect(healthJson.ok).toBe(true);

    // 2. Connect Trust Wallet without seed phrase
    const conn = await app.request('/api/wallet/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ walletAddress: wallet, provider: 'trust_wallet', mainWalletBalanceUsd: 1000 }),
    });
    expect(conn.status).toBe(200);
    const connJson = (await conn.json()) as { session: { mainWalletBalanceUsd: number; vaultBalanceUsd: number } };
    expect(connJson.session.mainWalletBalanceUsd).toBe(1000);
    expect(connJson.session.vaultBalanceUsd).toBe(200);

    // 3. Leaderboard filters MEV bots when copyableOnly=true
    const allTradersRes = await app.request('/api/traders?sort=pnl24h');
    const allTraders = (await allTradersRes.json()) as { traders: Array<{ id: string; copyability: { isCopyable: boolean } }> };
    const copyableRes = await app.request('/api/traders?sort=pnl24h&copyableOnly=true');
    const copyable = (await copyableRes.json()) as { traders: Array<{ id: string; copyability: { isCopyable: boolean } }> };
    expect(allTraders.traders.length).toBeGreaterThan(copyable.traders.length);
    expect(copyable.traders.every((t) => t.copyability.isCopyable)).toBe(true);

    // 4. 30-Day Simulation with $10 budget and USD-based SL + 3TP
    const simRes = await app.request('/api/traders/tr-sol-viper/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        timeframeDays: 30,
        allocatedBudgetUsd: 10,
        perTradeMode: 'fixed_usd',
        perTradeValue: 5,
        tpslUnit: 'usd',
        slValue: 0.75,
        tp1: { target: 1.0, sellPct: 40 },
        tp2: { target: 2.5, sellPct: 35 },
        tp3: { target: 5.0, sellPct: 25 },
      }),
    });
    expect(simRes.status).toBe(200);
    const simJson = (await simRes.json()) as { result: { custom: { tradesExecuted: number }; mirror: { tradesExecuted: number } } };
    expect(simJson.result.custom.tradesExecuted).toBeGreaterThan(5);
    expect(simJson.result.mirror.tradesExecuted).toBeGreaterThan(5);

    // 5. Create $10 budget-capped Copy Rule
    const ruleRes = await app.request('/api/copy/rules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Wallet-Address': wallet },
      body: JSON.stringify({
        traderId: 'tr-sol-viper',
        allocatedBudgetUsd: 10,
        perTradeMode: 'fixed_usd',
        perTradeValue: 5,
        tpslUnit: 'percent',
        slValue: 15,
        tp1Target: 20,
        tp1SellPct: 40,
        tp2Target: 50,
        tp2SellPct: 35,
        tp3Target: 110,
        tp3SellPct: 25,
      }),
    });
    expect(ruleRes.status).toBe(200);
    const ruleJson = (await ruleRes.json()) as { rule: { allocatedBudgetUsd: number; status: string } };
    expect(ruleJson.rule.allocatedBudgetUsd).toBe(10);
    expect(ruleJson.rule.status).toBe('active');

    // 6. Kill Switch pauses rules & revokes session key immediately
    const killRes = await app.request('/api/wallet/kill-switch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Wallet-Address': wallet },
      body: JSON.stringify({ closeAllOpen: true }),
    });
    expect(killRes.status).toBe(200);
    const killJson = (await killRes.json()) as { pausedRules: number; session: { killSwitchEngaged: boolean; sessionKeyActive: boolean } };
    expect(killJson.pausedRules).toBe(1);
    expect(killJson.session.killSwitchEngaged).toBe(true);
    expect(killJson.session.sessionKeyActive).toBe(false);
  });

  it('persists selectable duplicateTokenPolicy & guardrails, runs security lists/batch-scan, smart journal, AI coworker/BYOAI, and JSON backup/restore', async () => {
    const w2 = '0xUpgradeTestWallet222222222222222222222222';
    const headers = { 'Content-Type': 'application/json', 'X-Wallet-Address': w2 };

    // 1. Connect wallet
    const conn = await app.request('/api/wallet/connect', {
      method: 'POST',
      headers,
      body: JSON.stringify({ walletAddress: w2, provider: 'trust_wallet', mainWalletBalanceUsd: 1500 }),
    });
    expect(conn.status).toBe(200);

    // 2. Save selectable duplicateTokenPolicy & guardrails
    const modeRes = await app.request('/api/wallet/mode', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        duplicateTokenPolicy: 'no_duplicate',
        maxPerTokenExposurePct: 20,
        maxPerTokenExposureUsd: 55,
        maxTotalOpenPositions: 8,
        minFreeVaultReservePct: 15,
        postSlCooldownMinutes: 30,
        maxEntryChasePct1h: 35,
        autoJournalOnClose: true,
      }),
    });
    expect(modeRes.status).toBe(200);
    const modeJson = (await modeRes.json()) as {
      session: {
        duplicateTokenPolicy: string;
        maxPerTokenExposurePct: number;
        postSlCooldownMinutes: number;
        maxEntryChasePct1h: number;
      };
    };
    expect(modeJson.session.duplicateTokenPolicy).toBe('no_duplicate');
    expect(modeJson.session.maxPerTokenExposurePct).toBe(20);
    expect(modeJson.session.postSlCooldownMinutes).toBe(30);
    expect(modeJson.session.maxEntryChasePct1h).toBe(35);

    // Switch back to merge_capped
    const mode2Res = await app.request('/api/wallet/mode', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ duplicateTokenPolicy: 'merge_capped' }),
    });
    expect(mode2Res.status).toBe(200);

    // 3. Security Shield: Whitelist/Blacklist + Batch Scan
    const addBl = await app.request('/api/security/lists', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        tokenAddress: '0xScamToken99999999999999999999999999999999',
        chain: 'bsc',
        symbol: 'SCAMX',
        listType: 'blacklist',
        note: 'Suspected honeypot',
      }),
    });
    expect(addBl.status).toBe(200);
    const listsRes = await app.request('/api/security/lists', { headers: { 'X-Wallet-Address': w2 } });
    const listsJson = (await listsRes.json()) as { items: Array<{ symbol?: string; listType: string }> };
    expect(listsJson.items.some((x) => x.symbol === 'SCAMX' && x.listType === 'blacklist')).toBe(true);

    // 4. Smart Trading Journal CRUD + AI Daily Review
    const jCreate = await app.request('/api/journal', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        title: 'Clean SOL breakout entry',
        summary: 'Waited for pullback and followed SL strictly.',
        mood: 'focused',
        disciplineScore: 9,
        tokenSymbol: 'WIF',
        tags: ['manual', 'breakout'],
      }),
    });
    expect(jCreate.status).toBe(200);

    const jAi = await app.request('/api/journal/ai-review', {
      method: 'POST',
      headers,
      body: JSON.stringify({ lang: 'fa' }),
    });
    expect(jAi.status).toBe(200);

    const jList = await app.request('/api/journal', { headers: { 'X-Wallet-Address': w2 } });
    const jListJson = (await jList.json()) as { entries: Array<{ id: string; aiGenerated: boolean }> };
    expect(jListJson.entries.length).toBeGreaterThanOrEqual(2);
    expect(jListJson.entries.some((e) => e.aiGenerated)).toBe(true);

    // 5. Admin-Only AI Model Registration (regular users get 403; admin saves & masks API key) + Built-in AI Coworker Chat
    const forbiddenSave = await app.request('/api/ai/models', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        provider: 'openai',
        model: 'gpt-4o-mini',
        apiKey: 'sk-proj-unauthorized',
      }),
    });
    expect(forbiddenSave.status).toBe(403);

    const adminHeaders = await makeAdminHeaders(w2);
    const saveModel = await app.request('/api/ai/models', {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        provider: 'openai',
        label: 'Admin GPT-4o',
        model: 'gpt-4o-mini',
        apiKey: 'sk-proj-supersecretkey1234567890',
        supportsVision: true,
      }),
    });
    expect(saveModel.status).toBe(200);
    const modelsRes = await app.request('/api/ai/models', { headers: { 'X-Wallet-Address': w2 } });
    const modelsJson = (await modelsRes.json()) as {
      models: Array<{ id: string; apiKey?: string; apiKeyMasked?: string; provider: string }>;
      canManageAi: boolean;
    };
    expect(modelsJson.canManageAi).toBe(false);
    const customModel = modelsJson.models.find((m) => m.provider === 'openai');
    expect(customModel).toBeDefined();
    expect(customModel?.apiKey).toBeUndefined(); // Secret key MUST never leak back!
    expect(customModel?.apiKeyMasked).toContain('••••');
    await app.request(`/api/ai/models/${customModel!.id}`, {
      method: 'DELETE',
      headers: adminHeaders,
    });

    const briefingRes = await app.request('/api/ai/briefing', { headers: { 'X-Wallet-Address': w2 } });
    expect(briefingRes.status).toBe(200);
    const briefingJson = (await briefingRes.json()) as { briefing: { healthScore: number } };
    expect(briefingJson.briefing.healthScore).toBeGreaterThanOrEqual(0);

    const chatRes = await app.request('/api/ai/chat', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        message: 'وضعیت کل پورتفولیو و ریسک همپوشانی چند تریدر رو تحلیل کن',
        lang: 'fa',
        activeTab: 'wallet',
      }),
    });
    expect(chatRes.status).toBe(200);
    const chatJson = (await chatRes.json()) as { sessionId: string; assistantMessage: { content: string } };
    expect(chatJson.sessionId).toBeTruthy();
    expect(chatJson.assistantMessage.content.length).toBeGreaterThan(30);

    // 6. Full JSON Backup Export & Restore
    const backupRes = await app.request('/api/wallet/backup', { headers: { 'X-Wallet-Address': w2 } });
    expect(backupRes.status).toBe(200);
    const backupJson = (await backupRes.json()) as { backup: Record<string, unknown> };
    expect(backupJson.backup.schema).toBe('dollarino-wallet-backup-v2');

    const restoreRes = await app.request('/api/wallet/restore', {
      method: 'POST',
      headers,
      body: JSON.stringify({ backup: backupJson.backup }),
    });
    expect(restoreRes.status).toBe(200);
  });

  it('configures & runs Compound Profit Engine (Meme Hunter), enforces opt-in AI autopilot, and passes 90D backtest API', async () => {
    const w3 = '0xCompoundPlanWallet333333333333333333333333';
    const headers = { 'Content-Type': 'application/json', 'X-Wallet-Address': w3 };

    // 1. Default state starts OFF with AI autopilot OFF
    const getRes = await app.request('/api/compound-plan', { headers: { 'X-Wallet-Address': w3 } });
    expect(getRes.status).toBe(200);
    const getJson = (await getRes.json()) as {
      plan: { config: { enabled: boolean; aiAutopilotAllowed: boolean; dailyTargetPct: number }; status: string };
      projections: Array<{ days: number; projectedEquityUsd: number }>;
    };
    expect(getJson.plan.config.enabled).toBe(false);
    expect(getJson.plan.config.aiAutopilotAllowed).toBe(false);
    expect(getJson.plan.status).toBe('off');
    expect(getJson.projections.length).toBe(6);

    // 2. Toggle ON with 3% daily target and $50 capital (20/80 split -> $10 Active / $40 Reserve)
    const patchRes = await app.request('/api/compound-plan', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        enabled: true,
        dailyTargetPct: 3,
        allocatedCapitalUsd: 50,
        activeCapitalRatioPct: 20,
        aiAutopilotAllowed: false,
      }),
    });
    expect(patchRes.status).toBe(200);
    const patchJson = (await patchRes.json()) as {
      plan: {
        status: string;
        activeCapitalUsd: number;
        reserveCapitalUsd: number;
        config: { enabled: boolean; dailyTargetPct: number; aiAutopilotAllowed: boolean };
      };
    };
    expect(patchJson.plan.config.enabled).toBe(true);
    expect(patchJson.plan.status).toBe('scanning');
    expect(patchJson.plan.activeCapitalUsd).toBe(10);
    expect(patchJson.plan.reserveCapitalUsd).toBe(40);
    expect(patchJson.plan.config.aiAutopilotAllowed).toBe(false);

    // 3. 90-Day Multi-Regime Strategy Backtester API
    const btRes = await app.request('/api/compound-plan/backtest', {
      method: 'POST',
      headers,
      body: JSON.stringify({ days: 90 }),
    });
    expect(btRes.status).toBe(200);
    const btJson = (await btRes.json()) as {
      backtest: { days: number; equityCurve: number[]; regimeBreakdown: unknown[] };
    };
    expect(btJson.backtest.days).toBe(90);
    expect(btJson.backtest.equityCurve.length).toBe(91);
    expect(btJson.backtest.regimeBreakdown.length).toBe(4);
  });

  it('enforces zero fake balance on real Trust Wallet (BIP-39 m/44/60/0/0/0), rejects forged signatures & replay, and verifies EIP-191 ownership', async () => {
    const mnemonic = generateMnemonic(english);
    const trustAccount = mnemonicToAccount(mnemonic); // Standard Trust Wallet EVM derivation path
    const attackerAccount = mnemonicToAccount(generateMnemonic(english));
    const addr = trustAccount.address;
    const headers = { 'Content-Type': 'application/json', 'X-Wallet-Address': addr };

    // 1. Connecting a brand-new real on-chain wallet MUST have $0.00 main & $0.00 vault (ZERO fake $1,000 / $200!)
    const connRes = await app.request('/api/wallet/connect', {
      method: 'POST',
      headers,
      body: JSON.stringify({ walletAddress: addr, provider: 'trust_wallet' }),
    });
    expect(connRes.status).toBe(200);
    const connJson = (await connRes.json()) as {
      session: { mainWalletBalanceUsd: number; vaultBalanceUsd: number; ownershipStatus: string };
    };
    expect(connJson.session.mainWalletBalanceUsd).toBe(0);
    expect(connJson.session.vaultBalanceUsd).toBe(0);
    expect(connJson.session.ownershipStatus).toBe('watch_only');

    // 2. Watch-Only wallet CANNOT switch to live_vault (HTTP 403)
    const blockedLive = await app.request('/api/wallet/mode', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ executionMode: 'live_vault' }),
    });
    expect(blockedLive.status).toBe(403);

    // 3. Request real cryptographic nonce challenge
    const nonceRes = await app.request('/api/wallet/auth/nonce', {
      method: 'POST',
      headers,
      body: JSON.stringify({ walletAddress: addr, chain: 'bsc' }),
    });
    expect(nonceRes.status).toBe(200);
    const { challenge } = (await nonceRes.json()) as {
      challenge: { nonce: string; message: string; walletKind: string };
    };
    expect(challenge.walletKind).toBe('evm');
    expect(challenge.nonce.length).toBe(32);

    // 4. Forged signature from a different wallet MUST fail with 401
    const forgedSig = await attackerAccount.signMessage({ message: challenge.message });
    const badVerify = await app.request('/api/wallet/auth/verify', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        walletAddress: addr,
        nonce: challenge.nonce,
        signature: forgedSig,
        message: challenge.message,
        syncOnChainBalance: false,
      }),
    });
    expect(badVerify.status).toBe(401);

    // 5. Real Trust Wallet EIP-191 signature MUST succeed & mark verified_owner
    const validSig = await trustAccount.signMessage({ message: challenge.message });
    const okVerify = await app.request('/api/wallet/auth/verify', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        walletAddress: addr,
        nonce: challenge.nonce,
        signature: validSig,
        message: challenge.message,
        chainIdHex: '0x38',
        provider: 'trust_wallet',
        syncOnChainBalance: false,
      }),
    });
    expect(okVerify.status).toBe(200);
    const okJson = (await okVerify.json()) as {
      verified: boolean;
      session: { ownershipStatus: string; mainWalletBalanceUsd: number; vaultBalanceUsd: number };
    };
    expect(okJson.verified).toBe(true);
    expect(okJson.session.ownershipStatus).toBe('verified_owner');
    expect(okJson.session.mainWalletBalanceUsd).toBe(0);
    expect(okJson.session.vaultBalanceUsd).toBe(0);

    // 6. Replay of the exact same nonce/signature MUST be rejected (HTTP 401 anti-replay)
    const replayRes = await app.request('/api/wallet/auth/verify', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        walletAddress: addr,
        nonce: challenge.nonce,
        signature: validSig,
        syncOnChainBalance: false,
      }),
    });
    expect(replayRes.status).toBe(401);

    // 7. Now that ownership is cryptographically verified, live_vault mode unlocks!
    const liveRes = await app.request('/api/wallet/mode', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ executionMode: 'live_vault' }),
    });
    expect(liveRes.status).toBe(200);
    const liveJson = (await liveRes.json()) as { session: { executionMode: string; ownershipStatus: string } };
    expect(liveJson.session.executionMode).toBe('live_vault');
    expect(liveJson.session.ownershipStatus).toBe('verified_owner');
  });

  it('verifies real Solana Ed25519 wallet signatures natively via WebCrypto', async () => {
    const kp = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
    const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
    const solAddress = encodeBase58(rawPub);
    const headers = { 'Content-Type': 'application/json', 'X-Wallet-Address': solAddress };

    const nonceRes = await app.request('/api/wallet/auth/nonce', {
      method: 'POST',
      headers,
      body: JSON.stringify({ walletAddress: solAddress, chain: 'solana' }),
    });
    expect(nonceRes.status).toBe(200);
    const { challenge } = (await nonceRes.json()) as {
      challenge: { nonce: string; message: string; walletKind: string };
    };
    expect(challenge.walletKind).toBe('solana');

    const sigBuf = await crypto.subtle.sign('Ed25519', kp.privateKey, new TextEncoder().encode(challenge.message));
    const sigHex =
      '0x' + Array.from(new Uint8Array(sigBuf), (b) => b.toString(16).padStart(2, '0')).join('');

    const verifyRes = await app.request('/api/wallet/auth/verify', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        walletAddress: solAddress,
        nonce: challenge.nonce,
        signature: sigHex,
        provider: 'solana_injected',
        syncOnChainBalance: false,
      }),
    });
    expect(verifyRes.status).toBe(200);
    const verifyJson = (await verifyRes.json()) as {
      verified: boolean;
      session: { ownershipStatus: string; mainWalletBalanceUsd: number };
    };
    expect(verifyJson.verified).toBe(true);
    expect(verifyJson.session.ownershipStatus).toBe('verified_owner');
    expect(verifyJson.session.mainWalletBalanceUsd).toBe(0);
  });

  it('supports user-editable Demo Balance, inline Compound Strategy + AI Optimizer, DEX Radar settings, Auto-Trade auth & Tron address validation', async () => {
    const w3 = '0xV2UpgradeWallet3333333333333333333333333';
    const headers = { 'Content-Type': 'application/json', 'X-Wallet-Address': w3 };

    // 1. Connect demo wallet & set arbitrary custom Demo Balance ($2,450 main, $300 copy, $150 radar)
    await app.request('/api/wallet/connect', {
      method: 'POST',
      headers,
      body: JSON.stringify({ walletAddress: w3, provider: 'trust_wallet', mainWalletBalanceUsd: 1000 }),
    });
    const demoBalRes = await app.request('/api/wallet/demo-balance', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        mainWalletBalanceUsd: 2450,
        copyVaultBalanceUsd: 300,
        radarVaultBalanceUsd: 150,
      }),
    });
    expect(demoBalRes.status).toBe(200);
    const demoBalJson = (await demoBalRes.json()) as {
      session: { mainWalletBalanceUsd: number; copyVaultBalanceUsd: number; radarVaultBalanceUsd: number };
    };
    expect(demoBalJson.session.mainWalletBalanceUsd).toBe(2450);
    expect(demoBalJson.session.copyVaultBalanceUsd).toBe(300);
    expect(demoBalJson.session.radarVaultBalanceUsd).toBe(150);

    // 2. Inline Compound Strategy ($50/$10/$40, 3% profit lock, 30/70 split) + enable on Copy & Radar + AI Optimizer
    const csUpdate = await app.request('/api/compound-strategy', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        enabledOnCopyTrade: true,
        enabledOnDexRadar: true,
        allocatedCapitalUsd: 50,
        activeTradeStakeUsd: 10,
        profitLockTriggerPct: 3,
        reinvestToTradePct: 30,
      }),
    });
    expect(csUpdate.status).toBe(200);
    const csJson = (await csUpdate.json()) as {
      strategy: {
        enabledOnCopyTrade: boolean;
        enabledOnDexRadar: boolean;
        reserveBackingUsd: number;
        reserveSharePct: number;
      };
    };
    expect(csJson.strategy.enabledOnCopyTrade).toBe(true);
    expect(csJson.strategy.enabledOnDexRadar).toBe(true);
    expect(csJson.strategy.reserveBackingUsd).toBe(40);
    expect(csJson.strategy.reserveSharePct).toBe(70);

    const csAiRes = await app.request('/api/compound-strategy/ai-optimize', {
      method: 'POST',
      headers,
      body: JSON.stringify({ riskProfile: 'balanced', apply: true }),
    });
    expect(csAiRes.status).toBe(200);
    const csAiJson = (await csAiRes.json()) as {
      recommendation: { rationaleFa: string };
      strategy: { aiRiskProfile: string };
    };
    expect(csAiJson.strategy.aiRiskProfile).toBe('balanced');
    expect(csAiJson.recommendation.rationaleFa.length).toBeGreaterThan(5);

    // 3. DEX Radar Settings + Auto-Trade Permission + 4-Chain Linked Addresses
    const radarRes = await app.request('/api/radar/settings', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        enabled: true,
        chains: ['solana', 'ethereum', 'tron', 'bsc'],
        minSafetyScore: 68,
        quickScalpDefaultUsd: 15,
      }),
    });
    expect(radarRes.status).toBe(200);
    const radarJson = (await radarRes.json()) as { radarSettings: { chains: string[]; minSafetyScore: number } };
    expect(radarJson.radarSettings.chains).toContain('tron');
    expect(radarJson.radarSettings.minSafetyScore).toBe(68);

    const authRes = await app.request('/api/wallet/auto-trade/authorize', {
      method: 'POST',
      headers,
      body: JSON.stringify({ authorized: true, maxPerTradeUsd: 40, dailyLimitUsd: 200 }),
    });
    expect(authRes.status).toBe(200);
    const authJson = (await authRes.json()) as {
      permission: { authorized: boolean; maxPerTradeUsd: number; dailyLimitUsd: number; chains: string[] };
    };
    expect(authJson.permission.authorized).toBe(true);
    expect(authJson.permission.maxPerTradeUsd).toBe(40);
    expect(authJson.permission.dailyLimitUsd).toBe(200);
    expect(authJson.permission.chains).toEqual(['solana', 'ethereum', 'tron', 'bsc']);

    // 4. Tron Address Auth Challenge (T-address on Tron Mainnet)
    const tronAddr = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
    const tronNonce = await app.request('/api/wallet/auth/nonce', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ walletAddress: tronAddr, chain: 'tron', purpose: 'auto_trade' }),
    });
    expect(tronNonce.status).toBe(200);
    const tronJson = (await tronNonce.json()) as { challenge: { walletKind: string; purpose: string } };
    expect(tronJson.challenge.walletKind).toBe('tron');
    expect(tronJson.challenge.purpose).toBe('auto_trade');
  });

  it('v3.0.0: Multi-AI Council CRUD & honest fallback, balance-aware Compound AI, Anti-Scam Rules + Council Audit, and 10-mode Traders sorting', async () => {
    const w3 = '0xV3SuiteWallet3333333333333333333333333333';
    const headers = { 'Content-Type': 'application/json', 'X-Wallet-Address': w3 };

    // 1. Connect & set custom balance ($1,000 total across wallet + vaults)
    await app.request('/api/wallet/connect', {
      method: 'POST',
      headers,
      body: JSON.stringify({ walletAddress: w3, provider: 'metamask', mainWalletBalanceUsd: 800 }),
    });

    // 2. Multi-AI Council: when no real API keys exist, returns honest algorithmic_fallback
    const agentsInit = await app.request('/api/ai/agents', { headers: { 'X-Wallet-Address': w3 } });
    expect(agentsInit.status).toBe(200);
    const agentsInitJson = (await agentsInit.json()) as { realAiReady: boolean; activeRealAgentsCount: number; rolePresets: unknown[] };
    expect(agentsInitJson.realAiReady).toBe(false);
    expect(agentsInitJson.activeRealAgentsCount).toBe(0);
    expect(agentsInitJson.rolePresets.length).toBeGreaterThanOrEqual(6);

    // 3. Balance-aware Compound AI Optimize computes sizing from real wallet balance & reports honest executionSource
    const compOptRes = await app.request('/api/compound-strategy/ai-optimize', {
      method: 'POST',
      headers,
      body: JSON.stringify({ riskProfile: 'balanced', apply: true, useBalanceManagement: true }),
    });
    expect(compOptRes.status).toBe(200);
    const compOpt = (await compOptRes.json()) as {
      executionSource: string;
      strategy: { allocatedCapitalUsd: number; activeTradeStakeUsd: number; reserveBackingUsd: number };
      councilDecision: { executionSource: string };
    };
    expect(compOpt.executionSource).toBe('algorithmic_fallback');
    expect(compOpt.councilDecision.executionSource).toBe('algorithmic_fallback');
    expect(compOpt.strategy.allocatedCapitalUsd).toBeGreaterThan(50);
    expect(compOpt.strategy.activeTradeStakeUsd).toBeGreaterThan(0);
    expect(compOpt.strategy.reserveBackingUsd).toBeGreaterThan(0);

    // 4. Multi-AI Agent CRUD (Admin Only: regular user blocked with 403, Admin creates/deletes)
    const forbiddenAgent = await app.request('/api/ai/agents', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'User Attempt',
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-latest',
        apiKey: 'sk-ant-nope',
      }),
    });
    expect(forbiddenAgent.status).toBe(403);

    const adminHeaders3 = await makeAdminHeaders(w3);
    const createAgent = await app.request('/api/ai/agents', {
      method: 'POST',
      headers: adminHeaders3,
      body: JSON.stringify({
        name: 'Scam Detective Claude',
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-latest',
        apiKey: 'sk-ant-test-key-1234567890',
        role: 'scam_detective',
        roleTitleFa: 'کارآگاه ضداسکم',
        roleTitleEn: 'Anti-Scam Detective',
        strategyPrompt: 'Reject any honeypot or high-tax token immediately.',
        scopes: ['anti_scam', 'dex_radar'],
        weight: 85,
        enabled: true,
      }),
    });
    expect(createAgent.status).toBe(200);
    const createdJson = (await createAgent.json()) as { agent: { id: string; apiKeyMasked?: string }; realAiReady: boolean; activeRealAgentsCount: number };
    expect(createdJson.realAiReady).toBe(true);
    expect(createdJson.activeRealAgentsCount).toBe(1);
    expect(createdJson.agent.apiKeyMasked).toBeTruthy();

    const delAgent = await app.request(`/api/ai/agents/${createdJson.agent.id}`, {
      method: 'DELETE',
      headers: adminHeaders3,
    });
    expect(delAgent.status).toBe(200);
    const delJson = (await delAgent.json()) as { activeRealAgentsCount: number };
    expect(delJson.activeRealAgentsCount).toBe(0);

    // 5. Persisted Anti-Scam Auto-Rules + Universal Anti-Scam Council Audit (Trader)
    const patchRules = await app.request('/api/security/rules', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ minSafeTokenScore: 72, maxBuyTaxPct: 4, autoHideSpamDust: true }),
    });
    expect(patchRules.status).toBe(200);
    const rulesJson = (await patchRules.json()) as {
      rules: { minSafeTokenScore: number; maxBuyTaxPct: number; autoHideSpamDust: boolean };
    };
    expect(rulesJson.rules.minSafeTokenScore).toBe(72);
    expect(rulesJson.rules.maxBuyTaxPct).toBe(4);
    expect(rulesJson.rules.autoHideSpamDust).toBe(true);

    const auditTrader = await app.request('/api/security/council-audit', {
      method: 'POST',
      headers,
      body: JSON.stringify({ targetType: 'trader', chain: 'solana', query: 'tr-sol-viper' }),
    });
    expect(auditTrader.status).toBe(200);
    const auditJson = (await auditTrader.json()) as { targetType: string; safetyScore: number; councilDecision: { executionSource: string } };
    expect(auditJson.targetType).toBe('trader');
    expect(auditJson.safetyScore).toBeGreaterThanOrEqual(0);
    expect(auditJson.councilDecision.executionSource).toBe('algorithmic_fallback');

    // 6. Extended 10-mode Traders sorting with asc & desc
    const descRes = await app.request('/api/traders?sort=winrate&sortDir=desc');
    const ascRes = await app.request('/api/traders?sort=winrate&sortDir=asc');
    expect(descRes.status).toBe(200);
    expect(ascRes.status).toBe(200);
    const descTr = ((await descRes.json()) as { traders: Array<{ winRatePct: number }> }).traders;
    const ascTr = ((await ascRes.json()) as { traders: Array<{ winRatePct: number }> }).traders;
    expect(descTr[0]!.winRatePct).toBeGreaterThanOrEqual(descTr[descTr.length - 1]!.winRatePct);
    expect(ascTr[0]!.winRatePct).toBeLessThanOrEqual(ascTr[ascTr.length - 1]!.winRatePct);
  });

  it('supports isolated per-visitor 0xDE00 demo wallets, section-level stats reset, and Day-1 demo factory reset', async () => {
    const demoVisitor = '0xDE00112233445566778899aabbccddeeff001122';
    const headers = { 'Content-Type': 'application/json', 'X-Wallet-Address': demoVisitor };

    expect(isDemoSandboxWalletAddress(demoVisitor)).toBe(true);
    expect(isRealOnChainWalletAddress(demoVisitor)).toBe(false);

    // 1. Initial session for visitor starts at $1,000 + $200 sub-vaults in demo mode
    const dashRes = await app.request('/api/wallet/state', { headers: { 'X-Wallet-Address': demoVisitor } });
    expect(dashRes.status).toBe(200);
    const dashJson = (await dashRes.json()) as {
      session: { mainWalletBalanceUsd: number; vaultBalanceUsd: number; ownershipStatus?: string };
    };
    expect(dashJson.session.mainWalletBalanceUsd).toBe(1000);
    expect(dashJson.session.vaultBalanceUsd).toBe(200);
    expect(dashJson.session.ownershipStatus).toBe('demo');

    // 2. Customize balance, add rule + journal entry + trade
    await app.request('/api/wallet/demo-balance', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ mainWalletBalanceUsd: 4200, copyVaultBalanceUsd: 300, radarVaultBalanceUsd: 150 }),
    });
    await app.request('/api/copy/rules', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        traderId: 'tr-sol-viper',
        allocatedBudgetUsd: 50,
        perTradeMode: 'fixed_usd',
        perTradeValue: 10,
        tpslUnit: 'percent',
        slValue: 15,
        tp1Target: 20,
        tp1SellPct: 40,
        tp2Target: 50,
        tp2SellPct: 35,
        tp3Target: 100,
        tp3SellPct: 25,
      }),
    });
    await app.request('/api/journal', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        title: 'Test note to wipe',
        summary: 'Should disappear after journal/demo reset',
        mood: 'focused',
        disciplineScore: 8,
      }),
    });

    // 3. Per-section stats reset ('journal') preserves demo balance (4200) and rules while wiping journal
    const resetJournalRes = await app.request('/api/wallet/reset-stats', {
      method: 'POST',
      headers,
      body: JSON.stringify({ scope: 'journal' }),
    });
    expect(resetJournalRes.status).toBe(200);
    const resetJournalJson = (await resetJournalRes.json()) as {
      scope: string;
      clearedJournal: number;
      session: { mainWalletBalanceUsd: number };
      rules: unknown[];
    };
    expect(resetJournalJson.scope).toBe('journal');
    expect(resetJournalJson.clearedJournal).toBeGreaterThanOrEqual(1);
    expect(resetJournalJson.session.mainWalletBalanceUsd).toBe(4200);
    expect(resetJournalJson.rules.length).toBe(1);

    // 4. Full stats reset ('all') clears events/positions/stats while still preserving balances
    const resetAllRes = await app.request('/api/wallet/reset-stats', {
      method: 'POST',
      headers,
      body: JSON.stringify({ scope: 'all' }),
    });
    expect(resetAllRes.status).toBe(200);
    const resetAllJson = (await resetAllRes.json()) as {
      session: { mainWalletBalanceUsd: number };
      positions: unknown[];
      events: unknown[];
    };
    expect(resetAllJson.session.mainWalletBalanceUsd).toBe(4200);
    expect(resetAllJson.positions.length).toBe(0);
    expect(resetAllJson.events.length).toBe(0);

    // 5. Full Demo Factory Reset returns wallet to $1,000 + $200 sub-vaults and zero rules
    const factoryRes = await app.request('/api/wallet/reset-demo', {
      method: 'POST',
      headers,
      body: JSON.stringify({ initialMainUsd: 1000 }),
    });
    expect(factoryRes.status).toBe(200);
    const factoryJson = (await factoryRes.json()) as {
      session: {
        mainWalletBalanceUsd: number;
        copyVaultBalanceUsd: number;
        radarVaultBalanceUsd: number;
        vaultBalanceUsd: number;
      };
      rules: unknown[];
      positions: unknown[];
      events: unknown[];
    };
    expect(factoryJson.session.mainWalletBalanceUsd).toBe(1000);
    expect(factoryJson.session.copyVaultBalanceUsd).toBe(100);
    expect(factoryJson.session.radarVaultBalanceUsd).toBe(50);
    expect(factoryJson.session.vaultBalanceUsd).toBe(200);
    expect(factoryJson.rules.length).toBe(0);
    expect(factoryJson.positions.length).toBe(0);
    expect(factoryJson.events.length).toBe(0);
  });

  it('auto-configures the full account (guardrails, radar, compound, anti-scam) from live balance via /api/ai/account-configure', async () => {
    const wAi = '0xDE00998877665544332211009988776655443322';
    const headers = { 'Content-Type': 'application/json', 'X-Wallet-Address': wAi };

    await app.request('/api/wallet/demo-balance', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ mainWalletBalanceUsd: 3500, copyVaultBalanceUsd: 600, radarVaultBalanceUsd: 400 }),
    });

    const cfgRes = await app.request('/api/ai/account-configure', {
      method: 'POST',
      headers,
      body: JSON.stringify({ riskProfile: 'conservative' }),
    });
    expect(cfgRes.status).toBe(200);
    const cfgJson = (await cfgRes.json()) as {
      ok: boolean;
      riskProfile: string;
      applied: {
        guardrails: { dailyLossLimitUsd: number; antiMevProtection: boolean; aiAutoGuardianEnabled: boolean; profitSkimPct?: number };
        radarSettings: { minSafetyScore: number; quickScalpDefaultUsd: number };
        antiScamRules: { autoBlockHoneypot: boolean; minSafeTokenScore: number };
      };
      session: { dailyLossLimitUsd: number; aiAutoGuardianEnabled?: boolean };
    };
    expect(cfgJson.ok).toBe(true);
    expect(cfgJson.riskProfile).toBe('conservative');
    expect(cfgJson.applied.guardrails.antiMevProtection).toBe(true);
    expect(cfgJson.applied.guardrails.aiAutoGuardianEnabled).toBe(true);
    expect(cfgJson.applied.guardrails.profitSkimPct).toBe(35);
    expect(cfgJson.applied.radarSettings.minSafetyScore).toBeGreaterThanOrEqual(70);
    expect(cfgJson.applied.antiScamRules.autoBlockHoneypot).toBe(true);
    expect(cfgJson.session.dailyLossLimitUsd).toBe(cfgJson.applied.guardrails.dailyLossLimitUsd);
  });

  it('persists separate meme-volatility Compound configs for Copy-Trade and DEX Radar independently', async () => {
    const wSep = '0xDE00554433221100998877665544332211005544';
    const headers = { 'Content-Type': 'application/json', 'X-Wallet-Address': wSep };

    const patchRes = await app.request('/api/compound-strategy', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        enabledOnCopyTrade: true,
        enabledOnDexRadar: true,
        copyTradeConfig: {
          allocatedCapitalUsd: 120,
          activeTradeStakeUsd: 24,
          reserveBackingUsd: 96,
          profitLockTriggerPct: 14,
          trailingRetracePct: 5.5,
          reinvestToTradePct: 35,
          reserveSharePct: 65,
        },
        dexRadarConfig: {
          allocatedCapitalUsd: 80,
          activeTradeStakeUsd: 12,
          reserveBackingUsd: 68,
          profitLockTriggerPct: 22,
          trailingRetracePct: 8,
          reinvestToTradePct: 20,
          reserveSharePct: 80,
        },
      }),
    });
    expect(patchRes.status).toBe(200);
    const patchJson = (await patchRes.json()) as {
      strategy: {
        copyTradeConfig: { activeTradeStakeUsd: number; profitLockTriggerPct: number; trailingRetracePct: number; reinvestToTradePct: number };
        dexRadarConfig: { activeTradeStakeUsd: number; profitLockTriggerPct: number; trailingRetracePct: number; reinvestToTradePct: number };
      };
    };
    expect(patchJson.strategy.copyTradeConfig.activeTradeStakeUsd).toBe(24);
    expect(patchJson.strategy.copyTradeConfig.profitLockTriggerPct).toBe(14);
    expect(patchJson.strategy.copyTradeConfig.trailingRetracePct).toBe(5.5);
    expect(patchJson.strategy.dexRadarConfig.activeTradeStakeUsd).toBe(12);
    expect(patchJson.strategy.dexRadarConfig.profitLockTriggerPct).toBe(22);
    expect(patchJson.strategy.dexRadarConfig.trailingRetracePct).toBe(8);
  });

  it('applies realistic DEX slippage, swap fee, and network gas in Demo (paper) mode with exact vault reconciliation', async () => {
    const wSlip = '0xSlippageDemoWallet3333333333333333333333';
    const headers = { 'Content-Type': 'application/json', 'X-Wallet-Address': wSlip };

    const conn = await app.request('/api/wallet/connect', {
      method: 'POST',
      headers,
      body: JSON.stringify({ walletAddress: wSlip, provider: 'trust_wallet', mainWalletBalanceUsd: 1000 }),
    });
    expect(conn.status).toBe(200);
    const connJson = (await conn.json()) as { session: { radarVaultBalanceUsd: number } };
    const radarBefore = connJson.session.radarVaultBalanceUsd;
    expect(radarBefore).toBe(50);

    // Quick Scalp $20 on a $15,000 liquidity Solana pool (AMM impact ~0.267%, DEX fee 0.25%, gas $0.015)
    const scalpRes = await app.request('/api/positions/quick-scalp', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        chain: 'solana',
        tokenAddress: 'So11111111111111111111111111111111111111112',
        tokenSymbol: 'MEMETEST',
        tokenName: 'Meme Realistic Test',
        priceUsd: 1.0,
        liquidityUsd: 15_000,
        amountUsd: 20,
        tpslUnit: 'percent',
        slValue: 15,
        tp1Target: 20,
        tp1SellPct: 40,
        tp2Target: 50,
        tp2SellPct: 35,
        tp3Target: 100,
        tp3SellPct: 25,
        antiRugMinScore: 0,
      }),
    });
    expect(scalpRes.status).toBe(200);
    const scalpJson = (await scalpRes.json()) as {
      position: {
        id: string;
        entryPriceUsd: number;
        currentPriceUsd: number;
        initialAmountUsd: number;
        realizedPnlUsd: number;
        unrealizedPnlUsd: number;
        estimatedFeesUsd: number;
        entrySlippagePct: number;
        entryFeeUsd: number;
      };
      session: { radarVaultBalanceUsd: number };
    };

    expect(scalpJson.session.radarVaultBalanceUsd).toBe(30);
    expect(scalpJson.position.entrySlippagePct).toBeGreaterThan(0.2);
    expect(scalpJson.position.entryPriceUsd).toBeGreaterThan(scalpJson.position.currentPriceUsd);
    expect(scalpJson.position.entryFeeUsd).toBeGreaterThan(0);
    expect(scalpJson.position.realizedPnlUsd).toBe(-scalpJson.position.entryFeeUsd);
    expect(scalpJson.position.unrealizedPnlUsd).toBeLessThan(0);
    expect(scalpJson.position.initialAmountUsd + scalpJson.position.entryFeeUsd).toBeCloseTo(20, 2);

    // Immediate manual close -> exit slippage + DEX fee + gas deducted, exact vault reconciliation
    const closeRes = await app.request(`/api/positions/${scalpJson.position.id}/close`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ closePct: 100 }),
    });
    expect(closeRes.status).toBe(200);
    const closeJson = (await closeRes.json()) as {
      position: { status: string; realizedPnlUsd: number; estimatedFeesUsd: number };
      session: { radarVaultBalanceUsd: number };
    };
    expect(closeJson.position.status).toBe('closed');
    expect(closeJson.position.estimatedFeesUsd).toBeGreaterThan(scalpJson.position.estimatedFeesUsd);
    expect(closeJson.position.realizedPnlUsd).toBeLessThan(0);
    // Exact $0.00 accounting reconciliation: final vault balance == starting vault + realizedPnlUsd
    expect(closeJson.session.radarVaultBalanceUsd).toBeCloseTo(radarBefore + closeJson.position.realizedPnlUsd, 2);
  });

  it('keeps autonomous bot OFF by default on wallet connect/reset and persists explicit terms consent + active engines', async () => {
    const freshWallet = '0xFreshConsent999999999999999999999999999999';
    const conn = await app.request('/api/wallet/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ walletAddress: freshWallet, provider: 'watch_demo', mainWalletBalanceUsd: 500 }),
    });
    expect(conn.status).toBe(200);
    const connJson = (await conn.json()) as {
      session: {
        autoLoopEnabled: boolean;
        botTermsAccepted?: boolean;
        activeTradingEngines?: { copyTrade: boolean; dexRadar: boolean; compound: boolean };
      };
    };
    expect(connJson.session.autoLoopEnabled).toBe(false);
    expect(connJson.session.botTermsAccepted).toBe(false);

    // User explicitly accepts rules & chooses Copy-Trade + DEX Radar engines, then turns ON the bot
    const acceptedAt = new Date().toISOString();
    const modeRes = await app.request('/api/wallet/mode', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-Wallet-Address': freshWallet },
      body: JSON.stringify({
        botTermsAccepted: true,
        botTermsAcceptedAt: acceptedAt,
        activeTradingEngines: { copyTrade: true, dexRadar: true, compound: false },
        autoLoopEnabled: true,
      }),
    });
    expect(modeRes.status).toBe(200);
    const modeJson = (await modeRes.json()) as {
      session: {
        autoLoopEnabled: boolean;
        botTermsAccepted?: boolean;
        botTermsAcceptedAt?: string;
        activeTradingEngines?: { copyTrade: boolean; dexRadar: boolean; compound: boolean };
      };
    };
    expect(modeJson.session.autoLoopEnabled).toBe(true);
    expect(modeJson.session.botTermsAccepted).toBe(true);
    expect(modeJson.session.botTermsAcceptedAt).toBe(acceptedAt);
    expect(modeJson.session.activeTradingEngines).toEqual({
      copyTrade: true,
      dexRadar: true,
      compound: false,
    });
  });
});
