import type {
  AiAgentConfig,
  AiAgentRole,
  AiAgentScope,
  AiCouncilAgentVote,
  AiCouncilDecision,
  UserAiModelConfig,
} from '@dollarino/core';
import { round2 } from '@dollarino/core';
import { listAiAgents, listUserAiConfigs, patchAiAgent } from '../db/store.js';
import { getPlatformSettings } from '../db/platform-store.js';
import { buildAdaptiveAiContextPrompt } from './ai-learning-engine.js';
import { DEMO_WALLET_ADDRESS_LOWER } from './wallet-auth.js';

export interface AiRolePreset {
  role: AiAgentRole;
  nameFa: string;
  nameEn: string;
  roleTitleFa: string;
  roleTitleEn: string;
  defaultScopes: AiAgentScope[];
  defaultWeight: number;
  defaultPromptFa: string;
  defaultPromptEn: string;
}

export const AI_AGENT_ROLE_PRESETS: AiRolePreset[] = [
  {
    role: 'risk_manager',
    nameFa: 'مدیر ریسک و سرمایه',
    nameEn: 'Capital & Risk Manager',
    roleTitleFa: 'مدیر ریسک و مدیریت سرمایه',
    roleTitleEn: 'Risk & Capital Manager',
    defaultScopes: ['compound', 'copy_trade', 'portfolio', 'dex_radar', 'chat'],
    defaultWeight: 70,
    defaultPromptFa:
      'نقش تو مدیر ارشد ریسک و مدیریت سرمایه است. اولویت اول حفظ اصل سرمایه است: هرگز بیش از ۲۰ تا ۳۰ درصد کل موجودی را در یک استراتژی فعال قفل نکن، حد ضرر منطقی و پشتوانه نقدی قوی تعیین کن و نسبت ریسک به ریوارد را حداقل ۱ به ۲ نگه دار.',
    defaultPromptEn:
      'You are the Chief Risk & Capital Manager. Capital preservation comes first: never over-allocate a single trade, enforce strong reserve backing, realistic stop-loss levels, and >= 2:1 reward-to-risk.',
  },
  {
    role: 'scam_detective',
    nameFa: 'کارآگاه ضداسکم',
    nameEn: 'Anti-Scam Detective',
    roleTitleFa: 'کارآگاه ضداسکم و امنیت آن‌چین',
    roleTitleEn: 'On-Chain Scam & Rug Detective',
    defaultScopes: ['anti_scam', 'dex_radar', 'copy_trade', 'chat'],
    defaultWeight: 80,
    defaultPromptFa:
      'نقش تو کارآگاه ضداسکم و تحلیلگر امنیت قراردادهای هوشمند و تریدرها است. به دنبال هانی‌پات، مالیات خرید/فروش غیرعادی، نقدینگی قفل‌نشده، تمرکز نهنگ‌ها، ربات‌های MEV ساندویچ و پامپ‌ودامپ بگرد. در صورت مشاهده هر نشانه کلاهبرداری فوراً رأی به رد (avoid/reject) بده.',
    defaultPromptEn:
      'You are an On-Chain Forensic Anti-Scam Detective. Hunt for honeypots, hidden buy/sell taxes, unlocked LP, top-10 concentration, MEV sandwich bots, wash trading, and rug pulls. Vote avoid/reject immediately on red flags.',
  },
  {
    role: 'technical_analyst',
    nameFa: 'تحلیلگر تکنیکال',
    nameEn: 'Technical & Momentum Analyst',
    roleTitleFa: 'تحلیلگر تکنیکال و مومنتوم',
    roleTitleEn: 'Technical & Momentum Analyst',
    defaultScopes: ['dex_radar', 'copy_trade', 'portfolio', 'chat'],
    defaultWeight: 60,
    defaultPromptFa:
      'نقش تو تحلیلگر حرفه‌ای پرایس‌اکشن، روند و مومنتوم بازار دکس است. نسبت خرید به فروش، حجم معاملات، سن جفت‌ارز، مومنتوم ۵ دقیقه/۱ ساعت و سطوح خروج پله‌ای (TP1/TP2/TP3) و تریلینگ سود را دقیق تحلیل کن.',
    defaultPromptEn:
      'You are a Pro Price-Action & DEX Momentum Analyst. Evaluate buy/sell pressure, volume velocity, pair maturity, 5m/1h/24h trend, staged TP1/TP2/TP3 exits, and trailing stops.',
  },
  {
    role: 'copy_strategist',
    nameFa: 'استراتژیست کپی‌ترید',
    nameEn: 'Copy-Trade Strategist',
    roleTitleFa: 'استراتژیست کپی‌ترید نهنگ‌ها',
    roleTitleEn: 'Whale Copy-Trade Strategist',
    defaultScopes: ['copy_trade', 'anti_scam', 'portfolio', 'chat'],
    defaultWeight: 65,
    defaultPromptFa:
      'نقش تو ارزیابی تریدرهای هوشمند و تنظیم استراتژی کپی‌ترید است. نرخ برد، افت سرمایه (Drawdown)، میانگین زمان نگهداری، امتیاز کپی‌پذیری در برابر تأخیر ۱ تا ۲ ثانیه‌ای و بودجه بهینه هر تریدر را تعیین کن.',
    defaultPromptEn:
      'You evaluate smart-money traders and design optimal copy-trade rules based on win rate, max drawdown, hold time, delay resilience, and safe budget sizing.',
  },
  {
    role: 'compound_architect',
    nameFa: 'معمار سود مرکب',
    nameEn: 'Compound Growth Architect',
    roleTitleFa: 'معمار سود مرکب و قفل سود',
    roleTitleEn: 'Compound & Profit-Lock Architect',
    defaultScopes: ['compound', 'portfolio', 'chat'],
    defaultWeight: 70,
    defaultPromptFa:
      'نقش تو معمار استراتژی سود مرکب بر اساس موجودی واقعی کاربر است. بهترین نسبت مبلغ ترید فعال به پشتوانه، درصد قفل سود (مثلاً +۳٪)، فاصله تریلینگ و درصد تقسیم سود بین ترید فعال و پشتوانه را متناسب با موجودی و نرخ برد محاسبه کن.',
    defaultPromptEn:
      'You architect capital-aware Compound Strategies from the user’s real balance: active trade stake vs reserve backing, profit-lock trigger %, trailing distance, and profit-reinvestment split.',
  },
  {
    role: 'whale_tracker',
    nameFa: 'ردیاب پول هوشمند',
    nameEn: 'Smart-Money Whale Tracker',
    roleTitleFa: 'ردیاب نهنگ‌ها و جریان نقدینگی',
    roleTitleEn: 'Smart-Money & Liquidity Tracker',
    defaultScopes: ['dex_radar', 'copy_trade', 'chat'],
    defaultWeight: 55,
    defaultPromptFa:
      'نقش تو ردیابی ورود همزمان کیف‌پول‌های سودده به میم‌کوین‌ها و توکن‌های تازه‌لیست‌شده است. سیگنال‌های همگرایی نهنگ‌ها را با نقدینگی واقعی و عمق استخر بسنج و از ورود دیرهنگام (FOMO) جلوگیری کن.',
    defaultPromptEn:
      'You track smart-money confluence across fresh DEX launches, weighing whale entries against pool liquidity depth and preventing late FOMO chasing.',
  },
  {
    role: 'custom',
    nameFa: 'ایجنت سفارشی',
    nameEn: 'Custom Strategy Agent',
    roleTitleFa: 'نقش و استراتژی سفارشی',
    roleTitleEn: 'Custom Role & Strategy',
    defaultScopes: ['copy_trade', 'dex_radar', 'compound', 'anti_scam', 'portfolio', 'chat'],
    defaultWeight: 50,
    defaultPromptFa:
      'استراتژی معاملاتی اختصاصی خودت را اینجا بنویس (مثلاً: فقط توکن‌های بالای ۵۰ هزار دلار نقدینگی، حد ضرر نهایت ۱۰٪، تمرکز روی سولانا و ترون).',
    defaultPromptEn:
      'Define your own trading role, rules, and strategy instructions here.',
  },
];

