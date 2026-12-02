import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'خطای غیرمنتظره در نمایش برنامه رخ داد.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[Dollarino UI Error]', error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        dir="rtl"
        className="min-h-screen bg-[#070B14] text-white flex items-center justify-center p-6"
      >
        <div className="max-w-md w-full rounded-3xl border border-white/15 bg-white/[0.04] backdrop-blur-xl p-6 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-500/15 border border-rose-400/30 flex items-center justify-center text-rose-300 font-bold text-xl">
            !
          </div>
          <h1 className="text-lg font-bold">خطای غیرمنتظره در رابط کاربری</h1>
          <p className="text-xs text-slate-300 leading-relaxed">
            صفحه با یک خطای موقت مواجه شد. دارایی‌ها و اطلاعات ذخیره شده شما در امان هستند.
          </p>
          {this.state.message && (
            <div
              dir="ltr"
              className="rounded-xl bg-black/40 border border-white/10 p-2.5 text-[11px] font-mono text-rose-200 break-words"
            >
              {this.state.message}
            </div>
          )}
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs transition"
            >
              بارگذاری مجدد
            </button>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
              }}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs transition"
            >
              تلاش دوباره
            </button>
          </div>
        </div>
      </div>
    );
  }
}
