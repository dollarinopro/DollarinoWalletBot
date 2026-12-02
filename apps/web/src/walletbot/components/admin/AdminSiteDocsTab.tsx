import { useState } from 'react';
import { BookOpen, Download, Lock, Plus, Save, Trash2, Upload } from 'lucide-react';
import type { Lang } from '../../i18n';
import { platformApi, type FeatureDocItem } from '../../lib/platformApi';

export function AdminSiteDocsTab({
  lang,
  settings,
  docs,
  onReload,
  onNotify,
}: {
  lang: Lang;
  settings: any;
  docs: FeatureDocItem[];
  onReload: () => Promise<void>;
  onNotify: (msg: string, ok?: boolean) => void;
}) {
  const isFa = lang === 'fa';
  const [siteLockEnabled, setSiteLockEnabled] = useState<boolean>(Boolean(settings?.siteLockEnabled));
  const [allowLiveTrading, setAllowLiveTrading] = useState<boolean>(settings?.allowLiveTrading !== false);
  const [maintenanceMessageFa, setMaintenanceMessageFa] = useState<string>(settings?.maintenanceMessageFa || '');
  const [maintenanceMessageEn, setMaintenanceMessageEn] = useState<string>(settings?.maintenanceMessageEn || '');
  const [saving, setSaving] = useState(false);

  // Add/Edit Feature Doc form (updates Landing Page dynamically!)
  const [docForm, setDocForm] = useState<Partial<FeatureDocItem>>({
    category: 'wallet',
    version: 'v3.1.0',
    titleFa: '',
    titleEn: '',
    summaryFa: '',
    summaryEn: '',
    detailsFa: '',
    detailsEn: '',
    badge: 'NEW',
    icon: 'sparkles',
    sortOrder: docs.length + 1,
    isPublished: true,
  });

  const handleSaveSiteControls = async () => {
    setSaving(true);
    try {
      await platformApi.admin.updateSettings({
        siteLockEnabled,
        allowLiveTrading,
        maintenanceMessageFa,
        maintenanceMessageEn,
      });
      onNotify(isFa ? 'تنظیمات کنترل سایت ذخیره شد.' : 'Site controls updated.', true);
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Save failed', false);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await platformApi.admin.saveDoc(docForm);
      setDocForm({
        category: 'wallet',
        version: 'v3.1.0',
        titleFa: '',
        titleEn: '',
        summaryFa: '',
        summaryEn: '',
        detailsFa: '',
        detailsEn: '',
        badge: 'NEW',
        icon: 'sparkles',
        sortOrder: docs.length + 2,
        isPublished: true,
      });
      onNotify(isFa ? 'مستند ویژگی در صفحه لندینگ ثبت شد.' : 'Feature doc saved to Landing Page.', true);
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Doc save failed', false);
    }
  };

  const handleExportBackup = async () => {
    try {
      const res = await platformApi.admin.exportBackup();
      const blob = new Blob([JSON.stringify(res, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dollarino-platform-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify(isFa ? 'فایل بکاپ دانلود شد.' : 'Backup exported.', true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Export failed', false);
    }
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const raw = JSON.parse(await file.text()) as { platformState?: unknown };
      await platformApi.admin.restoreBackup(raw.platformState || raw);
      onNotify(isFa ? 'بازیابی دیتابیس با موفقیت انجام شد.' : 'Database restored.', true);
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Restore failed', false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. Site Lock & Global Live Switch */}
      <div className="tg-card p-4 space-y-3">
        <div className="text-xs font-black flex items-center gap-2">
          <Lock className="w-4 h-4 text-amber-500" />
          <span>{isFa ? 'کنترل سراسری سایت و حالت تعمیر' : 'Global Site Controls & Maintenance Mode'}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="px-3 py-2.5 rounded-xl surface-soft border border-[var(--glass-border)] flex items-center justify-between text-xs font-bold cursor-pointer">
            <span>{isFa ? 'قفل موقت سایت (بنر تعمیر)' : 'Maintenance Banner Lock'}</span>
            <input
              type="checkbox"
              checked={siteLockEnabled}
              onChange={(e) => setSiteLockEnabled(e.target.checked)}
              className="w-4 h-4 accent-amber-500"
            />
          </label>
          <label className="px-3 py-2.5 rounded-xl surface-soft border border-[var(--glass-border)] flex items-center justify-between text-xs font-bold cursor-pointer">
            <span>{isFa ? 'اجازه سراسری معاملات واقعی (LIVE)' : 'Allow Live Trading Globally'}</span>
            <input
              type="checkbox"
              checked={allowLiveTrading}
              onChange={(e) => setAllowLiveTrading(e.target.checked)}
              className="w-4 h-4 accent-emerald-500"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input
            type="text"
            value={maintenanceMessageFa}
            onChange={(e) => setMaintenanceMessageFa(e.target.value)}
            placeholder="پیام فارسی حالت تعمیر..."
            className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
          />
          <input
            type="text"
            value={maintenanceMessageEn}
            onChange={(e) => setMaintenanceMessageEn(e.target.value)}
            placeholder="English maintenance message..."
            dir="ltr"
            className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs"
          />
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={handleSaveSiteControls}
          className="btn-tg px-4 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{isFa ? 'ذخیره وضعیت سایت' : 'Save Site Controls'}</span>
        </button>
      </div>

      {/* 2. Living Feature Documentation Manager */}
      <div className="tg-card p-4 space-y-3">
        <div>
          <h3 className="text-xs font-black flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-blue-500" />
            <span>{isFa ? 'مدیریت مستندات امکانات در صفحه لندینگ (برای آپدیت‌های آینده)' : 'Landing Page Living Feature Docs Manager'}</span>
          </h3>
          <p className="text-[11px] text-dim">
            {isFa
              ? 'هر ویژگی جدیدی که در آینده اضافه شد از اینجا ثبت کنید تا مستقیماً روی صفحه معرفی سایت نمایش داده شود.'
              : 'Add or edit feature documentation cards shown dynamically on the public Landing Page.'}
          </p>
        </div>

        <form onSubmit={handleSaveDoc} className="surface-soft rounded-xl p-3 border border-[var(--glass-border)] space-y-2">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <select
              value={docForm.category}
              onChange={(e) => setDocForm((p) => ({ ...p, category: e.target.value as any }))}
              className="px-2.5 py-2 rounded-lg surface-soft border border-[var(--glass-border)] text-xs font-bold"
            >
              <option value="wallet">Wallet & Vaults</option>
              <option value="copy_trade">Copy Trade</option>
              <option value="radar">DEX Radar</option>
              <option value="compound">Compound</option>
              <option value="security">Security</option>
              <option value="ai">AI Coworker</option>
              <option value="auth_subs">Auth & Subs</option>
            </select>
            <input
              type="text"
              value={docForm.version || ''}
              onChange={(e) => setDocForm((p) => ({ ...p, version: e.target.value }))}
              placeholder="v3.2.0"
              dir="ltr"
              className="px-2.5 py-2 rounded-lg surface-soft border border-[var(--glass-border)] text-xs"
            />
            <input
              type="text"
              value={docForm.badge || ''}
              onChange={(e) => setDocForm((p) => ({ ...p, badge: e.target.value }))}
              placeholder="Badge (e.g. NEW)"
              dir="ltr"
              className="px-2.5 py-2 rounded-lg surface-soft border border-[var(--glass-border)] text-xs"
            />
            <input
              type="number"
              value={docForm.sortOrder ?? 10}
              onChange={(e) => setDocForm((p) => ({ ...p, sortOrder: Number(e.target.value) }))}
              placeholder="Order"
              className="px-2.5 py-2 rounded-lg surface-soft border border-[var(--glass-border)] text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={docForm.titleFa || ''}
              onChange={(e) => setDocForm((p) => ({ ...p, titleFa: e.target.value }))}
              placeholder="عنوان فارسی ویژگی..."
              className="px-2.5 py-2 rounded-lg surface-soft border border-[var(--glass-border)] text-xs"
              required
            />
            <input
              type="text"
              value={docForm.titleEn || ''}
              onChange={(e) => setDocForm((p) => ({ ...p, titleEn: e.target.value }))}
              placeholder="English Feature Title..."
              dir="ltr"
              className="px-2.5 py-2 rounded-lg surface-soft border border-[var(--glass-border)] text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={docForm.summaryFa || ''}
              onChange={(e) => setDocForm((p) => ({ ...p, summaryFa: e.target.value }))}
              placeholder="خلاصه کوتاه فارسی..."
              className="px-2.5 py-2 rounded-lg surface-soft border border-[var(--glass-border)] text-xs"
            />
            <input
              type="text"
              value={docForm.summaryEn || ''}
              onChange={(e) => setDocForm((p) => ({ ...p, summaryEn: e.target.value }))}
              placeholder="Short English summary..."
              dir="ltr"
              className="px-2.5 py-2 rounded-lg surface-soft border border-[var(--glass-border)] text-xs"
            />
          </div>

          <button type="submit" className="px-4 py-2 rounded-xl btn-tg text-xs font-black flex items-center gap-1.5 cursor-pointer">
            <Plus className="w-3.5 h-3.5" />
            <span>{docForm.id ? (isFa ? 'بروزرسانی مستند' : 'Update Doc') : isFa ? 'افزودن به صفحه لندینگ' : 'Publish to Landing'}</span>
          </button>
        </form>

        <div className="space-y-1.5 max-h-60 overflow-y-auto">
          {docs.map((d) => (
            <div
              key={d.id}
              className="px-3 py-2 rounded-xl surface-soft border border-[var(--glass-border)] flex items-center justify-between gap-2 text-xs"
            >
              <div className="min-w-0">
                <span className="font-black">{isFa ? d.titleFa : d.titleEn}</span>{' '}
                <span className="text-[10px] text-dim num">({d.version})</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setDocForm(d)}
                  className="px-2 py-1 rounded-lg surface-soft border border-[var(--glass-border)] text-[10px] font-bold cursor-pointer"
                >
                  {isFa ? 'ویرایش' : 'Edit'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void platformApi.admin
                      .deleteDoc(d.id)
                      .then(() => {
                        onNotify(isFa ? 'حذف شد' : 'Deleted', true);
                        return onReload();
                      })
                  }
                  className="p-1.5 rounded-lg text-rose-500 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 3. Database Backup / Restore & Audit Housekeeping */}
      <div className="tg-card p-4 flex flex-wrap items-center justify-between gap-2.5">
        <div className="text-xs font-black">{isFa ? 'بکاپ، بازیابی و پاکسازی دیتابیس' : 'Database Backup, Restore & Cleanup'}</div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportBackup}
            className="px-3.5 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs font-black flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-blue-500" />
            <span>{isFa ? 'دانلود بکاپ JSON' : 'Export JSON'}</span>
          </button>

          <label className="px-3.5 py-2 rounded-xl surface-soft border border-[var(--glass-border)] text-xs font-black flex items-center gap-1.5 cursor-pointer">
            <Upload className="w-3.5 h-3.5 text-emerald-500" />
            <span>{isFa ? 'بازیابی بکاپ' : 'Restore JSON'}</span>
            <input type="file" accept=".json" onChange={handleImportBackup} className="hidden" />
          </label>

          <button
            type="button"
            onClick={() =>
              void platformApi.admin
                .pruneAuditLogs()
                .then((r) => {
                  onNotify(isFa ? `${r.removed} لاگ قدیمی پاکسازی شد` : `Pruned ${r.removed} logs`, true);
                  return onReload();
                })
            }
            className="px-3.5 py-2 rounded-xl bg-rose-500/10 text-rose-500 text-xs font-black cursor-pointer"
          >
            {isFa ? 'پاکسازی لاگ‌های قدیمی' : 'Prune Old Logs'}
          </button>
        </div>
      </div>
    </div>
  );
}
