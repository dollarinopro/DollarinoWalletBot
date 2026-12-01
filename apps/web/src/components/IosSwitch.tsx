import type { CSSProperties } from 'react';
import { Loader2 } from 'lucide-react';

export type IosSwitchAccent = 'emerald' | 'blue' | 'violet' | 'indigo' | 'amber';
export type IosSwitchSize = 'sm' | 'md' | 'lg';

const ACCENT_ON: Record<IosSwitchAccent, string> = {
  emerald: '#34C759', // Authentic iOS Green
  blue: '#007AFF',    // Authentic iOS Blue
  violet: '#8B5CF6',  // AI Intelligence Violet
  indigo: '#6366F1',  // Sleep Safe Indigo
  amber: '#F59E0B',   // Gold / Compound Amber
};

const SIZES: Record<IosSwitchSize, { w: number; h: number; knob: number; travel: number }> = {
  sm: { w: 40, h: 24, knob: 20, travel: 16 },
  md: { w: 48, h: 28, knob: 24, travel: 20 },
  lg: { w: 56, h: 32, knob: 28, travel: 24 },
};

export function IosSwitch({
  checked,
  onChange,
  disabled = false,
  busy = false,
  accent = 'emerald',
  size = 'md',
  ariaLabel,
  title,
  stopPropagation = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  busy?: boolean;
  accent?: IosSwitchAccent;
  size?: IosSwitchSize;
  ariaLabel?: string;
  title?: string;
  stopPropagation?: boolean;
}) {
  const dim = SIZES[size];
  const isDisabled = disabled || busy;

  const trackStyle: CSSProperties = {
    width: `${dim.w}px`,
    height: `${dim.h}px`,
    backgroundColor: checked ? ACCENT_ON[accent] : 'rgba(120, 120, 128, 0.34)',
    ['--knob-size' as string]: `${dim.knob}px`,
    ['--knob-travel' as string]: `${dim.travel}px`,
  };

  const knobStyle: CSSProperties = {
    width: `${dim.knob}px`,
    height: `${dim.knob}px`,
  };

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      title={title}
      disabled={isDisabled}
      data-disabled={isDisabled ? 'true' : 'false'}
      onClick={(e) => {
        if (stopPropagation) e.stopPropagation();
        if (!isDisabled) onChange(!checked);
      }}
      className="ios-switch"
      style={trackStyle}
    >
      <span className="ios-switch-knob" style={knobStyle}>
        {busy && <Loader2 className="w-3 h-3 text-slate-500 animate-spin" />}
      </span>
    </button>
  );
}
