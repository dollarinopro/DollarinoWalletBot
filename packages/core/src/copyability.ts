import type { CopyabilityAudit, TraderHistoricalTrade } from './wallet-types.js';
import { round2 } from './wallet-risk-engine.js';

/**
 * Scores how reliably a human/bot can copy a wallet with 0.5–2s execution delay.
 * Detects and penalizes MEV sandwich bots, sub-minute atomic arbitrage, and 1-hit insider wallets.
 */
export function evaluateTraderCopyability(params: {
  trades: TraderHistoricalTrade[];
  avgHoldMinutes: number;
  winRatePct: number;
  bestTradePct: number;
}): CopyabilityAudit {
  const flags: string[] = [];
  let score = 96;

  // 1. Sub-minute atomic/MEV bot detection
  let mevBotRisk: CopyabilityAudit['mevBotRisk'] = 'low';
  if (params.avgHoldMinutes < 1.5) {
    score -= 48;
    mevBotRisk = 'high';
    flags.push('احتمال بالای ربات MEV / آربیتراژ زیر ۱ دقیقه (غیرقابل کپی)');
  } else if (params.avgHoldMinutes < 5) {
    score -= 18;
    mevBotRisk = 'medium';
    flags.push('اسکلپ فوق‌سریع — نیازمند حالت Turbo و اسلیپیج بالاتر');
  }

  // 2. Insider / single-token lottery concentration check
  let insiderRisk: CopyabilityAudit['insiderRisk'] = 'low';
  const positiveTrades = params.trades.filter((t) => t.pnlUsd > 0);
  const totalPositive = positiveTrades.reduce((s, t) => s + t.pnlUsd, 0);
  const maxSingleProfit = positiveTrades.reduce((m, t) => Math.max(m, t.pnlUsd), 0);
  const concentrationRatio = totalPositive > 0 ? maxSingleProfit / totalPositive : 0;

  if (params.trades.length < 6) {
    score -= 22;
    insiderRisk = 'medium';
    flags.push('تعداد معاملات کم — سابقه آماری کافی نیست');
  }
  if (concentrationRatio > 0.65 && params.trades.length >= 4) {
    score -= 26;
    insiderRisk = 'high';
    flags.push('بیش از ۶۵٪ کل سود فقط از یک توکن (احتمال ولت داخلی/شانسی)');
  } else if (concentrationRatio > 0.45) {
    score -= 10;
    insiderRisk = 'medium';
  }

  // 3. Unrealistic 98%+ win-rate with extreme spike check
  if (params.winRatePct > 95 && params.bestTradePct > 900) {
    score -= 15;
    insiderRisk = 'high';
    flags.push('نرخ برد غیرعادی — بررسی دقیق ریسک داخلی توصیه می‌شود');
  }

  score = Math.max(12, Math.min(99, Math.round(score)));
  const delayResiliencePct = round2(
    Math.max(25, Math.min(98, 95 - (params.avgHoldMinutes < 5 ? 38 : params.avgHoldMinutes < 15 ? 14 : 5) - (100 - score) * 0.25))
  );

  return {
    score,
    isCopyable: score >= 68 && mevBotRisk !== 'high',
    mevBotRisk,
    insiderRisk,
    delayResiliencePct,
    flags,
  };
}
