import type { CSSProperties } from 'react';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { CoinIcon } from './CoinIcon';
import { fmtTokenPrice } from '../lib/format';

export interface LiveTickerItem {
  symbol: string;
  price: number;
  changePct24h: number;
  imageUrl?: string;
  chain?: string;
  isLiveMeme?: boolean;
}

export function LiveTickerBar({
  items,
  onSelectItem,
}: {
  items: LiveTickerItem[];
  onSelectItem?: (item: LiveTickerItem) => void;
}) {
  if (!items.length) return null;

  const minItemsPerLane = 14;
  const repeatCount = Math.max(1, Math.ceil(minItemsPerLane / items.length));
  const singleLane: LiveTickerItem[] = [];
  for (let r = 0; r < repeatCount; r++) singleLane.push(...items);

  const durationSec = Math.max(32, Math.round(singleLane.length * 2.5));
  const trackStyle = { '--ticker-duration': `${durationSec}s` } as CSSProperties;

  const renderLane = (laneKey: 'a' | 'b', ariaHidden: boolean) => (
    <div key={laneKey} aria-hidden={ariaHidden} className="flex items-center shrink-0">
      {singleLane.map((item, idx) => {
        const up = item.changePct24h >= 0;
        return (
          <button
            key={`${laneKey}-${item.symbol}-${idx}`}
            type="button"
            tabIndex={ariaHidden ? -1 : 0}
            onClick={() => onSelectItem?.(item)}
            className="group flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 py-1.5 text-[11px] font-semibold whitespace-nowrap border-e hairline hover:bg-[var(--soft)] transition-colors cursor-pointer"
          >
            <CoinIcon symbol={item.symbol} imageUrl={item.imageUrl} size={16} />
            <span className="font-black text-main group-hover:text-[var(--gold)] transition-colors">
              {item.symbol}
            </span>
            {item.isLiveMeme && (
              <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-800 dark:text-amber-300">
                HOT
              </span>
            )}
            <span className="num text-sub">{fmtTokenPrice(item.price)}</span>
            <span className={`num font-black inline-flex items-center gap-0.5 ${up ? 'text-jade' : 'text-loss'}`}>
              {up ? <TrendingUp className="w-3 h-3 shrink-0" /> : <TrendingDown className="w-3 h-3 shrink-0" />}
              <span>
                {up ? '+' : ''}
                {item.changePct24h.toFixed(1)}%
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div
      dir="ltr"
      className="w-full overflow-hidden ticker-edge-fade select-none border-b hairline"
      style={{ background: 'var(--panel-translucent)' }}
    >
      <div className="animate-ticker items-center" style={trackStyle}>
        {renderLane('a', false)}
        {renderLane('b', true)}
      </div>
    </div>
  );
}
