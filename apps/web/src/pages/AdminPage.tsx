import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Cpu,
  KeyRound,
  RefreshCw,
  Shield,
  Users,
  Wallet,
} from 'lucide-react';
import type { Lang } from '../i18n';
import {
  platformApi,
  type AuthUserProfile,
  type FeatureDocItem,
  type GatewayPaymentOrder,
  type SubscriptionPlanItem,
} from '../lib/platformApi';
import { AdminOverviewTab } from '../components/admin/AdminOverviewTab';
import { AdminUsersTab } from '../components/admin/AdminUsersTab';
import { AdminGatewayTab } from '../components/admin/AdminGatewayTab';
import { AdminProvidersTab } from '../components/admin/AdminProvidersTab';
import { AdminAiMonitorTab } from '../components/admin/AdminAiMonitorTab';
import { AdminSiteDocsTab } from '../components/admin/AdminSiteDocsTab';

type AdminTabId = 'overview' | 'users' | 'gateway' | 'providers' | 'ai_monitor' | 'site_docs';

export function AdminPage({
  lang,
  currentUser,
  onBack,
  onRequireReauth,
}: {
  lang: Lang;
  currentUser: AuthUserProfile;
  onBack: () => void;
  onRequireReauth?: () => void;
}) {
  const isFa = lang === 'fa';
  const [tab, setTab] = useState<AdminTabId>('overview');
  const [loading, setLoading] = useState(true);
  const [authBlockedMsg, setAuthBlockedMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);

  const [overview, setOverview] = useState<any>(null);
  const [users, setUsers] = useState<AuthUserProfile[]>([]);
  const [settings, setSettings] = useState<any>(null);
  const [plans, setPlans] = useState<SubscriptionPlanItem[]>([]);
  const [promos, setPromos] = useState<any[]>([]);
  const [orders, setOrders] = useState<GatewayPaymentOrder[]>([]);
  const [docs, setDocs] = useState<FeatureDocItem[]>([]);

  const notify = useCallback((text: string, ok = true) => {
    setToast({ text, ok });
    window.setTimeout(() => setToast(null), 4000);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setAuthBlockedMsg(null);
    const results = await Promise.allSettled([
      platformApi.admin.getOverview().then((ov) => setOverview(ov)),
      platformApi.admin.getUsers().then((us) => setUsers(us.users || [])),
      platformApi.admin.getSettings().then((st) => {
        setSettings(st.settings);
        setPlans(st.plans || []);
      }),
      platformApi.admin.getPromos().then((pr) => setPromos(pr.promos || [])),
      platformApi.admin.getGatewayOrders().then((ord) => setOrders(ord.orders || [])),
      platformApi.admin.getDocs().then((dc) => setDocs(dc.docs || [])),
    ]);
    for (const r of results) {
      if (r.status === 'rejected') {
        const err: any = r.reason;
        const msg = err instanceof Error ? err.message : 'Admin load error';
        if (err?.status === 401 || err?.status === 403) {
          setAuthBlockedMsg(msg);
        }
        notify(msg, false);
        break;
      }
    }
    setLoading(false);
  }, [notify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const TABS: Array<{ id: AdminTabId; fa: string; en: string; icon: typeof Activity }> = [
    { id: 'overview', fa: 'نمای کلی', en: 'Overview', icon: Activity },
    { id: 'users', fa: 'کاربران و ربات‌ها', en: 'Users & Bots', icon: Users },
    { id: 'gateway', fa: 'درگاه ولت و پلن‌ها', en: 'Gateway & Plans', icon: Wallet },
    { id: 'providers', fa: 'ورود، تلگرام و API', en: 'Auth & Bots', icon: KeyRound },
    { id: 'ai_monitor', fa: 'ربات‌ها، AI و سپر زنده', en: 'Bots, AI & Shield', icon: Cpu },
    { id: 'site_docs', fa: 'سایت، مستندات و بکاپ', en: 'Site & Docs', icon: BookOpen },
  ];

  return (
    <div dir={isFa ? 'rtl' : 'ltr'} className="min-h-screen w-full app-shell text-main pb-16">
      <header
        className="sticky top-0 z-40 border-b border-[var(--glass-border)] shadow-sm"
        style={{ background: 'var(--bg)' }}
      >
        <div className="max-w-6xl mx-auto px-3 sm:px-6 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="w-9 h-9 rounded-xl surface-soft border border-[var(--glass-border)] grid place-items-center text-sub hover:text-main cursor-pointer shrink-0"
              title={isFa ? 'بازگشت به کیف‌پول' : 'Back to App'}
            >
              {isFa ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
            </button>
            <span className="w-9 h-9 rounded-xl bg-blue-500/15 border border-blue-500/30 grid place-items-center text-blue-500 shrink-0">
              <Shield className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-black truncate">
                {isFa ? 'پنل مدیریت جامع دلارینو ولت' : 'Dollarino Wallet Admin Center'}
              </h1>
              <p className="text-[10px] text-dim truncate">
                {currentUser.displayName} ({currentUser.role.toUpperCase()})
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadAll()}
            className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{isFa ? 'بروزرسانی' : 'Refresh'}</span>
          </button>
        </div>

        {/* 5 Clean Navigation Tabs */}
        <div className="max-w-6xl mx-auto px-3 sm:px-6 pb-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {TABS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 whitespace-nowrap border transition cursor-pointer ${
                  active
                    ? 'bg-blue-500 text-white border-blue-500 shadow-sm'
                    : 'surface-soft border-[var(--glass-border)] text-sub hover:text-main'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{isFa ? item.fa : item.en}</span>
              </button>
            );
          })}
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-3 sm:px-6 pt-5 space-y-4">
        {toast && (
          <div
            className={`p-3 rounded-xl text-xs font-black border ${
              toast.ok
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                : 'bg-rose-500/15 border-rose-500/40 text-rose-600 dark:text-rose-300'
            }`}
          >
            {toast.text}
          </div>
        )}

        {authBlockedMsg && (
          <div className="panel rounded-2xl p-5 border-rose-500/40 bg-rose-500/10 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-sm font-black text-rose-500">{authBlockedMsg}</div>
              <p className="text-xs text-sub">
                {isFa
                  ? 'نشست احراز هویت مدیر در مرورگر منقضی یا مسدود شده است. روی دکمه روبه‌رو کلیک کنید و دوباره وارد شوید.'
                  : 'Admin session token is missing or expired. Click below to sign in again.'}
              </p>
            </div>
            {onRequireReauth && (
              <button
                type="button"
                onClick={onRequireReauth}
                className="btn-cobalt px-4 py-2.5 rounded-xl text-xs font-black cursor-pointer"
              >
                {isFa ? 'ورود مجدد به حساب مدیر' : 'Sign In Again'}
              </button>
            )}
          </div>
        )}

        {tab === 'overview' && (
          <AdminOverviewTab lang={lang} overview={overview} onReload={loadAll} onNotify={notify} />
        )}
        {tab === 'users' && (
          <AdminUsersTab
            lang={lang}
            users={users}
            currentUserRole={currentUser.role}
            onReload={loadAll}
            onNotify={notify}
          />
        )}
        {tab === 'gateway' && (
          <AdminGatewayTab
            lang={lang}
            settings={settings}
            plans={plans}
            promos={promos}
            orders={orders}
            onReload={loadAll}
            onNotify={notify}
          />
        )}
        {tab === 'providers' && (
          <AdminProvidersTab lang={lang} settings={settings} onReload={loadAll} onNotify={notify} />
        )}
        {tab === 'ai_monitor' && <AdminAiMonitorTab lang={lang} onNotify={notify} />}
        {tab === 'site_docs' && (
          <AdminSiteDocsTab
            lang={lang}
            settings={settings}
            docs={docs}
            onReload={loadAll}
            onNotify={notify}
          />
        )}
      </main>
    </div>
  );
}
