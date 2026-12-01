import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info' | 'warn';
  title: string;
  message?: string;
  detail?: string;
}

/**
 * Top-anchored Liquid Glass Toast Host (v3.0.0)
 * Always renders at the TOP of the viewport (never bottom!) with crisp Dark/Light contrast.
 */
export function ToastHost({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;

  return (
    <div
      data-testid="toast-host-top"
      className="fixed top-3 sm:top-4 inset-x-3 sm:inset-x-auto sm:start-1/2 sm:-translate-x-1/2 md:start-auto md:translate-x-0 md:end-5 z-[160] flex flex-col gap-2 max-w-md w-auto sm:w-[400px] pointer-events-none"
      style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
    >
      {toasts.map((t) => {
        const palette =
          t.type === 'success'
            ? {
                border: 'border-emerald-500/45',
                accent: 'bg-emerald-500',
                iconWrap: 'bg-emerald-500/15 text-emerald-500 dark:text-emerald-400',
                Icon: CheckCircle2,
              }
            : t.type === 'error'
              ? {
                  border: 'border-rose-500/45',
                  accent: 'bg-rose-500',
                  iconWrap: 'bg-rose-500/15 text-rose-500 dark:text-rose-400',
                  Icon: XCircle,
                }
              : t.type === 'warn'
                ? {
                    border: 'border-amber-500/45',
                    accent: 'bg-amber-500',
                    iconWrap: 'bg-amber-500/15 text-amber-500 dark:text-amber-400',
                    Icon: AlertTriangle,
                  }
                : {
                    border: 'border-blue-500/45',
                    accent: 'bg-blue-500',
                    iconWrap: 'bg-blue-500/15 text-blue-600 dark:text-blue-400',
                    Icon: Info,
                  };

        const Icon = palette.Icon;

        return (
          <div
            key={t.id}
            role="status"
            aria-live="polite"
            className={`pointer-events-auto relative overflow-hidden rounded-2xl border ${palette.border} bg-[var(--bg-surface)]/95 dark:bg-[#0F172A]/95 backdrop-blur-xl px-3.5 py-2.5 shadow-[0_14px_38px_-10px_rgba(15,23,42,0.45)] flex items-start gap-2.5 toast-slide-down`}
          >
            <span className={`absolute top-0 inset-x-0 h-[2.5px] ${palette.accent}`} />
            <span className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${palette.iconWrap}`}>
              <Icon className="w-4 h-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[12.5px] font-black text-[var(--text-primary)] leading-snug">
                {t.title}
              </div>
              {(t.message || t.detail) && (
                <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-relaxed line-clamp-3">
                  {t.message || t.detail}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Close notification"
              className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-muted)] transition shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
