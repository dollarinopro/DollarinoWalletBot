import QRCode from 'qrcode';
import type { WalletSessionState } from '@dollarino/core';

interface InjectedEthereum {
  isTrust?: boolean;
  isTrustWallet?: boolean;
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

interface InjectedSolana {
  isTrust?: boolean;
  isPhantom?: boolean;
  connect: () => Promise<{ publicKey: { toString: () => string } }>;
}

declare global {
  interface Window {
    trustwallet?: InjectedEthereum & { solana?: InjectedSolana };
    ethereum?: InjectedEthereum;
    solana?: InjectedSolana;
  }
}

export function detectInjectedWallets() {
  const hasTrustEvm = Boolean(window.trustwallet || window.ethereum?.isTrust || window.ethereum?.isTrustWallet);
  const hasAnyEvm = Boolean(window.ethereum || window.trustwallet);
  const hasSolana = Boolean(window.trustwallet?.solana || window.solana);
  return { hasTrustEvm, hasAnyEvm, hasSolana };
}

export async function connectInjectedEvmWallet(): Promise<{
  address: string;
  provider: WalletSessionState['provider'];
}> {
  const eth = window.trustwallet || window.ethereum;
  if (!eth) {
    throw new Error('اکستنشن Trust Wallet یا کیف‌پول Web3 روی این مرورگر نصب نیست. می‌توانید با لینک مستقیم موبایل یا آدرس ولت متصل شوید.');
  }
  const accounts = (await eth.request({ method: 'eth_requestAccounts' })) as string[];
  const address = accounts?.[0];
  if (!address) throw new Error('کاربر درخواست اتصال کیف‌پول را تایید نکرد.');
  const isTrust = Boolean(window.trustwallet || eth.isTrust || eth.isTrustWallet);
  return { address, provider: isTrust ? 'trust_wallet' : 'evm_injected' };
}

export async function connectInjectedSolanaWallet(): Promise<{
  address: string;
  provider: WalletSessionState['provider'];
}> {
  const sol = window.trustwallet?.solana || window.solana;
  if (!sol) {
    throw new Error('کیف‌پول سولانا (Trust Wallet / Phantom) در مرورگر یافت نشد.');
  }
  const res = await sol.connect();
  const address = res?.publicKey?.toString();
  if (!address) throw new Error('اتصال کیف‌پول سولانا تایید نشد.');
  return { address, provider: sol.isTrust ? 'trust_wallet' : 'solana_injected' };
}

export function buildTrustWalletDeepLink(currentUrl?: string): string {
  const target = currentUrl || (typeof window !== 'undefined' ? window.location.href : 'https://dollarino-wallet.pages.dev');
  // Official Trust Wallet Universal Deep Link (opens DApp directly inside Trust Wallet mobile browser without seed phrase)
  return `https://link.trustwallet.com/open_url?coin_id=20000714&url=${encodeURIComponent(target)}`;
}

export async function generateTrustWalletQrDataUrl(currentUrl?: string): Promise<string> {
  const link = buildTrustWalletDeepLink(currentUrl);
  return QRCode.toDataURL(link, {
    width: 220,
    margin: 2,
    color: { dark: '#0b1220', light: '#ffffff' },
  });
}
