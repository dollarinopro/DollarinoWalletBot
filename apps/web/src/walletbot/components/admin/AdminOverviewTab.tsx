import { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Brain,
  CheckCircle2,
  Download,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldOff,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import type { Lang } from '../../i18n';
import { platformApi } from '../../lib/platformApi';

export function AdminOverviewTab({
  lang,
  overview,
  onReload,
  onNotify,
}: {
  lang: Lang;
  overview: {
    metrics: Record<string, number>;
    readiness: Record<string, boolean>;
    aiLearningGlobal?: {
      intelligenceScore: number;
      evolutionCycles: number;
      totalActiveBotHours: number;
      totalMarketScans: number;
      totalTradesLearned: number;
      globalWinRatePct: number;
    };
    recentAuditLogs: Array<{ id: string; actorLabel: string; action: string; targetId: string | null; detailJson: string | null; createdAt: string }>;
  } | null;
  onReload?: () => Promise<void>;
  onNotify?: (msg: string, ok?: boolean) => void;
}) {
  const isFa = lang === 'fa';
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [auditQuery, setAuditQuery] = useState('');
  const [broadcastText, setBroadcastText] = useState('');

  const filteredLogs = useMemo(() => {
    const logs = overview?.recentAuditLogs || [];
    const q = auditQuery.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        l.action.toLowerCase().includes(q) ||
        l.actorLabel.toLowerCase().includes(q) ||
        (l.targetId || '').toLowerCase().includes(q) ||
        (l.detailJson || '').toLowerCase().includes(q)
    );
  }, [overview?.recentAuditLogs, auditQuery]);

  if (!overview) {
    return (
      <div className="tg-card p-6 text-center text-xs text-dim">
        {isFa ? 'در حال بارگذاری آمار سایت...' : 'Loading telemetry...'}
      </div>
    );
  }

  const m = overview.metrics || {};
  const r = overview.readiness || {};
  const ai = overview.aiLearningGlobal;

  const kpis = [
    { label: isFa ? 'کل کاربران' : 'Total Users', val: m.totalUsers ?? 0, icon: Users, color: 'text-blue-500' },
    { label: isFa ? 'اشتراک‌های فعال' : 'Active Subscribers', val: m.activeSubscribers ?? 0, icon: CheckCircle2, color: 'text-emerald-500' },
    { label: isFa ? 'درآمد درگاه ($)' : 'Gateway Revenue', val: `$${(m.totalRevenueUsd ?? 0).toFixed(2)}`, icon: Wallet, color: 'text-amber-500' },
    { label: isFa ? 'ربات‌های فعال (دمو/واقعی)' : 'Active Bots (Demo/Live)', val: `${m.activeDemoRules ?? 0} / ${m.activeLiveRules ?? 0}`, icon: Activity, color: 'text-sky-500' },
    { label: isFa ? 'پوزیشن‌های باز' : 'Open Positions', val: m.openPositions ?? 0, icon: Activity, color: 'text-purple-500' },
    { label: isFa ? 'سفارشات در انتظار شبکه' : 'Watching Orders', val: m.watchingOrdersCount ?? 0, icon: ShieldAlert, color: 'text-rose-500' },
  ];

  const checks = [
    { ok: r.ownerTelegramSecretSet, label: isFa ? 'سکرت آیدی مالک (OWNER_TELEGRAM_ID)' : 'CF Secret OWNER_TELEGRAM_ID' },
    { ok: r.telegramBotConfigured, label: isFa ? 'توکن ربات تلگرام (TELEGRAM_BOT_TOKEN)' : 'Telegram Bot Token' },
    { ok: r.evmGatewayWalletSet, label: isFa ? 'کیف‌پول مقصد EVM مدیر' : 'Admin EVM Receiver Wallet' },
    { ok: r.solanaGatewayWalletSet, label: isFa ? 'کیف‌پول مقصد Solana مدیر' : 'Admin Solana Receiver Wallet' },
    { ok: r.tronGatewayWalletSet, label: isFa ? 'کیف‌پول مقصد TRON مدیر' : 'Admin TRON Receiver Wallet' },
    { ok: r.googleOauthConfigured, label: isFa ? 'تنظیمات Google OAuth' : 'Google OAuth Keys' },
    { ok: r.emailOtpConfigured, label: isFa ? 'سرویس ارسال ایمیل OTP' : 'Email OTP Provider' },
    { ok: r.requireSubscriptionForLiveBots, label: isFa ? 'محدودیت اشتراک ربات واقعی' : 'Live Bot Subscription Gate' },
    { ok: r.d1Bound, label: isFa ? 'دیتابیس Cloudflare D1' : 'Cloudflare D1 Bound' },
  ];

  const runQuickOp = async (id: string, fn: () => Promise<string>) => {
    setBusyAction(id);
    try {
      const msg = await fn();
      onNotify?.(msg, true);
      if (onReload) await onReload();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Operation failed', false);
    } finally {
      setBusyAction(null);
    }
  };

  const exportAuditCsv = () => {
    const rows = [
      ['id', 'action', 'actor', 'targetId', 'details', 'createdAt'],
      ...filteredLogs.map((l) => [l.id, l.action, l.actorLabel, l.targetId || '', (l.detailJson || '').replace(/"/g, "'"), l.createdAt]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${String(c)}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dollarino-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        {kpis.map((k, idx) => {
          const Icon = k.icon;
          return (
            <div key={idx} className="tg-card p-3.5 space-y-1">
              <div className="flex items-center justify-between text-[11px] text-dim font-bold">
                <span>{k.label}</span>
                <Icon className={`w-4 h-4 ${k.color}`} />
              </div>
              <div className="text-xl font-black num">{k.val}</div>
            </div>
          );
        })}
      </div>

      {/* Quick Admin Operations Toolbar */}
      <div className="tg-card p-4 space-y-2.5">
        <div className="text-xs font-black flex items-center justify-between gap-2">
          <span>{isFa ? 'عملیات سریع و اضطراری مدیریت' : 'Quick Admin & Emergency Operations'}</span>
          <span className="text-[10px] text-dim font-normal">
            {isFa ? 'اجرای فوری روی کل پلتفرم' : 'Instant platform-wide triggers'}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              void runQuickOp('kill', async () => {
                const res = await platformApi.admin.globalKillSwitch();
                return isFa
                  ? `توقف اضطراری انجام شد: ${res.pausedRules} ربات در ${res.walletsCount} کیف‌پول متوقف شدند.`
                  : `Global Kill Switch: paused ${res.pausedRules} rules across ${res.walletsCount} wallets.`;
              })
            }
            className="px-3 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-600 dark:text-rose-300 text-[11px] font-black flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ShieldOff className="w-3.5 h-3.5 shrink-0" />
            <span>{isFa ? 'توقف اضطراری کل ربات‌ها' : 'Global Kill Switch'}</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              void runQuickOp('sync', async () => {
                const res = await platformApi.admin.syncTelegramMenu();
                return res.synced
                  ? isFa ? 'منو و دستورات ربات تلگرام همگام‌سازی شد ✓' : 'Telegram bot menu synced ✓'
                  : isFa ? 'توکن تلگرام فعال نیست.' : 'Telegram token not configured.';
              })
            }
            className="px-3 py-2.5 rounded-xl bg-sky-500/15 border border-sky-500/35 text-sky-600 dark:text-sky-300 text-[11px] font-black flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5 shrink-0" />
            <span>{isFa ? 'همگام‌سازی منوی تلگرام' : 'Sync Telegram Menu'}</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              void runQuickOp('digest', async () => {
                const res = await platformApi.admin.triggerTelegram24hDigest();
                return res.sent
                  ? isFa ? `گزارش ۲۴ ساعته ارسال شد (${res.totalTrades} معامله)` : `24h digest sent (${res.totalTrades} trades)`
                  : res.error || (isFa ? 'کانال نتایج تنظیم نشده است.' : 'Results channel not configured.');
              })
            }
            className="px-3 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-600 dark:text-emerald-300 text-[11px] font-black flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <BarChart3 className="w-3.5 h-3.5 shrink-0" />
            <span>{isFa ? 'ارسال گزارش ۲۴ساعته کانال' : 'Send 24h Digest'}</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              void runQuickOp('testcard', async () => {
                const res = await platformApi.admin.testTelegramResultCard({
                  tokenSymbol: 'WIF',
                  chain: 'solana',
                  roiPct: 68.4,
                });
                return isFa
                  ? `کارت تست ارسال شد (کانال: ${res.sentChannel ? '✓' : '✗'} • دایرکت: ${res.sentDmCount})`
                  : `Test card sent (channel=${res.sentChannel}, DMs=${res.sentDmCount})`;
              })
            }
            className="px-3 py-2.5 rounded-xl bg-indigo-500/15 border border-indigo-500/35 text-indigo-600 dark:text-indigo-300 text-[11px] font-black flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5 shrink-0" />
            <span>{isFa ? 'ارسال کارت تست کانال' : 'Send Test Card'}</span>
          </button>
        </div>

        {/* Instant Telegram Broadcast Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!broadcastText.trim()) return;
            void runQuickOp('broadcast', async () => {
              const res = await platformApi.admin.broadcastTelegram(broadcastText.trim());
              setBroadcastText('');
              return isFa
                ? `پیام همگانی ارسال شد: ${res.sent} موفق از ${res.totalTargets} کاربر`
                : `Broadcast sent: ${res.sent}/${res.totalTargets} delivered`;
            });
          }}
          className="pt-2 border-t border-[var(--glass-border)] flex flex-wrap items-center gap-2"
        >
          <input
            type="text"
            value={broadcastText}
            onChange={(e) => setBroadcastText(e.target.value)}
            placeholder={isFa ? 'ارسال اطلاعیه یا سیگنال همگانی به پی‌وی کاربران در تلگرام...' : 'Send quick Telegram broadcast to users...'}
            className="flex-1 min-w-[200px] px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
          />
          <button
            type="submit"
            disabled={busyAction !== null || !broadcastText.trim()}
            className="px-3.5 py-2 rounded-xl bg-[#2AABEE] text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{isFa ? 'ارسال همگانی' : 'Broadcast'}</span>
          </button>
        </form>
      </div>

      {/* Global Self-Improving AI Telemetry Card */}
      {ai && (
        <div className="tg-card p-4 space-y-2.5 border border-violet-500/30 bg-violet-500/5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="text-xs font-black flex items-center gap-2 text-violet-600 dark:text-violet-300">
              <Brain className="w-4 h-4" />
              <span>{isFa ? 'تکامل مستمر هوش مصنوعی مرکزی (پایدار در برابر ریست)' : 'Central Self-Improving AI Brain (Restart-Safe)'}</span>
            </div>
            <span className="px-2.5 py-0.5 rounded-full bg-violet-500/15 text-violet-600 dark:text-violet-300 text-[11px] font-black num">
              IQ {ai.intelligenceScore.toFixed(2)} / 100
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
            <div className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)]">
              <div className="text-dim">{isFa ? 'چرخه‌های یادگیری' : 'Evolution Cycles'}</div>
              <div className="font-black num text-sm">{ai.evolutionCycles}</div>
            </div>
            <div className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)]">
              <div className="text-dim">{isFa ? 'ساعات فعالیت تجمعی' : 'Cumulative Hours'}</div>
              <div className="font-black num text-sm">{ai.totalActiveBotHours}h</div>
            </div>
            <div className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)]">
              <div className="text-dim">{isFa ? 'اسکن‌های بازار' : 'Market Scans'}</div>
              <div className="font-black num text-sm">{ai.totalMarketScans}</div>
            </div>
            <div className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)]">
              <div className="text-dim">{isFa ? 'معاملات آموخته‌شده' : 'Trades Learned'}</div>
              <div className="font-black num text-sm">
                {ai.totalTradesLearned} ({ai.globalWinRatePct}%)
              </div>
            </div>
          </div>
        </div>
      )}

      {/* System Readiness Checklist */}
      <div className="tg-card p-4 space-y-3">
        <div className="text-xs font-black">
          {isFa ? 'وضعیت آماده‌به‌کار بودن زیرساخت سایت' : 'Production Infrastructure Readiness'}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {checks.map((ch, idx) => (
            <div
              key={idx}
              className={`px-3 py-2 rounded-xl border text-[11px] font-bold flex items-center gap-2 ${
                ch.ok
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                  : 'surface-soft border-[var(--glass-border)] text-dim'
              }`}
            >
              {ch.ok ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <XCircle className="w-3.5 h-3.5 shrink-0 opacity-60" />}
              <span className="truncate">{ch.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Audit Logs with Search & CSV Export */}
      <div className="tg-card p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-black">{isFa ? 'آخرین رخدادهای مدیریتی (Audit Log)' : 'Recent Admin Audit Logs'}</div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-dim absolute top-1/2 -translate-y-1/2 start-2.5" />
              <input
                type="text"
                value={auditQuery}
                onChange={(e) => setAuditQuery(e.target.value)}
                placeholder={isFa ? 'فیلتر لاگ...' : 'Filter logs...'}
                className="ps-8 pe-2.5 py-1 rounded-lg surface-soft border border-[var(--glass-border)] text-[11px]"
              />
            </div>
            <button
              type="button"
              onClick={exportAuditCsv}
              className="px-2.5 py-1 rounded-lg surface-soft border border-[var(--glass-border)] text-[11px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3 h-3" />
              <span>CSV</span>
            </button>
          </div>
        </div>
        {filteredLogs.length === 0 ? (
          <p className="text-xs text-dim">{isFa ? 'رویدادی مطابق فیلتر یافت نشد.' : 'No matching audit logs.'}</p>
        ) : (
          <div className="space-y-1.5 max-h-64 overflow-y-auto">
            {filteredLogs.map((log) => (
              <div
                key={log.id}
                className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] flex flex-wrap items-center justify-between gap-2 text-[11px]"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-black text-blue-500">{log.action}</span>
                  <span className="text-sub truncate">({log.actorLabel})</span>
                  {log.detailJson && <span className="text-[10px] text-dim truncate max-w-[260px]">{log.detailJson}</span>}
                </div>
                <span className="text-[10px] text-dim num">{new Date(log.createdAt).toLocaleString()}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
