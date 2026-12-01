import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  Flame,
  History,
  ImagePlus,
  Layers,
  Lock,
  Maximize2,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Plus,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Slash,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  TrendingUp,
  User,
  Users,
  X,
} from 'lucide-react';
import type {
  AiChatMessage,
  AiExecutableAction,
  AiPortfolioBriefing,
  UserAiModelConfig,
} from '@dollarino/core';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import { api } from '../lib/api';
import { DollarinoAiHeroOrb } from './FloatingAiOrb';
import { IosSwitch } from './IosSwitch';
import { CustomSelect } from './CustomSelect';
import type { NavTab } from './AppShell';

async function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Image read failed'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image'));
      img.onload = () => {
        const maxSide = 1280;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const cv = document.createElement('canvas');
        cv.width = w;
        cv.height = h;
        const ctx = cv.getContext('2d');
        if (!ctx) return resolve(String(reader.result));
        ctx.drawImage(img, 0, 0, w, h);
        resolve(cv.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function formatTimeShort(iso: string, isFa: boolean): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString(isFa ? 'fa-IR' : 'en-US', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function formatRelativeDate(iso: string, isFa: boolean): string {
  try {
    const diffMs = Date.now() - new Date(iso).getTime();
    const mins = Math.max(0, Math.floor(diffMs / 60_000));
    if (mins < 2) return isFa ? 'همین الان' : 'Just now';
    if (mins < 60) return isFa ? `${mins} دقیقه پیش` : `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return isFa ? `${hrs} ساعت پیش` : `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    return isFa ? `${days} روز پیش` : `${days}d ago`;
  } catch {
    return '';
  }
}

function renderInlineTokens(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-black text-main">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          dir="ltr"
          className="px-1.5 py-0.5 rounded-md bg-blue-500/12 dark:bg-sky-400/15 text-blue-700 dark:text-sky-300 font-mono text-[11px] font-bold"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

/**
 * Rich, Safe Markdown Renderer (Headings, Callouts, Bullets, Numbered Lists, Code Pills, Bold)
 */
export function RenderAiMarkdown({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 text-[12.5px] leading-[1.7] text-main">
      {lines.map((rawLine, i) => {
        const line = rawLine.trimEnd();
        if (!line.trim()) return <div key={i} className="h-1.5" />;

        // Headings
        const hMatch = line.match(/^(#{1,3})\s+(.+)$/);
        if (hMatch) {
          const level = hMatch[1]!.length;
          return (
            <div
              key={i}
              className={`font-black text-main pt-1 ${
                level === 1 ? 'text-[14px]' : level === 2 ? 'text-[13px]' : 'text-[12.5px]'
              }`}
            >
              {renderInlineTokens(hMatch[2]!)}
            </div>
          );
        }

        // Blockquote callout
        if (line.startsWith('> ')) {
          return (
            <div
              key={i}
              className="rounded-xl bg-amber-500/10 border-s-[3px] border-amber-500 px-3 py-2 text-[12px] text-main font-semibold"
            >
              {renderInlineTokens(line.slice(2))}
            </div>
          );
        }

        // Bullet list (• or - or *)
        const bulletMatch = line.match(/^\s*(?:•|-|\*)\s+(.+)$/);
        if (bulletMatch) {
          return (
            <div key={i} className="flex items-start gap-2 ps-0.5">
              <span className="mt-[8px] w-1.5 h-1.5 rounded-full bg-blue-500 dark:bg-sky-400 shrink-0" />
              <div className="flex-1 break-words">{renderInlineTokens(bulletMatch[1]!)}</div>
            </div>
          );
        }

        // Numbered list (1. or ۱.)
        const numMatch = line.match(/^\s*([0-9۰-۹]+)[.)]\s+(.+)$/);
        if (numMatch) {
          return (
            <div key={i} className="flex items-start gap-2 ps-0.5">
              <span className="num mt-0.5 text-[10.5px] font-black px-1.5 py-0.5 rounded-md bg-blue-500/12 text-blue-700 dark:text-sky-300 shrink-0">
                {numMatch[1]}
              </span>
              <div className="flex-1 break-words">{renderInlineTokens(numMatch[2]!)}</div>
            </div>
          );
        }

        return (
          <p key={i} className="whitespace-pre-wrap break-words">
            {renderInlineTokens(line)}
          </p>
        );
      })}
    </div>
  );
}

interface SlashCommandItem {
  cmd: string;
  titleFa: string;
  titleEn: string;
  descFa: string;
  descEn: string;
  promptFa: string;
  promptEn: string;
  icon: typeof TrendingUp;
  accent: string;
}

const SLASH_COMMANDS: SlashCommandItem[] = [
  {
    cmd: '/portfolio',
    titleFa: 'ممیزی پورتفولیو و ریسک',
    titleEn: 'Portfolio Risk Audit',
    descFa: 'تحلیل موجودی، تمرکز و پوزیشن‌های باز',
    descEn: 'Audit equity, exposure & open positions',
    promptFa: 'وضعیت کل پورتفولیو، امتیاز سلامت، تمرکز توکن‌ها و ریسک پوزیشن‌های بازم رو دقیق تحلیل کن',
    promptEn: 'Audit my full portfolio health, token concentration, and open position risk',
    icon: ShieldCheck,
    accent: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/12',
  },
  {
    cmd: '/compound',
    titleFa: 'استراتژی سود مرکب ۷۰/۲۰/۱۰',
    titleEn: 'Compound Trading Strategy',
    descFa: 'وضعیت ۲۰/۸۰، رژیم بازار و ریکاوری هوشمند',
    descEn: '20/80 split, market regime & recovery state',
    promptFa: 'وضعیت زنده استراتژی معاملاتی سود مرکب، تخصیص ۲۰/۸۰، هدف روزانه و برترین سیگنال فعلی رو گزارش بده',
    promptEn: 'Give me a live status report on my Compound Trading Strategy, 20/80 split, daily target & top strategy signal',
    icon: TrendingUp,
    accent: 'text-blue-600 dark:text-sky-400 bg-blue-500/12',
  },
  {
    cmd: '/radar',
    titleFa: 'شکار فرصت زنده رادار دکس',
    titleEn: 'Safest DEX Radar Scalp',
    descFa: 'بهترین میم‌کوین امن با نقدینگی واقعی',
    descEn: 'Safest trending pair with live liquidity',
    promptFa: 'بهترین و امن‌ترین فرصت زنده رادار دکس الان چیه؟ با ستاپ ورود، حد ضرر و سیو سود پله‌ای بگو',
    promptEn: 'Find the safest trending DEX Radar opportunity right now with Entry, SL and staged TP levels',
    icon: Flame,
    accent: 'text-amber-600 dark:text-amber-400 bg-amber-500/12',
  },
  {
    cmd: '/best-trader',
    titleFa: 'برترین نهنگ‌های ضد-MEV',
    titleEn: 'Top Anti-MEV Whales',
    descFa: 'معرفی ۳ تریدر قابل کپی با امتیاز بالا',
    descEn: 'Top 3 copyable whales with high score',
    promptFa: 'بهترین ۳ تریدر نهنگ ضد-MEV با بالاترین امتیاز Copyability برای کپی‌ترید رو معرفی کن',
    promptEn: 'Recommend the top 3 anti-MEV copyable whale traders with highest Copyability scores',
    icon: Users,
    accent: 'text-violet-600 dark:text-violet-400 bg-violet-500/12',
  },
  {
    cmd: '/risk',
    titleFa: 'بهینه‌سازی همپوشانی و سقف ریسک',
    titleEn: 'Overlap & Risk Guardrails',
    descFa: 'جلوگیری از خرید تکراری و قفل ضرر روزانه',
    descEn: 'Prevent duplicate buys & tighten limits',
    promptFa: 'ریسک همپوشانی چند تریدر و سقف تمرکز خزانه‌ام رو بررسی کن و بهترین تنظیمات رو پیشنهاد بده',
    promptEn: 'Review my multi-trader overlap risk and exposure caps and suggest optimal guardrails',
    icon: Layers,
    accent: 'text-rose-600 dark:text-rose-400 bg-rose-500/12',
  },
  {
    cmd: '/journal',
    titleFa: 'نگارش ژورنال معاملاتی امروز',
    titleEn: 'Write Daily AI Journal',
    descFa: 'ثبت خودکار نقاط قوت، خطاها و برنامه اقدام',
    descEn: 'Log strengths, mistakes & next action plan',
    promptFa: 'امروز ژورنال معاملاتیمو بنویس، امتیاز انضباطم رو حساب کن و نقاط ضعف و برنامه اقدامم رو بگو',
    promptEn: 'Write and save my AI Trading Journal review for today with discipline score and action plan',
    icon: BookOpen,
    accent: 'text-cyan-600 dark:text-cyan-400 bg-cyan-500/12',
  },
];

/**
 * Pro Institutional AI Coworker Chat Studio
 * - Full-screen mode (!compact): collapsible Sessions Sidebar with search + Pro 2x3 Starter Grid + Slash Commands + Message Action Bar + Multiline Composer
 * - Compact mode (Floating Orb Sheet): streamlined single-column layout with slide-down sessions drawer
 */
export function CoworkerChatSurface({
  lang,
  activeTab,
  compact = false,
  onClose,
  onExpandFullScreen,
  onRefreshWallet,
  onNotify,
  onOpenJournalTab,
}: {
  lang: Lang;
  activeTab: NavTab;
  compact?: boolean;
  onClose?: () => void;
  onExpandFullScreen?: () => void;
  onRefreshWallet?: () => Promise<void>;
  onNotify?: (msg: string, level?: 'success' | 'warn' | 'danger' | 'info') => void;
  onOpenJournalTab?: () => void;
}) {
  const isFa = lang === 'fa';
  const [models, setModels] = useState<UserAiModelConfig[]>([]);
  const [selectedModelId, setSelectedModelId] = useState('dollarino-coworker-quant');
  const [sessions, setSessions] = useState<Array<{ id: string; title: string; updatedAt: string; messageCount: number }>>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [showSessionsDrawer, setShowSessionsDrawer] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(!compact);
  const [sessionQuery, setSessionQuery] = useState('');
  const [briefing, setBriefing] = useState<AiPortfolioBriefing | null>(null);
  const [liveContextEnabled, setLiveContextEnabled] = useState(true);

  const [input, setInput] = useState('');
  const [slashMenuOpen, setSlashMenuOpen] = useState(false);
  const [pendingImage, setPendingImage] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [executingId, setExecutingId] = useState<string | null>(null);
  const [executedIds, setExecutedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedbackMap, setFeedbackMap] = useState<Record<string, 'up' | 'down'>>({});
  const [dragOver, setDragOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesBoxRef = useRef<HTMLDivElement | null>(null);
  const didInitialHydrateRef = useRef(false);

  const [exclusiveMode, setExclusiveMode] = useState(false);
  const [aiIq, setAiIq] = useState<{ score: number; facts: number; hours: number } | null>(null);

  const hydrate = useCallback(async () => {
    try {
      const [mRes, sRes, bRes] = await Promise.all([
        api.getAiModels().catch(() => null),
        api.listAiSessions().catch(() => null),
        api.getAiBriefing().catch(() => null),
      ]);
      if (mRes?.learningTelemetry) {
        setAiIq({
          score: mRes.learningTelemetry.global.intelligenceScore,
          facts: mRes.learningTelemetry.userMemory.factsFa.length,
          hours: mRes.learningTelemetry.global.totalActiveBotHours,
        });
      }
      if (mRes?.models?.length) {
        const isEx = Boolean(mRes.exclusiveExternalAi);
        setExclusiveMode(isEx);
        const visibleModels = isEx ? mRes.models.filter((m) => !m.isBuiltin) : mRes.models;
        setModels(visibleModels.length > 0 ? visibleModels : mRes.models);
        if (isEx && mRes.exclusiveModelId) {
          setSelectedModelId(mRes.exclusiveModelId);
        }
      }
      if (bRes?.briefing) setBriefing(bRes.briefing);
      if (sRes?.sessions) {
        setSessions(sRes.sessions);
        if (sRes.sessions[0] && !didInitialHydrateRef.current) {
          didInitialHydrateRef.current = true;
          setActiveSessionId(sRes.sessions[0].id);
          const det = await api.getAiSession(sRes.sessions[0].id).catch(() => null);
          if (det?.session) setMessages(det.session.messages || []);
        }
      }
    } catch {
      // built-in model stays ready
    }
  }, []);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    const box = messagesBoxRef.current;
    if (!box) return;
    if (messages.length === 0 && !sending) {
      box.scrollTop = 0;
      return;
    }
    box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
  }, [messages.length, sending]);

  // Auto-grow multiline composer
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(136, Math.max(40, el.scrollHeight))}px`;
  }, [input]);

  const filteredSessions = useMemo(() => {
    const q = sessionQuery.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((s) => s.title.toLowerCase().includes(q));
  }, [sessions, sessionQuery]);

  const filteredSlashCommands = useMemo(() => {
    const trimmed = input.trim().toLowerCase();
    if (!slashMenuOpen && !trimmed.startsWith('/')) return [];
    const q = trimmed.startsWith('/') ? trimmed : '';
    return SLASH_COMMANDS.filter(
      (c) =>
        !q ||
        c.cmd.includes(q) ||
        c.titleEn.toLowerCase().includes(q.slice(1)) ||
        c.titleFa.includes(q.slice(1))
    );
  }, [input, slashMenuOpen]);

  const openSession = async (id: string) => {
    setActiveSessionId(id);
    setShowSessionsDrawer(false);
    const det = await api.getAiSession(id).catch(() => null);
    if (det?.session) setMessages(det.session.messages || []);
  };

  const startNewChat = () => {
    setActiveSessionId(undefined);
    setMessages([]);
    setPendingImage(null);
    setShowSessionsDrawer(false);
    setSlashMenuOpen(false);
    textareaRef.current?.focus();
  };

  const handleDeleteSession = async (id: string) => {
    await api.deleteAiSession(id).catch(() => {});
    setSessions((prev) => prev.filter((s) => s.id !== id));
    if (activeSessionId === id) {
      setActiveSessionId(undefined);
      setMessages([]);
    }
  };

  const attachImage = async (file?: File | null) => {
    if (!file || !file.type.startsWith('image/')) return;
    try {
      const dataUrl = await compressImageFile(file);
      setPendingImage(dataUrl);
    } catch {
      onNotify?.(t(lang, 'خطا در خواندن تصویر', 'Failed to load image'), 'warn');
    }
  };

  const sendMessage = async (overrideText?: string) => {
    let clean = (overrideText ?? input).trim();
    if ((!clean && !pendingImage) || sending) return;

    // Expand slash shortcut if user pressed enter directly on e.g. "/compound"
    const exactSlash = SLASH_COMMANDS.find((c) => c.cmd === clean.toLowerCase());
    if (exactSlash) {
      clean = isFa ? exactSlash.promptFa : exactSlash.promptEn;
    }

    const img = pendingImage;
    const optimisticUser: AiChatMessage = {
      id: `tmp-${Date.now()}`,
      role: 'user',
      content: clean || t(lang, 'این تصویر چارت را تحلیل کن و ستاپ معاملاتی بده.', 'Analyze this chart image.'),
      createdAt: new Date().toISOString(),
      hasImage: Boolean(img),
      previewImageUrl: img || undefined,
    };

    setMessages((prev) => [...prev, optimisticUser]);
    if (!overrideText) setInput('');
    setSlashMenuOpen(false);
    setPendingImage(null);
    setSending(true);

    try {
      const res = await api.aiChat({
        sessionId: activeSessionId,
        modelId: selectedModelId,
        message: clean,
        imageDataUrl: img,
        activeTab: liveContextEnabled ? activeTab : 'general',
        lang,
      });
      setActiveSessionId(res.sessionId);
      setMessages((prev) => [
        ...prev.slice(0, -1),
        { ...res.userMessage, previewImageUrl: img || undefined },
        res.assistantMessage,
      ]);
      const sRes = await api.listAiSessions().catch(() => null);
      if (sRes?.sessions) setSessions(sRes.sessions);
      if (res.assistantMessage.journalCreatedId) {
        onNotify?.(t(lang, 'ژورنال هوشمند جدید توسط همکار AI ذخیره شد.', 'New AI Journal entry saved.'), 'success');
      }
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'AI error', 'danger');
    } finally {
      setSending(false);
    }
  };

  const handleCopy = async (msgId: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(msgId);
      setTimeout(() => setCopiedId((prev) => (prev === msgId ? null : prev)), 1800);
    } catch {
      onNotify?.(t(lang, 'کپی انجام نشد', 'Copy failed'), 'warn');
    }
  };

  const handleRegenerate = (assistantIdx: number) => {
    if (sending) return;
    for (let i = assistantIdx - 1; i >= 0; i--) {
      if (messages[i]?.role === 'user') {
        void sendMessage(messages[i]!.content);
        return;
      }
    }
  };

  const runAction = async (act: AiExecutableAction) => {
    setExecutingId(act.id);
    try {
      const res = await api.executeAiAction({ kind: act.kind, payload: act.payload });
      setExecutedIds((prev) => ({ ...prev, [act.id]: true }));
      onNotify?.(isFa ? res.messageFa : res.messageEn, 'success');
      await onRefreshWallet?.();
      const bRes = await api.getAiBriefing().catch(() => null);
      if (bRes?.briefing) setBriefing(bRes.briefing);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Action failed', 'danger');
    } finally {
      setExecutingId(null);
    }
  };

  const activeModelObj = models.find((m) => m.id === selectedModelId);

  return (
    <div
      className="flex h-full min-h-0 overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        void attachImage(e.dataTransfer.files?.[0]);
      }}
    >
      {/* ==================== FULL-SCREEN SESSIONS SIDEBAR ==================== */}
      {!compact && sidebarOpen && (
        <aside className="hidden md:flex w-[240px] shrink-0 border-e hairline flex-col bg-[var(--surface-soft)]/55">
          <div className="p-3 border-b hairline space-y-2">
            <button
              type="button"
              onClick={startNewChat}
              className="w-full py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black inline-flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {t(lang, 'گفتگوی جدید', 'New Chat')}
            </button>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-dim absolute top-1/2 -translate-y-1/2 start-2.5 pointer-events-none" />
              <input
                type="text"
                value={sessionQuery}
                onChange={(e) => setSessionQuery(e.target.value)}
                placeholder={t(lang, 'جستجو در تاریخچه...', 'Search chats...')}
                className="w-full dl-input rounded-xl ps-8 pe-2.5 py-1.5 text-[11px]"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            <div className="px-2 py-1 text-[10px] font-black text-dim flex items-center justify-between">
              <span>{t(lang, 'گفتگوهای اخیر', 'Recent Threads')}</span>
              <span className="num">{filteredSessions.length}</span>
            </div>
            {filteredSessions.length === 0 ? (
              <div className="px-2.5 py-6 text-center text-[11px] text-dim">
                {t(lang, 'گفتگویی پیدا نشد.', 'No sessions found.')}
              </div>
            ) : (
              filteredSessions.map((s) => {
                const isActive = s.id === activeSessionId;
                return (
                  <div
                    key={s.id}
                    className={`group flex items-center gap-2 px-2.5 py-2 rounded-xl transition ${
                      isActive
                        ? 'bg-blue-500/15 border border-blue-500/35 text-main'
                        : 'hover:bg-black/5 dark:hover:bg-white/5 text-sub border border-transparent'
                    }`}
                  >
                    <MessageSquare
                      className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-blue-600 dark:text-sky-400' : 'text-dim'}`}
                    />
                    <button
                      type="button"
                      onClick={() => void openSession(s.id)}
                      className="flex-1 text-start min-w-0 cursor-pointer"
                    >
                      <div className={`text-[11.5px] truncate ${isActive ? 'font-black text-main' : 'font-bold'}`}>
                        {s.title}
                      </div>
                      <div className="text-[9.5px] text-dim flex items-center gap-1.5 mt-0.5">
                        <span>{formatRelativeDate(s.updatedAt, isFa)}</span>
                        <span>·</span>
                        <span className="num">{s.messageCount} {t(lang, 'پیام', 'msg')}</span>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSession(s.id)}
                      title={t(lang, 'حذف گفتگو', 'Delete thread')}
                      className="opacity-60 group-hover:opacity-100 p-1 rounded-lg hover:bg-rose-500/15 text-rose-acc transition shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Sidebar Live Context Footer */}
          <div className="p-3 border-t hairline space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10.5px] font-black text-main truncate">
                  {t(lang, 'داده زنده کیف‌پول', 'Live Wallet Sync')}
                </div>
                <div className="text-[9.5px] text-dim truncate">
                  {t(lang, 'خزانه + سود مرکب + رادار', 'Vault + Compound + Radar')}
                </div>
              </div>
              <IosSwitch
                checked={liveContextEnabled}
                onChange={setLiveContextEnabled}
                size="sm"
                accent="emerald"
                ariaLabel={t(lang, 'اتصال داده زنده کیف‌پول', 'Live wallet context sync')}
              />
            </div>
          </div>
        </aside>
      )}

      {/* ==================== MAIN CHAT COLUMN ==================== */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Elevated Studio Header (Streamlined when inside Floating Spotlight Sheet) */}
        <div className="px-3 sm:px-3.5 py-2.5 border-b hairline flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 shrink-0 bg-[var(--panel)]/85 backdrop-blur-md">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              {!compact && (
                <>
                  <button
                    type="button"
                    onClick={() => setSidebarOpen((v) => !v)}
                    title={sidebarOpen ? t(lang, 'بستن سایدبار گفتگوها', 'Hide chat sidebar') : t(lang, 'نمایش تاریخچه گفتگوها', 'Show chat sidebar')}
                    className="hidden md:grid h-8 w-8 rounded-xl surface-soft hover:border-[var(--line-strong)] place-items-center text-main transition cursor-pointer shrink-0"
                  >
                    {sidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
                  </button>
                  <DollarinoAiHeroOrb size={36} />
                </>
              )}
              <div className="min-w-0">
                {!compact && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-black text-xs sm:text-sm text-main truncate">
                      {t(lang, 'همکار هوشمند دلارینو', 'Dollarino AI Coworker')}
                    </span>
                    {aiIq && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-300 text-[9.5px] font-black num">
                        IQ {aiIq.score} · {t(lang, `${aiIq.facts} حافظه اختصاصی`, `${aiIq.facts} memory`)}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[9.5px] font-black shrink-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 live-dot" />
                      {t(lang, 'زنده', 'LIVE')}
                    </span>
                  </div>
                )}
                {compact && (
                  <div className="flex items-center gap-1.5">
                    <CustomSelect
                      size="xs"
                      value={selectedModelId}
                      onChange={setSelectedModelId}
                      ariaLabel={t(lang, 'انتخاب مدل هوش مصنوعی', 'Select AI model')}
                      options={
                        models.length === 0
                          ? [
                              {
                                value: 'dollarino-coworker-quant',
                                label: t(lang, 'موتور کوانت دلارینو Pro (رایگان)', 'Dollarino Quant AI Pro (Free)'),
                              },
                            ]
                          : models.map((m) => ({ value: m.id, label: m.label }))
                      }
                      className="max-w-[200px]"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Mobile Action Buttons sit cleanly on Row 1 next to title */}
            <div className="flex sm:hidden items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowSessionsDrawer((v) => !v)}
                title={t(lang, 'تاریخچه گفتگوها', 'Chat Sessions')}
                className={`${!compact ? 'md:hidden ' : ''}h-8 w-8 rounded-xl surface-soft border hairline hover:border-[var(--line-strong)] grid place-items-center text-main transition cursor-pointer`}
              >
                <History className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={startNewChat}
                title={t(lang, 'گفتگوی جدید', 'New Chat')}
                className="h-8 px-2.5 rounded-xl surface-soft border hairline hover:border-[var(--line-strong)] inline-flex items-center gap-1 text-[11px] font-extrabold text-main transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              {!compact && onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close AI"
                  className="h-8 w-8 rounded-xl surface-soft hover:border-[var(--line-strong)] grid place-items-center text-main transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 min-w-0">
            {!compact && (
              <div className="flex items-center gap-1.5 flex-1 sm:flex-initial min-w-0">
                <CustomSelect
                  size="xs"
                  value={selectedModelId}
                  onChange={setSelectedModelId}
                  ariaLabel={t(lang, 'انتخاب مدل هوش مصنوعی', 'Select AI model')}
                  options={
                    models.length === 0
                      ? [
                          {
                            value: 'dollarino-coworker-quant',
                            label: t(lang, 'موتور کوانت دلارینو Pro (رایگان)', 'Dollarino Quant AI Pro (Free)'),
                          },
                        ]
                      : models.map((m) => ({ value: m.id, label: m.label }))
                  }
                  className="w-full sm:w-auto sm:max-w-[230px]"
                />
                {exclusiveMode && (
                  <span className="text-[9.5px] font-black px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-700 dark:text-amber-300 shrink-0 inline-flex items-center gap-1">
                    <Lock className="w-2.5 h-2.5" />
                    <span className="hidden sm:inline">{t(lang, 'انحصاری اختصاصی', 'Exclusive AI')}</span>
                  </span>
                )}
                {activeModelObj?.supportsVision && (
                  <span className="hidden sm:inline-block text-[9px] font-black px-1.5 py-0.5 rounded bg-violet-500/12 text-violet-700 dark:text-violet-300">
                    VISION
                  </span>
                )}
              </div>
            )}

            <div className="hidden sm:flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowSessionsDrawer((v) => !v)}
                title={t(lang, 'تاریخچه گفتگوها', 'Chat Sessions')}
                className={`${!compact ? 'md:hidden ' : ''}h-8 w-8 rounded-xl surface-soft border hairline hover:border-[var(--line-strong)] grid place-items-center text-main transition cursor-pointer`}
              >
                <History className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={startNewChat}
                title={t(lang, 'گفتگوی جدید', 'New Chat')}
                className="h-8 px-2.5 rounded-xl surface-soft border hairline hover:border-[var(--line-strong)] inline-flex items-center gap-1 text-[11px] font-extrabold text-main transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t(lang, 'جدید', 'New')}</span>
              </button>
              {!compact && onExpandFullScreen && (
                <button
                  type="button"
                  onClick={onExpandFullScreen}
                  title={t(lang, 'بازکردن استودیو تمام‌صفحه', 'Open Full-Screen Studio')}
                  className="h-8 w-8 rounded-xl surface-soft hover:border-[var(--line-strong)] grid place-items-center text-[var(--gold)] transition cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              )}
              {!compact && onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close AI"
                  className="h-8 w-8 rounded-xl surface-soft hover:border-[var(--line-strong)] grid place-items-center text-main transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Live Telemetry Ribbon */}
        {briefing && (
          <div className="px-3.5 py-2 border-b hairline bg-gradient-to-r from-blue-500/[0.06] via-transparent to-emerald-500/[0.06] flex items-center justify-between gap-2 text-[11px] shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              {briefing.riskGrade === 'low' ? (
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              )}
              <span className="font-bold text-main truncate">
                {isFa ? briefing.headlineFa : briefing.headlineEn}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="hidden sm:inline-block text-[10px] font-bold text-dim">
                {t(lang, 'سلامت پورتفولیو:', 'Health:')}
              </span>
              <span
                className={`num font-black text-[10.5px] px-2 py-0.5 rounded-full ${
                  briefing.healthScore >= 75
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : briefing.healthScore >= 50
                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                }`}
              >
                {briefing.healthScore}/100
              </span>
            </div>
          </div>
        )}

        {/* Mobile / Compact Sessions Drawer Overlay */}
        {showSessionsDrawer && (
          <div className="p-3 border-b hairline surface-soft max-h-52 overflow-y-auto space-y-1.5 shrink-0">
            <div className="text-[10px] font-black text-dim mb-1">
              {t(lang, 'گفتگوهای ذخیره‌شده', 'Saved Chat Sessions')}
            </div>
            {sessions.length === 0 ? (
              <div className="text-[11px] text-dim py-2">
                {t(lang, 'هنوز گفتگویی ذخیره نشده است.', 'No saved sessions yet.')}
              </div>
            ) : (
              sessions.map((s) => (
                <div
                  key={s.id}
                  className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs transition ${
                    s.id === activeSessionId ? 'bg-blue-500/15 text-main font-extrabold' : 'panel text-sub'
                  }`}
                >
                  <button type="button" onClick={() => void openSession(s.id)} className="flex-1 text-start truncate cursor-pointer">
                    {s.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteSession(s.id)}
                    className="text-rose-acc hover:opacity-80 shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {/* ==================== MESSAGES CANVAS ==================== */}
        <div
          ref={messagesBoxRef}
          className={`flex-1 overflow-y-auto px-3.5 sm:px-5 py-4 space-y-4 relative ${
            dragOver ? 'ring-2 ring-blue-500 ring-inset bg-blue-500/5' : ''
          }`}
        >
          {messages.length === 0 ? (
            <div className="max-w-2xl mx-auto py-3 sm:py-6 space-y-5">
              {/* Pro Hero Welcome */}
              <div className="text-center space-y-2.5">
                <div className="flex justify-center">
                  <DollarinoAiHeroOrb size={compact ? 54 : 64} />
                </div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-500/10 border border-blue-500/20 text-[10.5px] font-black text-blue-700 dark:text-sky-300">
                  <Sparkles className="w-3 h-3" />
                  {t(lang, 'متصل به خزانه، پلن سود مرکب، رادار دکس و سپر ضداسکم', 'Live Connected: Vault · Compound Plan · DEX Radar · Anti-Rug')}
                </div>
                <h3 className="font-black text-base sm:text-xl text-main tracking-tight">
                  {t(lang, 'چطور می‌تونم امروز معاملاتت رو دقیق‌تر کنم؟', 'How can I sharpen your trades today?')}
                </h3>
                <p className="text-[11.5px] sm:text-xs text-sub max-w-lg mx-auto leading-relaxed">
                  {t(
                    lang,
                    'می‌تونی سوال بپرسی، اسکرین‌شات چارت بندازی، آدرس قرارداد برای اسکن ضداسکم بفرستی یا از دستورهای سریع (/) استفاده کنی.',
                    'Ask about your portfolio, drop a chart screenshot, paste a token contract for live Anti-Rug scan, or type / for quick commands.'
                  )}
                </p>
              </div>

              {/* Categorized Pro Starter Grid (2x3 full-screen / stacked compact) */}
              <div className={`grid gap-2.5 ${compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'}`}>
                {SLASH_COMMANDS.slice(0, compact ? 4 : 6).map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.cmd}
                      type="button"
                      onClick={() => void sendMessage(isFa ? item.promptFa : item.promptEn)}
                      className="group text-start p-3 rounded-2xl surface-soft hover:border-blue-500/45 hover:bg-blue-500/[0.04] transition-all flex items-start gap-2.5 cursor-pointer"
                    >
                      <div className={`w-8 h-8 rounded-xl grid place-items-center shrink-0 ${item.accent}`}>
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-black text-[11.5px] text-main group-hover:text-blue-600 dark:group-hover:text-sky-400 transition truncate">
                            {isFa ? item.titleFa : item.titleEn}
                          </span>
                          <span dir="ltr" className="font-mono text-[9.5px] font-bold text-dim shrink-0">
                            {item.cmd}
                          </span>
                        </div>
                        <p className="text-[10.5px] text-sub mt-0.5 line-clamp-2 leading-snug">
                          {isFa ? item.descFa : item.descEn}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="max-w-3xl mx-auto space-y-4">
              {messages.map((m, idx) => {
                const isUser = m.role === 'user';
                const fb = feedbackMap[m.id];
                return (
                  <div
                    key={m.id}
                    className={`flex gap-2.5 ${isUser ? 'flex-row-reverse' : 'flex-row'} items-start`}
                  >
                    {/* Avatar */}
                    {isUser ? (
                      <div className="w-8 h-8 rounded-xl bg-blue-600 text-white grid place-items-center shrink-0 shadow-sm mt-0.5">
                        <User className="w-4 h-4" />
                      </div>
                    ) : (
                      <div className="shrink-0 mt-0.5">
                        <DollarinoAiHeroOrb size={32} />
                      </div>
                    )}

                    {/* Bubble + Action Cards */}
                    <div className={`flex-1 min-w-0 flex flex-col ${isUser ? 'items-end' : 'items-start'} space-y-2`}>
                      <div
                        className={`max-w-[94%] sm:max-w-[88%] rounded-2xl px-4 py-3 ${
                          isUser
                            ? 'bg-gradient-to-br from-blue-600 to-blue-700 text-white shadow-sm rounded-te-md'
                            : 'panel border border-[var(--line)] shadow-xs rounded-ts-md'
                        }`}
                      >
                        {m.previewImageUrl && (
                          <img
                            src={m.previewImageUrl}
                            alt="Chart"
                            className="rounded-xl max-h-48 object-contain mb-2.5 border border-white/20"
                          />
                        )}
                        {isUser ? (
                          <p className="text-[12.5px] leading-relaxed whitespace-pre-wrap">{m.content}</p>
                        ) : (
                          <RenderAiMarkdown text={m.content} />
                        )}

                        {/* Message Footer Meta & Quick Actions */}
                        {!isUser ? (
                          <div className="mt-2.5 pt-2 border-t hairline flex flex-wrap items-center justify-between gap-2 text-[10px]">
                            <div className="flex items-center gap-2 text-dim font-bold">
                              <span className="px-1.5 py-0.5 rounded-md surface-soft text-sub">
                                {m.modelLabel || 'Dollarino Quant AI'}
                              </span>
                              <span className="num">{formatTimeShort(m.createdAt, isFa)}</span>
                            </div>

                            <div className="flex items-center gap-1">
                              {m.journalCreatedId && onOpenJournalTab && (
                                <button
                                  type="button"
                                  onClick={onOpenJournalTab}
                                  className="px-2 py-1 rounded-lg bg-amber-500/12 text-amber-700 dark:text-amber-300 font-extrabold inline-flex items-center gap-1 hover:bg-amber-500/20 transition cursor-pointer"
                                >
                                  <BookOpen className="w-3 h-3" />
                                  {t(lang, 'ژورنال', 'Journal')}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleCopy(m.id, m.content)}
                                className="px-2 py-1 rounded-lg surface-soft hover:border-[var(--line-strong)] text-sub hover:text-main font-bold inline-flex items-center gap-1 transition cursor-pointer"
                                title={t(lang, 'کپی پاسخ', 'Copy response')}
                              >
                                {copiedId === m.id ? (
                                  <>
                                    <Check className="w-3 h-3 text-emerald-500" />
                                    <span className="text-emerald-600 dark:text-emerald-400">{t(lang, 'کپی شد', 'Copied')}</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    <span className="hidden sm:inline">{t(lang, 'کپی', 'Copy')}</span>
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                disabled={sending}
                                onClick={() => handleRegenerate(idx)}
                                className="p-1 rounded-lg surface-soft hover:border-[var(--line-strong)] text-sub hover:text-main transition cursor-pointer disabled:opacity-40"
                                title={t(lang, 'تولید مجدد پاسخ', 'Regenerate')}
                              >
                                <RotateCcw className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setFeedbackMap((p) => ({ ...p, [m.id]: 'up' }))}
                                className={`p-1 rounded-lg transition cursor-pointer ${
                                  fb === 'up' ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'surface-soft text-dim hover:text-main'
                                }`}
                                title={t(lang, 'پاسخ مفید بود', 'Helpful')}
                              >
                                <ThumbsUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setFeedbackMap((p) => ({ ...p, [m.id]: 'down' }))}
                                className={`p-1 rounded-lg transition cursor-pointer ${
                                  fb === 'down' ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400' : 'surface-soft text-dim hover:text-main'
                                }`}
                                title={t(lang, 'نیاز به بهبود', 'Needs improvement')}
                              >
                                <ThumbsDown className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="mt-1 text-[9.5px] text-white/75 text-end num">
                            {formatTimeShort(m.createdAt, isFa)}
                          </div>
                        )}
                      </div>

                      {/* Executable Confirmed Action Proposal Cards */}
                      {!isUser && m.actions && m.actions.length > 0 && (
                        <div className="w-full max-w-[94%] sm:max-w-[88%] grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {m.actions.map((act) => {
                            const done = Boolean(executedIds[act.id]);
                            const busy = executingId === act.id;
                            return (
                              <div
                                key={act.id}
                                className="panel rounded-2xl p-3 border border-[var(--line-strong)] flex flex-col justify-between gap-2.5"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="font-black text-[11.5px] text-main">
                                      {isFa ? act.titleFa : act.titleEn}
                                    </div>
                                    <div className="text-[10.5px] text-sub mt-0.5 leading-snug">
                                      {isFa ? act.descriptionFa : act.descriptionEn}
                                    </div>
                                  </div>
                                  <span
                                    className={`text-[9px] font-black px-1.5 py-0.5 rounded-md shrink-0 ${
                                      act.riskLevel === 'high'
                                        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                        : act.riskLevel === 'medium'
                                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    }`}
                                  >
                                    {act.riskLevel.toUpperCase()}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  disabled={done || busy}
                                  onClick={() => void runAction(act)}
                                  className={`w-full py-2 rounded-xl text-[11px] font-black inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                                    done
                                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                      : act.riskLevel === 'high'
                                        ? 'btn-danger'
                                        : 'btn-emerald'
                                  }`}
                                >
                                  {done ? (
                                    <>
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      {t(lang, 'اجرا شد ✓', 'Executed ✓')}
                                    </>
                                  ) : (
                                    <>
                                      <Play className="w-3 h-3" />
                                      {busy
                                        ? t(lang, 'در حال اجرا...', 'Executing...')
                                        : t(lang, 'اجرای امن با تایید من', 'Confirm & Execute')}
                                    </>
                                  )}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Pro Animated Thinking State */}
              {sending && (
                <div className="flex items-start gap-2.5">
                  <DollarinoAiHeroOrb size={32} />
                  <div className="panel border border-blue-500/25 rounded-2xl rounded-ts-md px-4 py-3 space-y-1.5">
                    <div className="flex items-center gap-2 text-xs font-black text-main">
                      <span className="flex gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-bounce" style={{ animationDelay: '0ms' }} />
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-bounce" style={{ animationDelay: '120ms' }} />
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-bounce" style={{ animationDelay: '240ms' }} />
                      </span>
                      <span>
                        {t(lang, 'همکار هوشمند در حال تحلیل خزانه، سود مرکب و رادار زنده...', 'Analyzing live Vault, Compound Plan & DEX Radar...')}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* ==================== PRO MULTILINE COMPOSER + SLASH PALETTE ==================== */}
        <div className="p-3 sm:p-3.5 border-t hairline shrink-0 relative bg-[var(--panel)]/90">
          {/* Slash Commands Popover */}
          {filteredSlashCommands.length > 0 && (
            <div className="absolute bottom-full start-3.5 end-3.5 mb-2 panel-elevated rounded-2xl border border-[var(--line-strong)] shadow-2xl p-2 z-30 max-h-64 overflow-y-auto">
              <div className="px-2.5 py-1 text-[10px] font-black text-dim flex items-center justify-between">
                <span className="inline-flex items-center gap-1">
                  <Compass className="w-3 h-3 text-blue-500" />
                  {t(lang, 'دستورات سریع حرفه‌ای (Slash Commands)', 'Quick Slash Commands')}
                </span>
                <button
                  type="button"
                  onClick={() => setSlashMenuOpen(false)}
                  className="text-dim hover:text-main cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 mt-1">
                {filteredSlashCommands.map((c) => {
                  const Icon = c.icon;
                  return (
                    <button
                      key={c.cmd}
                      type="button"
                      onClick={() => {
                        setSlashMenuOpen(false);
                        void sendMessage(isFa ? c.promptFa : c.promptEn);
                      }}
                      className="flex items-center gap-2.5 p-2 rounded-xl hover:bg-blue-500/10 text-start transition cursor-pointer"
                    >
                      <div className={`w-7 h-7 rounded-lg grid place-items-center shrink-0 ${c.accent}`}>
                        <Icon className="w-3.5 h-3.5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span dir="ltr" className="font-mono text-[11px] font-black text-blue-600 dark:text-sky-400">
                            {c.cmd}
                          </span>
                          <span className="text-[11px] font-extrabold text-main truncate">
                            {isFa ? c.titleFa : c.titleEn}
                          </span>
                        </div>
                        <div className="text-[10px] text-dim truncate">{isFa ? c.descFa : c.descEn}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Composer Card */}
          <div className="rounded-2xl border border-[var(--line-strong)] bg-[var(--surface-soft)] focus-within:border-blue-500/70 focus-within:ring-2 focus-within:ring-blue-500/15 transition-all p-2 space-y-2">
            {pendingImage && (
              <div className="relative inline-block ms-1">
                <img
                  src={pendingImage}
                  alt="Preview"
                  className="h-16 rounded-xl border border-[var(--line-strong)] shadow-sm"
                />
                <button
                  type="button"
                  onClick={() => setPendingImage(null)}
                  className="absolute -top-1.5 -end-1.5 w-5 h-5 rounded-full bg-rose-600 text-white grid place-items-center cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                if (e.target.value === '/') setSlashMenuOpen(true);
                else if (!e.target.value.startsWith('/')) setSlashMenuOpen(false);
              }}
              onPaste={(e) => {
                const imgItem = Array.from(e.clipboardData?.items || []).find((i) => i.type.startsWith('image/'));
                if (imgItem) {
                  const f = imgItem.getAsFile();
                  if (f) void attachImage(f);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage();
                }
                if (e.key === 'Escape') setSlashMenuOpen(false);
              }}
              placeholder={t(
                lang,
                'هر سوالی داری بپرس، / بزن برای دستور سریع، یا آدرس قرارداد/چارت بفرست...',
                'Ask anything, type / for slash commands, or paste a contract / chart screenshot...'
              )}
              className="w-full bg-transparent px-2.5 py-1 text-xs sm:text-[13px] text-main placeholder:text-dim focus:outline-none resize-none max-h-36 leading-relaxed"
            />

            {/* Bottom Composer Toolbar */}
            <div className="flex items-center justify-between gap-2 pt-1 border-t hairline/60">
              <div className="flex items-center gap-1">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    void attachImage(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title={t(lang, 'آپلود تصویر چارت', 'Attach chart image')}
                  className="h-8 px-2.5 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 inline-flex items-center gap-1.5 text-[11px] font-bold text-sub hover:text-main transition cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400" />
                  <span className="hidden sm:inline">{t(lang, 'تصویر چارت', 'Chart')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSlashMenuOpen((v) => !v)}
                  title={t(lang, 'دستورات سریع (/)', 'Slash commands (/)')}
                  className={`h-8 px-2.5 rounded-xl inline-flex items-center gap-1 text-[11px] font-bold transition cursor-pointer ${
                    slashMenuOpen
                      ? 'bg-blue-500/15 text-blue-700 dark:text-sky-300'
                      : 'hover:bg-black/5 dark:hover:bg-white/10 text-sub hover:text-main'
                  }`}
                >
                  <Slash className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{t(lang, 'دستور سریع', 'Commands')}</span>
                </button>
                {compact && (
                  <div className="hidden sm:flex items-center gap-1.5 ps-1.5">
                    <IosSwitch
                      checked={liveContextEnabled}
                      onChange={setLiveContextEnabled}
                      size="sm"
                      accent="emerald"
                      ariaLabel="Live context"
                    />
                    <span className="text-[10px] font-bold text-dim">{t(lang, 'داده زنده', 'Live')}</span>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <span className="hidden md:inline text-[10px] text-dim font-semibold">
                  {t(lang, 'Enter ارسال · Shift+Enter خط جدید', 'Enter to send')}
                </span>
                <button
                  type="button"
                  disabled={sending || (!input.trim() && !pendingImage)}
                  onClick={() => void sendMessage()}
                  className="h-8 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black inline-flex items-center gap-1.5 shadow-sm transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <span>{t(lang, 'ارسال', 'Send')}</span>
                  <Send className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
