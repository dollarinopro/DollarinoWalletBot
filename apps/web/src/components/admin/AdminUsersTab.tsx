import { useMemo, useState } from 'react';
import {
  Ban,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crown,
  DollarSign,
  Download,
  PauseCircle,
  Search,
  Send,
  Shield,
  Trash2,
  Wallet,
  XCircle,
} from 'lucide-react';
import type { Lang } from '../../i18n';
import { platformApi, type AuthUserProfile, type SubscriptionPlanId } from '../../lib/platformApi';

type UserDetailData = Awaited<ReturnType<typeof platformApi.admin.getUserDetails>>;

export function AdminUsersTab({
  lang,
  users,
  currentUserRole,
  onReload,
  onNotify,
}: {
  lang: Lang;
  users: AuthUserProfile[];
  currentUserRole: string;
  onReload: () => Promise<void>;
  onNotify: (msg: string, ok?: boolean) => void;
}) {
  const isFa = lang === 'fa';
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'subscribed' | 'free' | 'blocked' | 'totp'>('all');
  const [grantPlan, setGrantPlan] = useState<SubscriptionPlanId>('1m');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [dmTargetId, setDmTargetId] = useState<string | null>(null);
  const [dmText, setDmText] = useState('');
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
  const [detailMap, setDetailMap] = useState<Record<string, UserDetailData>>({});
  const [detailLoadingId, setDetailLoadingId] = useState<string | null>(null);
  const [demoBalanceDraft, setDemoBalanceDraft] = useState<Record<string, string>>({});

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (filter === 'subscribed' && !u.activeSubscription) return false;
      if (filter === 'free' && u.activeSubscription) return false;
      if (filter === 'blocked' && !u.isBlocked) return false;
      if (filter === 'totp' && !u.totpEnabled) return false;
      if (!q) return true;
      return (
        (u.email || '').toLowerCase().includes(q) ||
        (u.username || '').toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        (u.telegramUsername || '').toLowerCase().includes(q) ||
        (u.primaryWallet || '').toLowerCase().includes(q)
      );
    });
  }, [users, search, filter]);

  const act = async (id: string, fn: () => Promise<unknown>, okText: string) => {
    setBusyId(id);
    try {
      await fn();
      onNotify(okText, true);
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Action failed', false);
    } finally {
      setBusyId(null);
    }
  };

  const toggleInspect = async (userId: string) => {
    if (expandedUserId === userId) {
      setExpandedUserId(null);
      return;
    }
    setExpandedUserId(userId);
    setDetailLoadingId(userId);
    try {
      const data = await platformApi.admin.getUserDetails(userId);
      setDetailMap((prev) => ({ ...prev, [userId]: data }));
      const primaryBal = data.wallets[0]?.mainWalletBalanceUsd ?? 1000;
      setDemoBalanceDraft((prev) => ({ ...prev, [userId]: String(Math.round(primaryBal)) }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load user details', false);
    } finally {
      setDetailLoadingId(null);
    }
  };

  const exportUsersCsv = () => {
    const rows = [
      ['id', 'displayName', 'role', 'email', 'telegramUsername', 'telegramId', 'primaryWallet', 'plan', 'blocked', 'totpEnabled'],
      ...filtered.map((u) => [
        u.id,
        u.displayName,
        u.role,
        u.email || '',
        u.telegramUsername || '',
        u.telegramId || '',
        u.primaryWallet || '',
        u.activeSubscription?.planId || 'free',
        u.isBlocked ? 'yes' : 'no',
        u.totpEnabled ? 'yes' : 'no',
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, "'")}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dollarino-users-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-3">
      {/* User Segment Summary Pills */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {[
          { id: 'all' as const, label: isFa ? 'کل کاربران' : 'Total Users', count: users.length, cls: 'text-main' },
          { id: 'subscribed' as const, label: isFa ? 'مشترکین PRO' : 'PRO Active', count: users.filter((u) => Boolean(u.activeSubscription)).length, cls: 'text-emerald-500' },
          { id: 'free' as const, label: isFa ? 'کاربران رایگان' : 'Free Tier', count: users.filter((u) => !u.activeSubscription).length, cls: 'text-blue-500' },
          { id: 'totp' as const, label: isFa ? 'دارای 2FA' : '2FA Secured', count: users.filter((u) => u.totpEnabled).length, cls: 'text-amber-500 dark:text-amber-300' },
          { id: 'blocked' as const, label: isFa ? 'مسدودشده' : 'Blocked', count: users.filter((u) => u.isBlocked).length, cls: 'text-rose-500' },
        ].map((st) => (
          <button
            key={st.id}
            type="button"
            onClick={() => setFilter(st.id)}
            className={`tg-card p-2.5 text-start cursor-pointer transition ${
              filter === st.id ? 'border-blue-500/60 bg-blue-500/5' : ''
            }`}
          >
            <div className="text-[10.5px] text-dim font-bold">{st.label}</div>
            <div className={`text-base font-black num ${st.cls}`}>{st.count}</div>
          </button>
        ))}
      </div>

      {/* Search + Filters */}
      <div className="tg-card p-3.5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-dim absolute top-1/2 -translate-y-1/2 start-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isFa ? 'جستجو ایمیل، نام کاربری، تلگرام یا آدرس ولت...' : 'Search email, username, TG, or wallet...'}
            className="w-full ps-9 pe-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
          />
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {[
            { id: 'all' as const, fa: 'همه', en: 'All' },
            { id: 'subscribed' as const, fa: 'اشتراک‌دار', en: 'Pro' },
            { id: 'free' as const, fa: 'رایگان', en: 'Free' },
            { id: 'totp' as const, fa: '2FA فعال', en: '2FA' },
            { id: 'blocked' as const, fa: 'مسدود', en: 'Blocked' },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-black cursor-pointer ${
                filter === f.id ? 'bg-blue-500 text-white' : 'surface-soft text-sub'
              }`}
            >
              {isFa ? f.fa : f.en}
            </button>
          ))}
          <button
            type="button"
            onClick={exportUsersCsv}
            className="px-2.5 py-1.5 rounded-lg surface-soft border border-[var(--glass-border)] text-[11px] font-black flex items-center gap-1 cursor-pointer"
          >
            <Download className="w-3 h-3" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* Grant Plan Selector */}
      <div className="flex items-center justify-between px-1 text-xs">
        <span className="text-dim font-bold">
          {isFa ? `تعداد کاربران یافت‌شده: ${filtered.length}` : `Found ${filtered.length} users`}
        </span>
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-dim">{isFa ? 'پلن اعطای هدیه:' : 'Grant Plan:'}</span>
          <select
            value={grantPlan}
            onChange={(e) => setGrantPlan(e.target.value as SubscriptionPlanId)}
            className="px-2.5 py-1 rounded-lg surface-soft border border-[var(--glass-border)] text-xs font-bold"
          >
            <option value="1m">1M ($10)</option>
            <option value="3m">3M ($25)</option>
            <option value="6m">6M ($45)</option>
            <option value="1y">1Y ($80)</option>
          </select>
        </div>
      </div>

      {/* Users List */}
      <div className="space-y-2.5">
        {filtered.map((u) => {
          const busy = busyId === u.id;
          const isExpanded = expandedUserId === u.id;
          const details = detailMap[u.id];
          return (
            <div key={u.id} className="tg-card p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-black">{u.displayName}</span>
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-500 uppercase">
                      {u.role}
                    </span>
                    {u.activeSubscription ? (
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        {u.activeSubscription.planId.toUpperCase()} ({new Date(u.activeSubscription.expiresAt).toLocaleDateString()})
                      </span>
                    ) : (
                      <span className="text-[10px] px-2 py-0.5 rounded-full surface-soft text-dim">
                        {isFa ? 'رایگان' : 'Free'}
                      </span>
                    )}
                    {u.totpEnabled && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-500/15 text-purple-500">
                        2FA
                      </span>
                    )}
                    {u.isBlocked && (
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-500">
                        {isFa ? 'مسدود' : 'BLOCKED'}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-dim flex flex-wrap gap-x-3 gap-y-0.5">
                    {u.email && <span dir="ltr">{u.email}</span>}
                    {u.telegramUsername && <span dir="ltr">@{u.telegramUsername}</span>}
                    {u.primaryWallet && (
                      <span className="num" dir="ltr">
                        {u.primaryWallet.slice(0, 8)}...{u.primaryWallet.slice(-4)}
                      </span>
                    )}
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => void toggleInspect(u.id)}
                    className="px-2.5 py-1.5 rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 text-[11px] font-black flex items-center gap-1 cursor-pointer"
                  >
                    <Wallet className="w-3 h-3" />
                    <span>{isFa ? 'جزئیات ولت و AI' : 'Inspect'}</span>
                    {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void act(
                        u.id,
                        () => platformApi.admin.grantUserSub(u.id, grantPlan),
                        isFa ? `اشتراک ${grantPlan} فعال شد` : `Granted ${grantPlan}`
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 text-[11px] font-black flex items-center gap-1 cursor-pointer"
                  >
                    <Crown className="w-3 h-3" />
                    <span>{isFa ? 'اعطای اشتراک' : 'Grant Pro'}</span>
                  </button>

                  {u.activeSubscription && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void act(
                          u.id,
                          () => platformApi.admin.revokeUserSub(u.id),
                          isFa ? 'اشتراک لغو شد' : 'Subscription revoked'
                        )
                      }
                      className="px-2.5 py-1.5 rounded-lg surface-soft text-rose-500 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <XCircle className="w-3 h-3" />
                      <span>{isFa ? 'لغو اشتراک' : 'Revoke'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void act(
                        u.id,
                        () => platformApi.admin.pauseUserBots(u.id),
                        isFa ? 'ربات‌های کاربر متوقف شدند' : 'User bots paused'
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg surface-soft border border-[var(--glass-border)] text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <PauseCircle className="w-3 h-3 text-amber-500" />
                    <span>{isFa ? 'توقف ربات‌ها' : 'Pause Bots'}</span>
                  </button>

                  {u.telegramId && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setDmTargetId(dmTargetId === u.id ? null : u.id);
                        setDmText('');
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-sky-500/15 border border-sky-500/35 text-sky-600 dark:text-sky-300 text-[11px] font-black flex items-center gap-1 cursor-pointer"
                    >
                      <Send className="w-3 h-3" />
                      <span>{isFa ? 'پیام تلگرام' : 'DM'}</span>
                    </button>
                  )}

                  {u.role !== 'owner' && (
                    <>
                      {currentUserRole === 'owner' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void act(
                              u.id,
                              () => platformApi.admin.updateUser(u.id, { role: u.role === 'admin' ? 'user' : 'admin' }),
                              isFa ? 'نقش کاربر تغییر کرد' : 'Role updated'
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg surface-soft border border-[var(--glass-border)] text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Shield className="w-3 h-3 text-blue-500" />
                          <span>{u.role === 'admin' ? (isFa ? 'عزل ادمین' : 'Demote') : isFa ? 'ادمین شود' : 'Make Admin'}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void act(
                            u.id,
                            () => platformApi.admin.updateUser(u.id, { isBlocked: !u.isBlocked }),
                            u.isBlocked ? (isFa ? 'رفع مسدودیت انجام شد' : 'Unblocked') : isFa ? 'کاربر مسدود شد' : 'Blocked'
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg surface-soft border border-[var(--glass-border)] text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Ban className="w-3 h-3 text-amber-500" />
                        <span>{u.isBlocked ? (isFa ? 'رفع مسدودیت' : 'Unblock') : isFa ? 'مسدود' : 'Block'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void act(
                            u.id,
                            () => platformApi.admin.deleteUser(u.id),
                            isFa ? 'کاربر حذف شد' : 'User deleted'
                          )
                        }
                        className="p-1.5 rounded-lg bg-rose-500/10 text-rose-500 cursor-pointer"
                        title={isFa ? 'حذف کاربر' : 'Delete User'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Expandable User Inspector Panel */}
              {isExpanded && (
                <div className="pt-2.5 border-t border-[var(--glass-border)] space-y-2.5">
                  {detailLoadingId === u.id ? (
                    <div className="text-[11px] text-dim">{isFa ? 'در حال دریافت جزئیات...' : 'Loading inspector...'}</div>
                  ) : details ? (
                    <>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {details.wallets.map((w) => (
                          <div key={w.walletAddress} className="p-2.5 rounded-xl surface-soft border border-[var(--glass-border)] text-[11px] space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-black num truncate" dir="ltr">{w.walletAddress}</span>
                              <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${w.executionMode === 'live' ? 'bg-emerald-500/15 text-emerald-500' : 'bg-amber-500/15 text-amber-500'}`}>
                                {w.executionMode}
                              </span>
                            </div>
                            <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                              <div>{isFa ? 'اصلی:' : 'Main:'} <strong className="num">${w.mainWalletBalanceUsd.toFixed(2)}</strong></div>
                              <div>{isFa ? 'کپی:' : 'Copy:'} <strong className="num">${w.copyVaultBalanceUsd.toFixed(2)}</strong></div>
                              <div>{isFa ? 'رادار:' : 'Radar:'} <strong className="num">${w.radarVaultBalanceUsd.toFixed(2)}</strong></div>
                            </div>
                            <div className="text-[10px] text-dim">
                              {isFa
                                ? `ربات فعال: ${w.activeRulesCount}/${w.totalRulesCount} • پوزیشن باز: ${w.openPositionsCount} • بسته: ${w.closedPositionsCount}`
                                : `Bots: ${w.activeRulesCount}/${w.totalRulesCount} • Open: ${w.openPositionsCount} • Closed: ${w.closedPositionsCount}`}
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* Adjust Demo Balance + Isolated AI Memory Controls */}
                      <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl surface-soft border border-[var(--glass-border)]">
                        <div className="flex items-center gap-2">
                          <DollarSign className="w-3.5 h-3.5 text-emerald-500" />
                          <span className="text-[11px] font-bold">{isFa ? 'موجودی دمو ($):' : 'Demo Balance ($):'}</span>
                          <input
                            type="number"
                            value={demoBalanceDraft[u.id] ?? '1000'}
                            onChange={(e) => setDemoBalanceDraft((prev) => ({ ...prev, [u.id]: e.target.value }))}
                            className="w-24 px-2 py-1 rounded-lg surface-soft border border-[var(--glass-border)] text-xs num"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              void act(
                                u.id,
                                async () => {
                                  await platformApi.admin.adjustUserDemoBalance(u.id, {
                                    mainWalletBalanceUsd: Number(demoBalanceDraft[u.id] ?? 1000),
                                  });
                                  const refreshed = await platformApi.admin.getUserDetails(u.id);
                                  setDetailMap((prev) => ({ ...prev, [u.id]: refreshed }));
                                },
                                isFa ? 'موجودی دمو کاربر بروزرسانی شد ✓' : 'Demo balance updated ✓'
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-black cursor-pointer"
                          >
                            {isFa ? 'ذخیره' : 'Set'}
                          </button>
                        </div>

                        <div className="flex items-center gap-2 text-[11px]">
                          <Brain className="w-3.5 h-3.5 text-violet-500" />
                          <span className="text-dim">
                            {isFa
                              ? `حافظه ایزوله AI: ${details.aiMemory.userMemory?.interactionCount ?? 0} تعامل (${(details.aiMemory.userMemory?.factsFa?.length ?? 0)} نکته یادگرفته)`
                              : `Isolated AI: ${details.aiMemory.userMemory?.interactionCount ?? 0} chats (${(details.aiMemory.userMemory?.factsEn?.length ?? 0)} learned)`}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              void act(
                                u.id,
                                async () => {
                                  await platformApi.admin.clearUserAiMemory(u.id);
                                  const refreshed = await platformApi.admin.getUserDetails(u.id);
                                  setDetailMap((prev) => ({ ...prev, [u.id]: refreshed }));
                                },
                                isFa ? 'حافظه AI کاربر ریست شد' : 'User AI memory cleared'
                              )
                            }
                            className="px-2 py-1 rounded-lg bg-violet-500/15 text-violet-600 dark:text-violet-300 text-[10px] font-black cursor-pointer"
                          >
                            {isFa ? 'ریست حافظه AI' : 'Reset AI'}
                          </button>
                        </div>
                      </div>
                    </>
                  ) : null}
                </div>
              )}

              {dmTargetId === u.id && u.telegramId && (
                <div className="pt-2 border-t border-[var(--glass-border)] flex items-center gap-2">
                  <input
                    type="text"
                    value={dmText}
                    onChange={(e) => setDmText(e.target.value)}
                    placeholder={isFa ? `پیام مستقیم به تلگرام ${u.telegramId}...` : `Direct Telegram DM to ${u.telegramId}...`}
                    className="flex-1 px-3 py-1.5 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
                  />
                  <button
                    type="button"
                    disabled={busy || !dmText.trim()}
                    onClick={() =>
                      void act(
                        u.id,
                        async () => {
                          await platformApi.admin.sendUserTelegramDm(u.id, dmText.trim());
                          setDmTargetId(null);
                          setDmText('');
                        },
                        isFa ? 'پیام تلگرام ارسال شد ✓' : 'Telegram DM sent ✓'
                      )
                    }
                    className="px-3 py-1.5 rounded-xl bg-sky-600 text-white text-xs font-black cursor-pointer"
                  >
                    {isFa ? 'ارسال' : 'Send'}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
