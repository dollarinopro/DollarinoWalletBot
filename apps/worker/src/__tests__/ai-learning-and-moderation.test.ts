import { describe, expect, it } from 'vitest';
import type { CopyPosition } from '@dollarino/core';
import {
  buildAdaptiveAiContextPrompt,
  exportAiLearningSnapshot,
  getAiLearningTelemetryForUser,
  importAiLearningSnapshot,
  recordAutonomousTickForAiLearning,
  recordTradeOutcomeForAiLearning,
  recordUserAiInteraction,
} from '../services/ai-learning-engine.js';
import { containsProfanity } from '../telegram/group-moderator.js';

describe('Self-Improving AI Memory & Telegram Anti-Profanity Filter', () => {
  it('maintains isolated per-user AI memory and persists continuous market learning across restarts', () => {
    const userA = '0xuser_alpha_111111111111111111111111111111';
    const userB = '0xuser_beta_2222222222222222222222222222222';

    recordAutonomousTickForAiLearning(1800);
    recordUserAiInteraction(
      userA,
      'من سبک کم‌ریسک و محافظه‌کار روی سولانا رو ترجیح میدم',
      'پیشنهاد محافظه‌کارانه ثبت شد.',
      'fa'
    );
    recordUserAiInteraction(
      userB,
      'من اسکلپ سریع روی BSC میخوام',
      'پلن اسکلپ سریع ثبت شد.',
      'fa'
    );

    const posA: CopyPosition = {
      id: 'pos_learn_1',
      walletAddress: userA,
      source: 'copy_bot',
      mode: 'paper',
      chain: 'solana',
      tokenAddress: 'So11111111111111111111111111111111111111112',
      tokenSymbol: 'SOLTEST',
      tokenName: 'Sol Test',
      entryPriceUsd: 1,
      currentPriceUsd: 1.32,
      highestPriceUsd: 1.35,
      initialAmountUsd: 100,
      remainingAmountUsd: 0,
      remainingPct: 0,
      realizedPnlUsd: 32,
      unrealizedPnlUsd: 0,
      tpslUnit: 'percent',
      slPriceUsd: 0.85,
      slValue: 15,
      trailingSlEnabled: true,
      autoBreakevenAfterTp1: true,
      breakevenActive: true,
      tp1PriceUsd: 1.2,
      tp1Target: 20,
      tp1SellPct: 40,
      tp1Hit: true,
      tp2PriceUsd: 1.4,
      tp2Target: 40,
      tp2SellPct: 40,
      tp2Hit: false,
      tp3PriceUsd: 1.8,
      tp3Target: 80,
      tp3SellPct: 20,
      tp3Hit: false,
      safetyScore: 90,
      status: 'closed',
      closeReason: 'TP1_HIT',
      openedAt: new Date(Date.now() - 25 * 60_000).toISOString(),
      closedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    recordTradeOutcomeForAiLearning(userA, posA);

    // Check strict per-user isolation between User A & User B
    const ctxA = buildAdaptiveAiContextPrompt(userA, 'fa');
    const ctxB = buildAdaptiveAiContextPrompt(userB, 'fa');
    const telA = getAiLearningTelemetryForUser(userA);
    const telB = getAiLearningTelemetryForUser(userB);
    expect(ctxA).toContain('کم‌ریسک');
    expect(ctxB).not.toContain('کم‌ریسک');
    expect(telA.userMemory.strengthsFa.join(' ')).toContain('SOLTEST');
    expect(telB.userMemory.strengthsFa.join(' ')).not.toContain('SOLTEST');
    expect(telA.userMemory.preferredChains).toEqual(['solana']);
    expect(telB.userMemory.preferredChains).toEqual(['bsc']);

    // Verify full state persistence across simulated restart (export -> import)
    const beforeScore = getAiLearningTelemetryForUser(userA).global.intelligenceScore;
    const snapshot = JSON.parse(JSON.stringify(exportAiLearningSnapshot()));
    importAiLearningSnapshot(snapshot);
    const afterTel = getAiLearningTelemetryForUser(userA);
    expect(afterTel.global.intelligenceScore).toBe(beforeScore);
    expect(afterTel.global.totalActiveBotHours).toBeGreaterThanOrEqual(0.5);
    expect(afterTel.userMemory.personalWinRatePct).toBe(100);
  });

  it('catches Persian, English, obfuscated, and custom profanity terms while allowing clean trading chat', () => {
    expect(containsProfanity('سلام دوستان چارت سولانا خیلی عالیه')).toBe(false);
    expect(containsProfanity('ش.ر.ف نداری ک.س.ک.ش')).toBe(true);
    expect(containsProfanity('you are a f*u*c*k*i*n*g idiot')).toBe(true);
    expect(containsProfanity('مراقب این توکن کلاهبردار باشید', ['پامپ‌فیک'])).toBe(false);
    expect(containsProfanity('تبلیغ پامپ‌فیک ممنوع', ['پامپ‌فیک'])).toBe(true);
  });
});