export const PROVIDER_DEFAULTS: Record<
  AiAgentConfig['provider'],
  { label: string; defaultBaseUrl: string; defaultModel: string; models: string[] }
> = {
  openai: {
    label: 'OpenAI (GPT)',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1', 'o4-mini'],
  },
  anthropic: {
    label: 'Anthropic (Claude)',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-3-5-sonnet-latest',
    models: ['claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest', 'claude-sonnet-4-20250514'],
  },
  gemini: {
    label: 'Google Gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.0-flash',
    models: ['gemini-2.0-flash', 'gemini-2.5-flash', 'gemini-2.5-pro'],
  },
  deepseek: {
    label: 'DeepSeek',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner'],
  },
  openrouter: {
    label: 'OpenRouter (Multi-Model)',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    models: [
      'openai/gpt-4o-mini',
      'anthropic/claude-3.5-sonnet',
      'google/gemini-2.0-flash-001',
      'deepseek/deepseek-chat',
      'meta-llama/llama-3.3-70b-instruct',
    ],
  },
  groq: {
    label: 'Groq (Ultra-Fast)',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'qwen-qwq-32b'],
  },
  xai: {
    label: 'xAI (Grok)',
    defaultBaseUrl: 'https://api.x.ai/v1',
    defaultModel: 'grok-2-latest',
    models: ['grok-2-latest', 'grok-3-mini'],
  },
  arena_ai: {
    label: 'Arena AI / Gateway',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4o', 'claude-3-5-sonnet-latest'],
  },
  openai_compatible: {
    label: 'Custom OpenAI-Compatible (Ollama / vLLM / Proxy)',
    defaultBaseUrl: 'http://localhost:11434/v1',
    defaultModel: 'llama3.2',
    models: ['llama3.2', 'qwen2.5:14b', 'deepseek-r1:8b'],
  },
};

