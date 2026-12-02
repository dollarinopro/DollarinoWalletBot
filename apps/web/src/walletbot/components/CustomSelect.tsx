import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface CustomSelectOption<T extends string | number = string> {
  value: T;
  label: string;
  description?: string;
}

export function CustomSelect<T extends string | number = string>({
  value,
  options,
  onChange,
  ariaLabel,
  placeholder,
  size = 'md',
  className = '',
  fullWidth = false,
  disabled = false,
}: {
  value: T;
  options: Array<CustomSelectOption<T>>;
  onChange: (next: T) => void;
  ariaLabel?: string;
  placeholder?: string;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
  fullWidth?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number; openUp: boolean; isRtl: boolean }>({
    top: 0,
    left: 0,
    width: 180,
    openUp: false,
    isRtl: true,
  });

  const selected = options.find((o) => String(o.value) === String(value));

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const isRtl =
      (typeof document !== 'undefined' &&
        (el.closest('[dir]')?.getAttribute('dir') === 'rtl' || document.documentElement.dir === 'rtl')) ||
      false;
    const estHeight = Math.min(280, options.length * 42 + 16);
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < estHeight && rect.top > estHeight;
    const menuWidth = Math.max(rect.width, 176);
    const rawLeft = isRtl ? rect.right - menuWidth : rect.left;
    const clampedLeft = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rawLeft));
    setCoords({
      top: openUp ? rect.top - 6 : rect.bottom + 6,
      left: clampedLeft,
      width: menuWidth,
      openUp,
      isRtl,
    });
  };

  useLayoutEffect(() => {
    if (open) updatePosition();
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onScrollOrResize = () => updatePosition();

    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [open]);

  const sizeCls =
    size === 'xs'
      ? 'px-2.5 py-1.5 text-[11px] rounded-xl gap-1.5'
      : size === 'sm'
        ? 'px-3 py-1.5 text-xs rounded-xl gap-2'
        : 'px-3.5 py-2.5 text-xs rounded-2xl gap-2';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          if (!disabled) setOpen((v) => !v);
        }}
        className={`inline-flex items-center justify-between font-bold text-main surface-soft border transition-all cursor-pointer select-none disabled:opacity-50 ${
          open
            ? 'border-blue-500/70 ring-2 ring-blue-500/20 shadow-sm'
            : 'border-[var(--line)] hover:border-[var(--line-strong)]'
        } ${fullWidth ? 'w-full' : 'w-auto'} ${sizeCls} ${className}`}
      >
        <span className="truncate">{selected?.label ?? placeholder ?? String(value)}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-dim shrink-0 transition-transform duration-200 ${open ? 'rotate-180 text-blue-500' : ''}`}
        />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            dir={coords.isRtl ? 'rtl' : 'ltr'}
            style={{
              position: 'fixed',
              top: coords.openUp ? undefined : coords.top,
              bottom: coords.openUp ? window.innerHeight - coords.top : undefined,
              left: coords.left,
              minWidth: coords.width,
              maxWidth: 'min(320px, calc(100vw - 16px))',
              background: 'var(--panel)',
            }}
            className="z-[120] max-h-[280px] overflow-y-auto rounded-2xl border border-[var(--line-strong)] p-1.5 shadow-[0_18px_46px_rgba(2,8,23,0.34)] backdrop-blur-2xl"
          >
            {options.map((opt) => {
              const isSelected = String(opt.value) === String(value);
              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-start transition cursor-pointer ${
                    isSelected
                      ? 'bg-blue-600 text-white font-black shadow-sm'
                      : 'text-main hover:bg-[var(--soft)] font-bold'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs truncate">{opt.label}</div>
                    {opt.description && (
                      <div className={`text-[10px] truncate mt-0.5 ${isSelected ? 'text-white/80' : 'text-dim'}`}>
                        {opt.description}
                      </div>
                    )}
                  </div>
                  {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}
