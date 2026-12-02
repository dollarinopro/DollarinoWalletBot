import { useId } from 'react';

export function DollarinoBrandMark({
  size = 40,
  glow = false,
  className = '',
}: {
  size?: number;
  glow?: boolean;
  className?: string;
}) {
  const src = size >= 72 ? '/logo-hd.webp' : '/logo-sm.webp';
  return (
    <img
      src={src}
      alt="Dollarino"
      width={size}
      height={size}
      style={{
        width: size,
        height: size,
        filter: glow ? 'drop-shadow(0 4px 12px rgba(22, 82, 240, 0.35))' : undefined,
      }}
      className={`object-contain shrink-0 select-none ${className}`}
    />
  );
}

const OFFICIAL_WALLET_ICONS: Record<string, string> = {
  trustwallet: '/wallets/trustwallet.svg',
  metamask: '/wallets/metamask.svg',
  phantom: '/wallets/phantom.svg',
  tronlink: '/wallets/tronlink.png',
  okx: '/wallets/okx.svg',
  bitget: '/wallets/bitget.svg',
  coinbase: '/wallets/coinbase.svg',
  safepal: '/wallets/safepal.svg',
  rabby: '/wallets/rabby.svg',
  rainbow: '/wallets/rainbow.svg',
  tokenpocket: '/wallets/tokenpocket.svg',
  walletconnect: '/wallets/walletconnect.svg',
};