function canAgentExecute(agent: AiAgentConfig): boolean {
  if (!agent.enabled) return false;
  const hasKey = Boolean((agent.apiKey || '').trim());
  if (hasKey) return true;
  // Allow keyless local OpenAI-compatible gateways (e.g. Ollama / LMStudio) when explicit baseUrl is provided
  if (agent.provider === 'openai_compatible' && (agent.baseUrl || '').trim().startsWith('http')) {
    return true;
  }
  return false;
}

/**
 * Lists all Multi-AI Council agents for UI rendering (masked API keys),
 * seamlessly including any legacy BYOAI configs so users never see an "invisible" active AI count.
 */
export function listAllCouncilAgentsForUi(walletAddress: string): AiAgentConfig[] {
  const councilAgents = listAiAgents(walletAddress, false);
  const legacyModels = listUserAiConfigs(walletAddress, false).filter(
    (m) => m.provider !== 'builtin' && Boolean((m.apiKeyMasked || '').trim())
  );

  const merged: AiAgentConfig[] = [...councilAgents];
  for (const leg of legacyModels) {
    const already = merged.some(
      (a) => a.provider === leg.provider && a.model === leg.model
    );
    if (!already) {
      merged.push({
        ...legacyModelToAgent(leg),
        apiKey: undefined,
        apiKeyMasked: leg.apiKeyMasked,
      });
    }
  }
  return merged;
}

/**
 * Resolves all active real external AI agents for a wallet + scope.
 * Also seamlessly includes any legacy BYOAI models (`UserAiModelConfig`) that have API keys configured,
 * so users who already added a model get REAL AI execution immediately across every module.
 */
export function getActiveRealAgentsForScope(
  walletAddress: string,
  scope?: AiAgentScope
): AiAgentConfig[] {
  // Prefer Admin-managed global AI agents + platform default AI, plus any existing wallet agents
  const globalAdminAgents = listAiAgents(DEMO_WALLET_ADDRESS_LOWER, true).filter(
    (a) => canAgentExecute(a) && (!scope || a.scopes.includes(scope))
  );
  const councilAgents = listAiAgents(walletAddress, true).filter(
    (a) => canAgentExecute(a) && (!scope || a.scopes.includes(scope))
  );

  const legacyAdminModels = listUserAiConfigs(DEMO_WALLET_ADDRESS_LOWER, true).filter(
    (m) => m.enabled && m.provider !== 'builtin' && Boolean((m.apiKey || '').trim())
  );
  const legacyModels = listUserAiConfigs(walletAddress, true).filter(
    (m) => m.enabled && m.provider !== 'builtin' && Boolean((m.apiKey || '').trim())
  );

  const merged: AiAgentConfig[] = [...globalAdminAgents];
  for (const a of councilAgents) {
    if (!merged.some((x) => x.id === a.id)) merged.push(a);
  }
  for (const leg of [...legacyAdminModels, ...legacyModels]) {
    const already = merged.some(
      (a) => a.provider === leg.provider && a.model === leg.model && (a.apiKey || '') === (leg.apiKey || '')
    );
    if (!already) {
      merged.push(legacyModelToAgent(leg));
    }
  }

  // Also include Platform Admin's defaultAiApiKey if configured
  const aiRpc = getPlatformSettings().aiRpcSettings;
  if (aiRpc?.defaultAiApiKey?.trim()) {
    const prov = (aiRpc.defaultAiProvider === 'openai_compatible' ? 'custom_openai' : aiRpc.defaultAiProvider) as AiAgentConfig['provider'];
    const mod = aiRpc.defaultAiModel || 'gpt-4o-mini';
    if (!merged.some((a) => a.provider === prov && a.model === mod)) {
      merged.push({
        id: 'platform_admin_default_ai',
        name: `Dollarino Admin AI (${mod})`,
        provider: prov,
        model: mod,
        baseUrl: aiRpc.defaultAiBaseUrl || undefined,
        apiKey: aiRpc.defaultAiApiKey.trim(),
        hasApiKey: true,
        role: 'custom',
        roleTitleFa: 'هوش مصنوعی مرکزی مدیریت',
        roleTitleEn: 'Platform Admin AI',
        strategyPrompt: 'تحلیل دقیق، داده‌محور، خودبهبودگر و محتاطانه در مدیریت ریسک و بازار کریپتو.',
        scopes: ['copy_trade', 'dex_radar', 'compound', 'anti_scam', 'portfolio', 'chat'],
        weight: 80,
        temperature: 0.35,
        enabled: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }
  }
  return merged;
}

function legacyModelToAgent(m: UserAiModelConfig): AiAgentConfig {
  return {
    id: `legacy_${m.id}`,
    name: m.label || `${m.provider} (${m.model})`,
    provider: (m.provider === 'builtin' ? 'openai' : m.provider) as AiAgentConfig['provider'],
    model: m.model,
    baseUrl: m.baseUrl,
    apiKey: m.apiKey,
    hasApiKey: Boolean((m.apiKey || '').trim()),
    role: 'custom',
    roleTitleFa: 'مدل هوش مصنوعی متصل',
    roleTitleEn: 'Connected External AI',
    strategyPrompt:
      'تحلیل دقیق، داده‌محور و محتاطانه در مدیریت ریسک، کپی‌ترید، رادار دکس و سود مرکب ارائه بده.',
    scopes: ['copy_trade', 'dex_radar', 'compound', 'anti_scam', 'portfolio', 'chat'],
    weight: 60,
    temperature: m.temperature ?? 0.35,
    enabled: true,
    createdAt: m.createdAt,
    updatedAt: m.createdAt,
  };
}

export async function callSingleRealAiProvider(params: {
  agent: AiAgentConfig;
  systemPrompt: string;
  userPrompt: string;
  timeoutMs?: number;
  maxTokens?: number;
}): Promise<{ text: string; latencyMs: number }> {
  const { agent, systemPrompt, userPrompt } = params;
  const started = Date.now();
  const timeoutMs = params.timeoutMs ?? 18_000;
  const maxTokens = params.maxTokens ?? 900;
  const temp = agent.temperature ?? 0.3;
  const apiKey = (agent.apiKey || '').trim();

  if (agent.provider === 'anthropic') {
    const endpoint = `${(agent.baseUrl || 'https://api.anthropic.com/v1').replace(/\/+$/, '')}/messages`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: agent.model || 'claude-3-5-sonnet-latest',
        max_tokens: maxTokens,
        temperature: temp,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const raw = (await res.json().catch(() => ({}))) as {
      content?: Array<{ text?: string }>;
      error?: { message?: string };
    };
    if (!res.ok) {
      throw new Error(raw.error?.message || `Anthropic HTTP ${res.status}`);
    }
    const text = (raw.content || []).map((c) => c.text || '').join('\n').trim();
    if (!text) throw new Error('Anthropic returned empty response');
    return { text, latencyMs: Date.now() - started };
  }

  if (agent.provider === 'gemini') {
    const model = agent.model || 'gemini-2.0-flash';
    const base = (agent.baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
    const endpoint = `${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: { temperature: temp, maxOutputTokens: maxTokens },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const raw = (await res.json().catch(() => ({}))) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      error?: { message?: string };
    };
    if (!res.ok) {
      throw new Error(raw.error?.message || `Gemini HTTP ${res.status}`);
    }
    const text = (raw.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('\n').trim();
    if (!text) throw new Error('Gemini returned empty response');
    return { text, latencyMs: Date.now() - started };
  }

  // OpenAI, DeepSeek, OpenRouter, Groq, xAI, Arena AI, OpenAI-Compatible
  const defaultBase = PROVIDER_DEFAULTS[agent.provider]?.defaultBaseUrl || 'https://api.openai.com/v1';
  const base = (agent.baseUrl || defaultBase).replace(/\/+$/, '');
  const endpoint = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;
  if (agent.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://dollarino.wallet';
    headers['X-Title'] = 'Dollarino Wallet Multi-AI Council';
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: agent.model || PROVIDER_DEFAULTS[agent.provider]?.defaultModel || 'gpt-4o-mini',
      temperature: temp,
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const raw = (await res.json().catch(() => ({}))) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(raw.error?.message || `${agent.provider} HTTP ${res.status}`);
  }
  const text = raw.choices?.[0]?.message?.content?.trim() || '';
  if (!text) throw new Error(`${agent.provider} returned empty response`);
  return { text, latencyMs: Date.now() - started };
}

export async function testAiAgentConnection(
  walletAddress: string,
  agentId: string
): Promise<{ ok: boolean; latencyMs: number; replyPreview?: string; error?: string; agent?: AiAgentConfig }> {
  let ownerWallet = walletAddress;
  let agent = listAiAgents(ownerWallet, true).find((a) => a.id === agentId);
  if (!agent && ownerWallet.toLowerCase() !== DEMO_WALLET_ADDRESS_LOWER) {
    const globalAgent = listAiAgents(DEMO_WALLET_ADDRESS_LOWER, true).find((a) => a.id === agentId);
    if (globalAgent) {
      agent = globalAgent;
      ownerWallet = DEMO_WALLET_ADDRESS_LOWER;
    }
  }
  const isLegacy = !agent && agentId.startsWith('legacy_');
  if (isLegacy) {
    const legId = agentId.replace(/^legacy_/, '');
    const leg =
      listUserAiConfigs(ownerWallet, true).find((m) => m.id === legId) ||
      listUserAiConfigs(DEMO_WALLET_ADDRESS_LOWER, true).find((m) => m.id === legId);
    if (leg) agent = legacyModelToAgent(leg);
  }
  if (!agent) {
    return { ok: false, latencyMs: 0, error: 'Agent not found' };
  }
  const started = Date.now();
  try {
    const res = await callSingleRealAiProvider({
      agent,
      systemPrompt: `You are ${agent.name} (${agent.roleTitleEn}). Reply with one very short confirmation sentence in Persian & English.`,
      userPrompt: 'Connection check: confirm you are online and ready for Dollarino Multi-AI Council.',
      timeoutMs: 14_000,
      maxTokens: 120,
    });
    const updated = isLegacy
      ? { ...agent, apiKey: undefined, lastTestOk: true, lastLatencyMs: res.latencyMs }
      : patchAiAgent(ownerWallet, agentId, {
          lastTestOk: true,
          lastLatencyMs: res.latencyMs,
          lastError: undefined,
        });
    return {
      ok: true,
      latencyMs: res.latencyMs,
      replyPreview: res.text.slice(0, 220),
      agent: updated || undefined,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const updated = isLegacy
      ? { ...agent, apiKey: undefined, lastTestOk: false, lastLatencyMs: Date.now() - started, lastError: msg.slice(0, 200) }
      : patchAiAgent(ownerWallet, agentId, {
          lastTestOk: false,
          lastLatencyMs: Date.now() - started,
          lastError: msg.slice(0, 200),
        });
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: msg,
      agent: updated || undefined,
    };
  }
}

type ValidStance = AiCouncilAgentVote['stance'];
const STANCE_SCORE: Record<ValidStance, number> = {
  strong_buy: 2,
  approve: 1.5,
  buy: 1,
  hold: 0,
  caution: -0.75,
  avoid: -1.5,
  reject: -2,
};

function normalizeStance(raw: unknown): ValidStance {
  const s = String(raw || '').toLowerCase().trim();
  if (s === 'strong_buy' || s === 'strong buy') return 'strong_buy';
  if (s === 'buy' || s === 'bullish') return 'buy';
  if (s === 'approve' || s === 'safe' || s === 'pass') return 'approve';
  if (s === 'caution' || s === 'warn' || s === 'warning') return 'caution';
  if (s === 'avoid' || s === 'danger' || s === 'bearish') return 'avoid';
  if (s === 'reject' || s === 'scam' || s === 'veto') return 'reject';
  return 'hold';
}

function scoreToStance(score: number, isApprovalScope: boolean): ValidStance {
  if (isApprovalScope) {
    if (score >= 0.45) return 'approve';
    if (score <= -0.8) return 'reject';
    return 'caution';
  }
  if (score >= 1.35) return 'strong_buy';
  if (score >= 0.45) return 'buy';
  if (score <= -1.15) return 'avoid';
  if (score <= -0.35) return 'caution';
  return 'hold';
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  // Try fenced ```json block first
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [fence?.[1]?.trim(), trimmed];
  // Also try first { ... last }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }
  for (const c of candidates) {
    if (!c) continue;
    try {
      const parsed = JSON.parse(c);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // keep trying
    }
  }

  // Graceful partial-JSON recovery when an LLM response is truncated near maxTokens
  if (trimmed.includes('"summaryFa"') || trimmed.includes('"stance"')) {
    const recovered: Record<string, unknown> = {};
    const stanceM = trimmed.match(/"stance"\s*:\s*"([^"]+)"/);
    if (stanceM?.[1]) recovered.stance = stanceM[1];
    const confM = trimmed.match(/"confidencePct"\s*:\s*(\d+)/);
    if (confM?.[1]) recovered.confidencePct = Number(confM[1]);
    const faM = trimmed.match(/"summaryFa"\s*:\s*"((?:[^"\\]|\\.)*)(?:"|$)/);
    if (faM?.[1]) {
      recovered.summaryFa = faM[1].replace(/\\n/g, ' ').replace(/\\"/g, '"').trim();
    }
    const enM = trimmed.match(/"summaryEn"\s*:\s*"((?:[^"\\]|\\.)*)(?:"|$)/);
    if (enM?.[1]) {
      recovered.summaryEn = enM[1].replace(/\\n/g, ' ').replace(/\\"/g, '"').trim();
    }
    if (recovered.summaryFa || recovered.summaryEn || recovered.stance) {
      return recovered;
    }
  }
  return null;
}

function cleanProseFallback(text: string): string {
  return text
    .replace(/```(?:json)?/gi, '')
    .replace(/```/g, '')
    .replace(/^\s*\{\s*"stance"[\s\S]*?"summaryFa"\s*:\s*"/i, '')
    .replace(/"\s*[,}][\s\S]*$/, '')
    .trim()
    .slice(0, 380);
}

/**
 * Runs ALL active matching AI agents IN PARALLEL (`Promise.allSettled`),
 * each using its own custom Role & Strategy Prompt, then collaboratively synthesizes
 * their votes and proposed numerical parameters into a unified `AiCouncilDecision`.
 *
 * When ZERO real external AI agents are connected, it NEVER fakes AI —
 * it honestly returns `executionSource: 'algorithmic_fallback'` so callers can run
 * deterministic fallback logic and show an honest transparency badge to the user.
 */
export async function runMultiAiCouncil(params: {
  walletAddress: string;
  scope: AiAgentScope;
  taskTitle: string;
  contextJson: Record<string, unknown>;
  paramSchemaHint?: string;
  fallbackSummaryFa?: string;
  fallbackSummaryEn?: string;
  fallbackStance?: ValidStance;
  fallbackParams?: Record<string, unknown>;
  agentIds?: string[];
}): Promise<AiCouncilDecision> {
  const started = Date.now();
  let agents = getActiveRealAgentsForScope(params.walletAddress, params.scope);
  if (params.agentIds && params.agentIds.length > 0) {
    const set = new Set(params.agentIds);
    agents = agents.filter((a) => set.has(a.id));
  }

  // Honest algorithmic fallback when NO real AI is connected
  if (agents.length === 0) {
    return {
      executionSource: 'algorithmic_fallback',
      scope: params.scope,
      agentsConsulted: 0,
      agentsSucceeded: 0,
      consensusStance: params.fallbackStance || 'hold',
      consensusConfidencePct: 68,
      agreementLevel: 'fallback',
      finalSummaryFa:
        params.fallbackSummaryFa ||
        'هیچ مدل هوش مصنوعی فعالی متصل نیست؛ تحلیل با موتور الگوریتمی آفلاین انجام شد.',
      finalSummaryEn:
        params.fallbackSummaryEn ||
        'No external AI agent is connected; computed with the built-in algorithmic engine.',
      fallbackNoticeFa:
        'حالت الگوریتمی خودآموز داخلی فعال است. مدل‌های خارجی هوش مصنوعی منحصراً توسط مدیر پلتفرم اضافه و مدیریت می‌شوند.',
      fallbackNoticeEn:
        'Built-in self-learning algorithmic mode active. External AI models are configured exclusively by the platform administrator.',
      agentVotes: [],
      recommendedParams: params.fallbackParams,
      latencyMs: Date.now() - started,
      decidedAt: new Date().toISOString(),
    };
  }

  const contextStr = JSON.stringify(params.contextJson, null, 2).slice(0, 8000);

  // Fire ALL enabled matching AI agents IN PARALLEL!
  const settled = await Promise.allSettled(
    agents.map(async (agent): Promise<AiCouncilAgentVote> => {
      const t0 = Date.now();
      const systemPrompt = [
        `You are "${agent.name}" — Role: ${agent.roleTitleEn} (${agent.roleTitleFa}) on Dollarino Multi-AI Trading Council.`,
        `Your Custom Role & Strategy Mandate (STRICTLY FOLLOW THIS):`,
        agent.strategyPrompt || 'Be disciplined, risk-aware, and data-driven.',
        ``,
        `CRITICAL OUTPUT FORMAT: Return ONLY a valid JSON object with these exact keys:`,
        `{`,
        `  "stance": "strong_buy" | "buy" | "hold" | "caution" | "avoid" | "approve" | "reject",`,
        `  "confidencePct": number (10..99),`,
        `  "summaryFa": "concise 1-3 sentence Persian analysis following your role",`,
        `  "summaryEn": "concise 1-3 sentence English analysis following your role",`,
        `  "keyPoints": ["short bullet 1 in Persian", "short bullet 2 in Persian", "short bullet 3 in Persian"],`,
        params.paramSchemaHint
          ? `  "proposedParams": ${params.paramSchemaHint}`
          : `  "proposedParams": {}`,
        `}`,
      ].join('\n');

      const userPrompt = [
        `Task: ${params.taskTitle}`,
        `Scope: ${params.scope}`,
        buildAdaptiveAiContextPrompt(params.walletAddress, 'fa'),
        `Live Wallet / Market Context (JSON):`,
        contextStr,
        `Respond strictly in JSON matching the schema above.`,
      ].join('\n\n');

      try {
        const res = await callSingleRealAiProvider({
          agent,
          systemPrompt,
          userPrompt,
          timeoutMs: 20_000,
          maxTokens: 1100,
        });
        const parsed = extractJsonObject(res.text);
        if (parsed) {
          const kp = Array.isArray(parsed.keyPoints)
            ? parsed.keyPoints.map((x) => String(x)).filter(Boolean).slice(0, 5)
            : [];
          return {
            agentId: agent.id,
            agentName: agent.name,
            role: agent.role,
            roleTitleFa: agent.roleTitleFa,
            provider: agent.provider,
            model: agent.model,
            weight: agent.weight,
            stance: normalizeStance(parsed.stance),
            confidencePct: Math.max(10, Math.min(99, Math.round(Number(parsed.confidencePct ?? 75)))),
            summaryFa: String(parsed.summaryFa || parsed.summaryEn || res.text.slice(0, 320)),
            summaryEn: String(parsed.summaryEn || parsed.summaryFa || res.text.slice(0, 320)),
            keyPoints: kp,
            proposedParams:
              parsed.proposedParams && typeof parsed.proposedParams === 'object'
                ? (parsed.proposedParams as Record<string, unknown>)
                : undefined,
            latencyMs: res.latencyMs,
            ok: true,
          };
        }
        // Prose fallback if a model didn't strictly wrap JSON
        const cleanedProse = cleanProseFallback(res.text);
        return {
          agentId: agent.id,
          agentName: agent.name,
          role: agent.role,
          roleTitleFa: agent.roleTitleFa,
          provider: agent.provider,
          model: agent.model,
          weight: agent.weight,
          stance: 'hold',
          confidencePct: 70,
          summaryFa: cleanedProse,
          summaryEn: cleanedProse,
          keyPoints: [],
          latencyMs: res.latencyMs,
          ok: true,
        };
      } catch (err) {
        return {
          agentId: agent.id,
          agentName: agent.name,
          role: agent.role,
          roleTitleFa: agent.roleTitleFa,
          provider: agent.provider,
          model: agent.model,
          weight: agent.weight,
          stance: 'hold',
          confidencePct: 0,
          summaryFa: `خطا در اتصال به ${agent.name}: ${err instanceof Error ? err.message : String(err)}`,
          summaryEn: `Error contacting ${agent.name}: ${err instanceof Error ? err.message : String(err)}`,
          keyPoints: [],
          latencyMs: Date.now() - t0,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    })
  );

  const votes: AiCouncilAgentVote[] = settled.map((s) =>
    s.status === 'fulfilled'
      ? s.value
      : {
          agentId: 'unknown',
          agentName: 'Agent',
          role: 'custom',
          roleTitleFa: 'ایجنت',
          provider: 'unknown',
          model: 'unknown',
          weight: 50,
          stance: 'hold',
          confidencePct: 0,
          summaryFa: String(s.reason || 'Error'),
          summaryEn: String(s.reason || 'Error'),
          keyPoints: [],
          latencyMs: 0,
          ok: false,
          error: String(s.reason || 'Error'),
        }
  );

  const okVotes = votes.filter((v) => v.ok);

  // If all external AI agents errored out (e.g. invalid API key / network outage), fall back transparently!
  if (okVotes.length === 0) {
    return {
      executionSource: 'algorithmic_fallback',
      scope: params.scope,
      agentsConsulted: agents.length,
      agentsSucceeded: 0,
      consensusStance: params.fallbackStance || 'hold',
      consensusConfidencePct: 60,
      agreementLevel: 'fallback',
      finalSummaryFa:
        params.fallbackSummaryFa ||
        'اتصال به مدل‌های هوش مصنوعی با خطا مواجه شد؛ خروجی پشتیبان الگوریتمی ارائه شده است.',
      finalSummaryEn:
        params.fallbackSummaryEn ||
        'External AI agents returned errors; showing algorithmic fallback.',
      fallbackNoticeFa: `تلاش برای اتصال به ${agents.length} هوش مصنوعی ناموفق بود (${votes[0]?.error || 'خطای API'}). لطفاً کلید API را در تنظیمات بررسی کنید.`,
      fallbackNoticeEn: `All ${agents.length} connected AI agent(s) failed (${votes[0]?.error || 'API error'}). Please verify API keys in Settings.`,
      agentVotes: votes,
      recommendedParams: params.fallbackParams,
      latencyMs: Date.now() - started,
      decidedAt: new Date().toISOString(),
    };
  }

  // Weighted Collaborative Consensus across all succeeding agents
  let totalWeight = 0;
  let weightedScore = 0;
  let weightedConf = 0;
  for (const v of okVotes) {
    const effWeight = Math.max(1, v.weight) * (Math.max(20, v.confidencePct) / 100);
    totalWeight += effWeight;
    weightedScore += STANCE_SCORE[v.stance] * effWeight;
    weightedConf += v.confidencePct * Math.max(1, v.weight);
  }
  const avgScore = totalWeight > 0 ? weightedScore / totalWeight : 0;
  const sumRawWeight = okVotes.reduce((acc, v) => acc + Math.max(1, v.weight), 0);
  const consensusConfidencePct = Math.max(
    15,
    Math.min(99, Math.round(sumRawWeight > 0 ? weightedConf / sumRawWeight : 70))
  );
  const isApproval = params.scope === 'anti_scam' || params.scope === 'compound';
  const consensusStance = scoreToStance(avgScore, isApproval);

  // Hard Anti-Scam Safety Veto: if a Scam Detective agent explicitly votes `reject` or `avoid` with >= 75% confidence
  const scamVeto = okVotes.find(
    (v) => v.role === 'scam_detective' && (v.stance === 'reject' || v.stance === 'avoid') && v.confidencePct >= 75
  );
  const finalStance: ValidStance = scamVeto ? (isApproval ? 'reject' : 'avoid') : consensusStance;

  // Agreement calculation
  const uniqueSigns = new Set(okVotes.map((v) => Math.sign(STANCE_SCORE[v.stance])));
  const agreementLevel: AiCouncilDecision['agreementLevel'] =
    okVotes.length === 1
      ? 'single'
      : uniqueSigns.size === 1
      ? 'unanimous'
      : okVotes.filter((v) => Math.sign(STANCE_SCORE[v.stance]) === Math.sign(avgScore)).length >=
        Math.ceil(okVotes.length * 0.6)
      ? 'majority'
      : 'split';

  // Merge numeric & categorical proposedParams across all agents via weighted average
  const mergedParams: Record<string, unknown> = { ...(params.fallbackParams || {}) };
  const numericAccum: Record<string, { sum: number; weight: number }> = {};
  const otherAccum: Record<string, { val: unknown; weight: number }> = {};

  for (const v of okVotes) {
    if (!v.proposedParams) continue;
    const w = Math.max(1, v.weight) * (Math.max(20, v.confidencePct) / 100);
    for (const [k, rawVal] of Object.entries(v.proposedParams)) {
      if (rawVal === undefined || rawVal === null) continue;
      if (typeof rawVal === 'number' && Number.isFinite(rawVal)) {
        if (!numericAccum[k]) numericAccum[k] = { sum: 0, weight: 0 };
        numericAccum[k]!.sum += rawVal * w;
        numericAccum[k]!.weight += w;
      } else if (!otherAccum[k] || w > otherAccum[k]!.weight) {
        otherAccum[k] = { val: rawVal, weight: w };
      }
    }
  }
  for (const [k, acc] of Object.entries(numericAccum)) {
    if (acc.weight > 0) mergedParams[k] = round2(acc.sum / acc.weight);
  }
  for (const [k, best] of Object.entries(otherAccum)) {
    mergedParams[k] = best.val;
  }

  // Synthesize final collaborative verdict
  let finalSummaryFa = '';
  let finalSummaryEn = '';
  if (okVotes.length === 1) {
    finalSummaryFa = `[${okVotes[0]!.agentName} • ${okVotes[0]!.model}] ${okVotes[0]!.summaryFa}`;
    finalSummaryEn = `[${okVotes[0]!.agentName} • ${okVotes[0]!.model}] ${okVotes[0]!.summaryEn}`;
  } else {
    const vetoPrefixFa = scamVeto ? `⛔ وتوی امنیتی توسط ${scamVeto.agentName}: ` : '';
    const vetoPrefixEn = scamVeto ? `⛔ Security Veto by ${scamVeto.agentName}: ` : '';
    const agreementFa =
      agreementLevel === 'unanimous'
        ? 'اجماع کامل'
        : agreementLevel === 'majority'
        ? 'رأی اکثریت'
        : 'دیدگاه ترکیبی (اختلاف نظر)';
    finalSummaryFa = `${vetoPrefixFa}جمع‌بندی شورای ${okVotes.length} هوش مصنوعی موازی (${agreementFa} • اطمینان ${consensusConfidencePct}٪): ${okVotes
      .slice(0, 3)
      .map((v) => `${v.agentName}: ${v.summaryFa}`)
      .join(' | ')}`;
    finalSummaryEn = `${vetoPrefixEn}Parallel ${okVotes.length}-AI Council consensus (${agreementLevel} • ${consensusConfidencePct}% confidence): ${okVotes
      .slice(0, 3)
      .map((v) => `${v.agentName}: ${v.summaryEn}`)
      .join(' | ')}`;
  }

  return {
    executionSource: okVotes.length >= 2 ? 'real_multi_ai' : 'real_single_ai',
    scope: params.scope,
    agentsConsulted: agents.length,
    agentsSucceeded: okVotes.length,
    consensusStance: finalStance,
    consensusConfidencePct,
    agreementLevel,
    finalSummaryFa: finalSummaryFa.slice(0, 900),
    finalSummaryEn: finalSummaryEn.slice(0, 900),
    agentVotes: votes,
    recommendedParams: mergedParams,
    latencyMs: Date.now() - started,
    decidedAt: new Date().toISOString(),
  };
}