export function WalletLogo({
  wallet,
  size = 24,
  className = '',
}: {
  wallet:
    | 'trustwallet'
    | 'metamask'
    | 'phantom'
    | 'tronlink'
    | 'okx'
    | 'bitget'
    | 'coinbase'
    | 'safepal'
    | 'rabby'
    | 'rainbow'
    | 'tokenpocket'
    | 'walletconnect'
    | 'universal'
    | 'evm'
    | 'solana'
    | 'ton'
    | 'tron';
  size?: number;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  if (wallet === 'universal') {
    const gId = `uniW-${uid}`;
    return (
      <svg viewBox="0 0 36 36" width={size} height={size} className={`shrink-0 ${className}`} aria-hidden="true">
        <defs>
          <linearGradient id={gId} x1="4" y1="4" x2="32" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1652F0" />
            <stop offset="100%" stopColor="#0EA5E9" />
          </linearGradient>
        </defs>
        <rect width="36" height="36" rx="11" fill={`url(#${gId})`} />
        <rect x="8.5" y="11" width="19" height="14" rx="3.8" fill="none" stroke="#FFFFFF" strokeWidth="2.2" />
        <path d="M21.5 18h5.5" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="21.5" cy="18" r="1.7" fill="#34D399" />
      </svg>
    );
  }
  const officialSrc = OFFICIAL_WALLET_ICONS[wallet];
  if (officialSrc) {
    return (
      <img
        src={officialSrc}
        alt={wallet}
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        style={{ width: size, height: size }}
        className={`shrink-0 rounded-[24%] object-cover shadow-xs ring-1 ring-black/5 dark:ring-white/10 select-none ${className}`}
      />
    );
  }
  return <ChainLogo chain={wallet === 'evm' ? 'ethereum' : wallet} size={size} className={className} />;
}

const CHAIN_BADGES: Record<string, { bg: string; fg: string; label: string }> = {
  ethereum: { bg: '#627EEA', fg: '#FFFFFF', label: 'ETH' },
  bsc: { bg: '#F3BA2F', fg: '#0B1220', label: 'BSC' },
  solana: { bg: '#9945FF', fg: '#FFFFFF', label: 'SOL' },
  ton: { bg: '#0098EA', fg: '#FFFFFF', label: 'TON' },
  tron: { bg: '#EB0029', fg: '#FFFFFF', label: 'TRX' },
  base: { bg: '#0052FF', fg: '#FFFFFF', label: 'BASE' },
  arbitrum: { bg: '#28A0F0', fg: '#FFFFFF', label: 'ARB' },
  polygon: { bg: '#8247E5', fg: '#FFFFFF', label: 'POL' },
  optimism: { bg: '#FF0420', fg: '#FFFFFF', label: 'OP' },
  avalanche: { bg: '#E84142', fg: '#FFFFFF', label: 'AVAX' },
};

export function ChainLogo({
  chain,
  size = 20,
  className = '',
}: {
  chain: string;
  size?: number;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const c = (chain || '').toLowerCase();

  if (c === 'ethereum' || c === 'eth') {
    return (
      <svg viewBox="0 0 32 32" width={size} height={size} className={`shrink-0 ${className}`} aria-hidden="true">
        <circle cx="16" cy="16" r="16" fill="#627EEA" />
        <path fill="#FFF" fillOpacity=".65" d="M16 5v8.2l6.8 3z" />
        <path fill="#FFF" d="M16 5l-6.8 11.2 6.8-3z" />
        <path fill="#FFF" fillOpacity=".65" d="M16 21.3v5.7l6.8-9.5z" />
        <path fill="#FFF" d="M16 27v-5.7l-6.8-3.8z" />
      </svg>
    );
  }
  if (c === 'bsc' || c === 'bnb') {
    return (
      <svg viewBox="0 0 32 32" width={size} height={size} className={`shrink-0 ${className}`} aria-hidden="true">
        <circle cx="16" cy="16" r="16" fill="#F3BA2F" />
        <path fill="#111827" d="M16 8l3.1 3.1-5.2 5.2L10.8 13 16 8zm5.3 5.3L24.4 16l-3.1 3.1-3.1-3.1 3.1-2.7zm-10.6 0L13.8 16l-3.1 3.1L7.6 16l3.1-2.7zM16 17.5l3.1 3.1L16 23.7l-3.1-3.1 3.1-3.1z" />
      </svg>
    );
  }
  if (c === 'solana' || c === 'sol') {
    const solGradId = `solGrad-${uid}`;
    return (
      <svg viewBox="0 0 32 32" width={size} height={size} className={`shrink-0 ${className}`} aria-hidden="true">
        <defs>
          <linearGradient id={solGradId} x1="4" y1="28" x2="28" y2="4" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#9945FF" />
            <stop offset="100%" stopColor="#14F195" />
          </linearGradient>
        </defs>
        <circle cx="16" cy="16" r="16" fill="#0B1120" />
        <path fill={`url(#${solGradId})`} d="M9.5 20.5h11.3l2.2 2.4H11.7l-2.2-2.4zm0-5.7h13l-2.2 2.4H7.3l2.2-2.4zm2.2-5.7H23l-2.2 2.4H9.5l2.2-2.4z" />
      </svg>
    );
  }
  if (c === 'base') {
    return (
      <svg viewBox="0 0 32 32" width={size} height={size} className={`shrink-0 ${className}`} aria-hidden="true">
        <circle cx="16" cy="16" r="16" fill="#0052FF" />
        <path fill="#FFF" d="M16 24.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0-8.44 7.55h11.2v1.9H7.56A8.5 8.5 0 0 0 16 24.5Z" />
      </svg>
    );
  }
  if (c === 'arbitrum' || c === 'arb') {
    return (
      <svg viewBox="0 0 32 32" width={size} height={size} className={`shrink-0 ${className}`} aria-hidden="true">
        <circle cx="16" cy="16" r="16" fill="#1C2C4C" />
        <path fill="#28A0F0" d="M17.2 8.2 24.5 21l-2.7 1.6-6.2-10.7 1.6-3.7Z" />
        <path fill="#FFF" d="M14.4 8.2 7.5 20.6l2.5 1.5 4.4-7.9 3.6 7.9 2.5-1.4-6.1-12.5Z" />
      </svg>
    );
  }
  if (c === 'ton') {
    return (
      <svg viewBox="0 0 32 32" width={size} height={size} className={`shrink-0 ${className}`} aria-hidden="true">
        <circle cx="16" cy="16" r="16" fill="#0098EA" />
        <path fill="#FFF" d="M16 24.4l-6.4-10.7c-.5-.8.1-1.8 1-1.8h10.8c.9 0 1.5 1 1 1.8L16 24.4zm-.7-10.6h-3.4l3.4 5.7v-5.7zm1.4 0v5.7l3.4-5.7h-3.4z" />
      </svg>
    );
  }
  if (c === 'tron' || c === 'trx') {
    return (
      <svg viewBox="0 0 32 32" width={size} height={size} className={`shrink-0 ${className}`} aria-hidden="true">
        <circle cx="16" cy="16" r="16" fill="#EB0029" />
        <path fill="#FFF" d="M9 9.5l14.5 2.7-6.7 12.1L9 9.5zm2.4 2.1l5.2 9.4 4.2-7.6-9.4-1.8z" />
      </svg>
    );
  }
  const meta = CHAIN_BADGES[c] || {
    bg: '#1652F0',
    fg: '#FFFFFF',
    label: c.slice(0, 3).toUpperCase() || 'NET',
  };
  return (
    <span
      className={`inline-flex items-center justify-center rounded-full font-black shrink-0 select-none ${className}`}
      style={{
        width: size,
        height: size,
        backgroundColor: meta.bg,
        color: meta.fg,
        fontSize: Math.max(8, Math.round(size * 0.34)),
        lineHeight: 1,
      }}
      aria-hidden="true"
    >
      {meta.label.slice(0, 3)}
    </span>
  );
}
