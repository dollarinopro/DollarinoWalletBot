import type { ChainId, CoreWalletChainId, OnChainTxPayload } from '@dollarino/core';

export type EvmChainId = Exclude<ChainId, 'solana' | 'tron'>;

export interface Eip1193Provider {
  isTrust?: boolean;
  isTrustWallet?: boolean;
  isMetaMask?: boolean;
  isCoinbaseWallet?: boolean;
  isRabby?: boolean;
  isOkxWallet?: boolean;
  isBitKeep?: boolean;
  isSafePal?: boolean;
  isTokenPocket?: boolean;
  isRainbow?: boolean;
  providers?: Eip1193Provider[];
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, listener: (...args: unknown[]) => void) => void;
}

export interface Eip6963ProviderDetail {
  info: {
    uuid: string;
    name: string;
    icon: string;
    rdns: string;
  };
  provider: Eip1193Provider;
}

export interface SolanaInjectedProvider {
  isPhantom?: boolean;
  isTrust?: boolean;
  isTrustWallet?: boolean;
  isOkxWallet?: boolean;
  publicKey?: { toString: () => string; toBase58?: () => string };
  connect: () => Promise<{ publicKey?: { toString: () => string; toBase58?: () => string } }>;
  signMessage?: (
    message: Uint8Array,
    encoding?: 'utf8'
  ) => Promise<{ signature: Uint8Array } | Uint8Array>;
  signAndSendTransaction?: (tx: unknown) => Promise<{ signature: string } | string>;
}

export interface TronInjectedProvider {
  ready?: boolean;
  defaultAddress?: { base58?: string; hex?: string };
  trx?: {
    signMessageV2?: (message: string) => Promise<string>;
    sign?: (hex: string | unknown) => Promise<unknown>;
    sendRawTransaction?: (signedTx: unknown) => Promise<{ result?: boolean; txid?: string; transaction?: { txID?: string } }>;
  };
  transactionBuilder?: {
    sendTrx?: (to: string, amountSun: number, from: string) => Promise<unknown>;
    triggerSmartContract?: (
      contractAddr: string,
      fnSelector: string,
      options: Record<string, unknown>,
      params: Array<{ type: string; value: unknown }>,
      from: string
    ) => Promise<{ result?: { result?: boolean }; transaction?: unknown }>;
  };
}

export interface TronLinkProvider {
  ready?: boolean;
  request?: (args: { method: string }) => Promise<{ code?: number; message?: string }>;
  tronWeb?: TronInjectedProvider;
}

type WalletWindow = Window & {
  ethereum?: Eip1193Provider;
  trustwallet?: Eip1193Provider & { solana?: SolanaInjectedProvider };
  solana?: SolanaInjectedProvider;
  phantom?: { solana?: SolanaInjectedProvider; ethereum?: Eip1193Provider };
  okxwallet?: Eip1193Provider & { solana?: SolanaInjectedProvider; tronLink?: TronLinkProvider };
  bitkeep?: { ethereum?: Eip1193Provider; solana?: SolanaInjectedProvider };
  safepalProvider?: Eip1193Provider;
  tronLink?: TronLinkProvider;
  tronWeb?: TronInjectedProvider;
};

export type CompatibleWalletId =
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
  | 'walletconnect';

export interface CompatibleWalletMeta {
  id: CompatibleWalletId;
  name: string;
  subtitleFa: string;
  subtitleEn: string;
  chains: CoreWalletChainId[];
  installUrl: string;
}

export const COMPATIBLE_WALLETS: CompatibleWalletMeta[] = [
  {
    id: 'trustwallet',
    name: 'Trust Wallet',
    subtitleFa: 'SOL · ETH · TRX · BNB',
    subtitleEn: 'SOL · ETH · TRX · BNB',
    chains: ['solana', 'ethereum', 'tron', 'bsc'],
    installUrl: 'https://trustwallet.com/download',
  },
  {
    id: 'metamask',
    name: 'MetaMask',
    subtitleFa: 'ETH · BNB · EVM',
    subtitleEn: 'ETH · BNB · EVM',
    chains: ['ethereum', 'bsc'],
    installUrl: 'https://metamask.io/download/',
  },
  {
    id: 'phantom',
    name: 'Phantom',
    subtitleFa: 'SOL · ETH',
    subtitleEn: 'SOL · ETH',
    chains: ['solana', 'ethereum'],
    installUrl: 'https://phantom.app/download',
  },
  {
    id: 'tronlink',
    name: 'TronLink',
    subtitleFa: 'TRX · TRC-20',
    subtitleEn: 'TRX · TRC-20',
    chains: ['tron'],
    installUrl: 'https://www.tronlink.org/',
  },
  {
    id: 'okx',
    name: 'OKX Wallet',
    subtitleFa: 'SOL · ETH · TRX · BNB',
    subtitleEn: 'SOL · ETH · TRX · BNB',
    chains: ['solana', 'ethereum', 'tron', 'bsc'],
    installUrl: 'https://www.okx.com/web3',
  },
  {
    id: 'bitget',
    name: 'Bitget Wallet',
    subtitleFa: 'SOL · ETH · TRX · BNB',
    subtitleEn: 'SOL · ETH · TRX · BNB',
    chains: ['solana', 'ethereum', 'tron', 'bsc'],
    installUrl: 'https://web3.bitget.com/',
  },
  {
    id: 'safepal',
    name: 'SafePal',
    subtitleFa: 'SOL · ETH · TRX · BNB',
    subtitleEn: 'SOL · ETH · TRX · BNB',
    chains: ['solana', 'ethereum', 'tron', 'bsc'],
    installUrl: 'https://www.safepal.com/download',
  },
  {
    id: 'tokenpocket',
    name: 'TokenPocket',
    subtitleFa: 'SOL · ETH · TRX · BNB',
    subtitleEn: 'SOL · ETH · TRX · BNB',
    chains: ['solana', 'ethereum', 'tron', 'bsc'],
    installUrl: 'https://www.tokenpocket.pro/',
  },
  {
    id: 'coinbase',
    name: 'Coinbase',
    subtitleFa: 'ETH · BNB · SOL',
    subtitleEn: 'ETH · BNB · SOL',
    chains: ['ethereum', 'bsc', 'solana'],
    installUrl: 'https://www.coinbase.com/wallet',
  },
  {
    id: 'rabby',
    name: 'Rabby Wallet',
    subtitleFa: 'ETH · BNB',
    subtitleEn: 'ETH · BNB',
    chains: ['ethereum', 'bsc'],
    installUrl: 'https://rabby.io/',
  },
  {
    id: 'rainbow',
    name: 'Rainbow',
    subtitleFa: 'ETH · BNB',
    subtitleEn: 'ETH · BNB',
    chains: ['ethereum', 'bsc'],
    installUrl: 'https://rainbow.me/',
  },
  {
    id: 'walletconnect',
    name: 'WalletConnect',
    subtitleFa: 'QR موبایل / همه ولت‌ها',
    subtitleEn: 'Mobile QR / All Wallets',
    chains: ['solana', 'ethereum', 'tron', 'bsc'],
    installUrl: 'https://walletconnect.com/',
  },
];

export const EVM_CHAIN_PARAMS: Record<
  EvmChainId,
  {
    chainId: string;
    chainName: string;
    nativeCurrency: { name: string; symbol: string; decimals: number };
    rpcUrls: string[];
    blockExplorerUrls: string[];
  }
> = {
  ethereum: {
    chainId: '0x1',
    chainName: 'Ethereum Mainnet',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://ethereum-rpc.publicnode.com'],
    blockExplorerUrls: ['https://etherscan.io'],
  },
  bsc: {
    chainId: '0x38',
    chainName: 'BNB Smart Chain',
    nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
    rpcUrls: ['https://bsc-rpc.publicnode.com', 'https://bsc-dataseed.binance.org'],
    blockExplorerUrls: ['https://bscscan.com'],
  },
  base: {
    chainId: '0x2105',
    chainName: 'Base Mainnet',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://base-rpc.publicnode.com', 'https://mainnet.base.org'],
    blockExplorerUrls: ['https://basescan.org'],
  },
  arbitrum: {
    chainId: '0xa4b1',
    chainName: 'Arbitrum One',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://arbitrum-one-rpc.publicnode.com', 'https://arb1.arbitrum.io/rpc'],
    blockExplorerUrls: ['https://arbiscan.io'],
  },
};

export function mapChainIdHexToChain(hex?: string | null): ChainId {
  const clean = (hex || '').toLowerCase();
  if (clean === '0x1' || clean === '1') return 'ethereum';
  if (clean === '0x38' || clean === '56') return 'bsc';
  if (clean === '0x2105' || clean === '8453') return 'base';
  if (clean === '0xa4b1' || clean === '42161') return 'arbitrum';
  return 'bsc';
}

export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent);
}

export function isRunningInsideTrustWalletBrowser(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as WalletWindow;
  const ua = navigator.userAgent || '';
  return Boolean(
    w.trustwallet ||
      w.ethereum?.isTrust ||
      w.ethereum?.isTrustWallet ||
      /TrustWallet|Trust\//i.test(ua)
  );
}

export function buildTrustWalletDeepLink(url?: string): string {
  const target =
    url || (typeof window !== 'undefined' ? window.location.href : 'https://dollarino.app');
  return `https://link.trustwallet.com/open_url?coin_id=60&url=${encodeURIComponent(target)}`;
}

/**
 * Direct mobile deep-link URL to immediately launch the user's selected wallet app right into Dollarino.
 */
export function buildWalletDeepLink(walletId: CompatibleWalletId, url?: string): string {
  const target =
    url || (typeof window !== 'undefined' ? window.location.href : 'https://dollarino.app');
  const stripped = target.replace(/^https?:\/\//, '');
  const enc = encodeURIComponent(target);
  switch (walletId) {
    case 'trustwallet':
      return `https://link.trustwallet.com/open_url?coin_id=60&url=${enc}`;
    case 'metamask':
      return `https://metamask.app.link/dapp/${stripped}`;
    case 'phantom':
      return `https://phantom.app/ul/browse/${enc}?ref=${encodeURIComponent(window.location.origin)}`;
    case 'okx':
      return `https://www.okx.com/download?deeplink=${encodeURIComponent(`okx://wallet/dapp/url?dappUrl=${enc}`)}`;
    case 'bitget':
      return `https://bkcode.vip?action=dapp&url=${enc}`;
    case 'coinbase':
      return `https://go.cb-w.com/dapp?cb_url=${enc}`;
    case 'safepal':
      return `https://link.safepal.io/open_url?url=${enc}`;
    case 'tokenpocket':
      return `tpdapp://open?params=${encodeURIComponent(JSON.stringify({ url: target }))}`;
    case 'tronlink':
      return `tronlinkoutside://pull.activity?param=${encodeURIComponent(JSON.stringify({ url: target, action: 'open', protocol: 'tronlink', version: '1.0' }))}`;
    case 'rainbow':
      return `https://rnbwapp.com/open?url=${enc}`;
    case 'rabby':
      return 'https://rabby.io/';
    case 'walletconnect':
    default:
      return buildTrustWalletDeepLink(target);
  }
}

/**
 * Resolves the exact injected EVM provider for a chosen wallet (Trust Wallet, MetaMask, OKX, Bitget, Coinbase, Rabby, etc.)
 */
export function resolveInjectedEvmProvider(
  preference: CompatibleWalletId | 'trust_wallet' | 'evm_injected' | 'any',
  discovered: Eip6963ProviderDetail[] = []
): { provider: Eip1193Provider; name: string; walletProviderType: 'trust_wallet' | 'evm_injected' } | null {
  if (typeof window === 'undefined') return null;
  const w = window as WalletWindow;

  const findDiscovered = (keyword: string) =>
    discovered.find(
      (d) =>
        d.info.rdns?.toLowerCase().includes(keyword) ||
        d.info.name.toLowerCase().includes(keyword)
    ) || null;

  const flatEvm: Eip1193Provider[] = [];
  if (w.trustwallet && typeof w.trustwallet.request === 'function') flatEvm.push(w.trustwallet);
  if (w.okxwallet && typeof w.okxwallet.request === 'function') flatEvm.push(w.okxwallet);
  if (w.bitkeep?.ethereum && typeof w.bitkeep.ethereum.request === 'function') flatEvm.push(w.bitkeep.ethereum);
  if (w.safepalProvider && typeof w.safepalProvider.request === 'function') flatEvm.push(w.safepalProvider);
  if (w.ethereum) {
    if (Array.isArray(w.ethereum.providers) && w.ethereum.providers.length > 0) {
      flatEvm.push(...w.ethereum.providers);
    }
    flatEvm.push(w.ethereum);
  }

  if (preference === 'trustwallet' || preference === 'trust_wallet') {
    const eip = findDiscovered('trust');
    if (eip) return { provider: eip.provider, name: eip.info.name, walletProviderType: 'trust_wallet' };
    if (w.trustwallet && typeof w.trustwallet.request === 'function') {
      return { provider: w.trustwallet, name: 'Trust Wallet', walletProviderType: 'trust_wallet' };
    }
    const found = flatEvm.find((p) => p.isTrust || p.isTrustWallet);
    if (found) return { provider: found, name: 'Trust Wallet', walletProviderType: 'trust_wallet' };
    return null;
  }

  if (preference === 'metamask' || preference === 'evm_injected') {
    const eip = findDiscovered('metamask');
    if (eip) return { provider: eip.provider, name: eip.info.name, walletProviderType: 'evm_injected' };
    const found = flatEvm.find((p) => p.isMetaMask && !p.isTrust && !p.isTrustWallet && !p.isRabby && !p.isOkxWallet);
    if (found) return { provider: found, name: 'MetaMask', walletProviderType: 'evm_injected' };
    return null;
  }

  if (preference === 'okx') {
    const eip = findDiscovered('okx');
    if (eip) return { provider: eip.provider, name: eip.info.name, walletProviderType: 'evm_injected' };
    if (w.okxwallet) return { provider: w.okxwallet, name: 'OKX Wallet', walletProviderType: 'evm_injected' };
    return null;
  }

  if (preference === 'bitget') {
    const eip = findDiscovered('bitget') || findDiscovered('bitkeep');
    if (eip) return { provider: eip.provider, name: eip.info.name, walletProviderType: 'evm_injected' };
    if (w.bitkeep?.ethereum) return { provider: w.bitkeep.ethereum, name: 'Bitget Wallet', walletProviderType: 'evm_injected' };
    return null;
  }

  if (preference === 'coinbase') {
    const eip = findDiscovered('coinbase');
    if (eip) return { provider: eip.provider, name: eip.info.name, walletProviderType: 'evm_injected' };
    const found = flatEvm.find((p) => p.isCoinbaseWallet);
    if (found) return { provider: found, name: 'Coinbase Wallet', walletProviderType: 'evm_injected' };
    return null;
  }

  if (preference === 'rabby') {
    const eip = findDiscovered('rabby');
    if (eip) return { provider: eip.provider, name: eip.info.name, walletProviderType: 'evm_injected' };
    const found = flatEvm.find((p) => p.isRabby);
    if (found) return { provider: found, name: 'Rabby Wallet', walletProviderType: 'evm_injected' };
    return null;
  }

  if (preference === 'rainbow') {
    const eip = findDiscovered('rainbow');
    if (eip) return { provider: eip.provider, name: eip.info.name, walletProviderType: 'evm_injected' };
    const found = flatEvm.find((p) => p.isRainbow);
    if (found) return { provider: found, name: 'Rainbow', walletProviderType: 'evm_injected' };
    return null;
  }

  if (preference === 'safepal') {
    const eip = findDiscovered('safepal');
    if (eip) return { provider: eip.provider, name: eip.info.name, walletProviderType: 'evm_injected' };
    if (w.safepalProvider) return { provider: w.safepalProvider, name: 'SafePal', walletProviderType: 'evm_injected' };
    const found = flatEvm.find((p) => p.isSafePal);
    if (found) return { provider: found, name: 'SafePal', walletProviderType: 'evm_injected' };
    return null;
  }

  if (preference === 'tokenpocket') {
    const eip = findDiscovered('tokenpocket');
    if (eip) return { provider: eip.provider, name: eip.info.name, walletProviderType: 'evm_injected' };
    const found = flatEvm.find((p) => p.isTokenPocket);
    if (found) return { provider: found, name: 'TokenPocket', walletProviderType: 'evm_injected' };
    return null;
  }

  // Fallback 'any'
  const anyTrust = resolveInjectedEvmProvider('trustwallet', discovered);
  if (anyTrust) return anyTrust;
  if (discovered.length > 0) {
    const first = discovered[0];
    const isTrust = first.info.name.toLowerCase().includes('trust');
    return {
      provider: first.provider,
      name: first.info.name,
      walletProviderType: isTrust ? 'trust_wallet' : 'evm_injected',
    };
  }
  if (w.ethereum && typeof w.ethereum.request === 'function') {
    const isTrust = Boolean(w.ethereum.isTrust || w.ethereum.isTrustWallet);
    return {
      provider: w.ethereum,
      name: isTrust ? 'Trust Wallet' : w.ethereum.isMetaMask ? 'MetaMask' : 'EVM Wallet',
      walletProviderType: isTrust ? 'trust_wallet' : 'evm_injected',
    };
  }
  return null;
}

export function resolveInjectedSolanaProvider(preference?: CompatibleWalletId): {
  provider: SolanaInjectedProvider;
  name: string;
} | null {
  if (typeof window === 'undefined') return null;
  const w = window as WalletWindow;
  if (preference === 'phantom' && w.phantom?.solana) {
    return { provider: w.phantom.solana, name: 'Phantom' };
  }
  if (preference === 'okx' && w.okxwallet?.solana) {
    return { provider: w.okxwallet.solana, name: 'OKX Wallet (Solana)' };
  }
  if (preference === 'bitget' && w.bitkeep?.solana) {
    return { provider: w.bitkeep.solana, name: 'Bitget Wallet (Solana)' };
  }
  if (w.trustwallet?.solana) {
    return { provider: w.trustwallet.solana, name: 'Trust Wallet (Solana)' };
  }
  if (w.phantom?.solana) {
    return { provider: w.phantom.solana, name: 'Phantom' };
  }
  if (w.solana) {
    return {
      provider: w.solana,
      name: w.solana.isTrust || w.solana.isTrustWallet ? 'Trust Wallet (Solana)' : w.solana.isPhantom ? 'Phantom' : 'Solana Wallet',
    };
  }
  return null;
}

export function resolveInjectedTronProvider(): {
  tronLink?: TronLinkProvider;
  tronWeb?: TronInjectedProvider;
  name: string;
} | null {
  if (typeof window === 'undefined') return null;
  const w = window as WalletWindow;
  if (w.tronLink || w.tronWeb) {
    return {
      tronLink: w.tronLink,
      tronWeb: w.tronLink?.tronWeb || w.tronWeb,
      name: w.tronLink ? 'TronLink' : 'TRON Wallet',
    };
  }
  if (w.okxwallet?.tronLink) {
    return {
      tronLink: w.okxwallet.tronLink,
      tronWeb: w.okxwallet.tronLink.tronWeb,
      name: 'OKX Wallet (TRON)',
    };
  }
  return null;
}

export async function connectEvmWallet(preference?: CompatibleWalletId): Promise<{
  provider: Eip1193Provider;
  address: string;
  name: string;
  providerName: string;
}> {
  const resolved = resolveInjectedEvmProvider(preference || 'any');
  if (!resolved) {
    throw new Error('No EVM wallet detected. Open in Trust Wallet, MetaMask, OKX, or Rabby.');
  }
  const accounts = (await resolved.provider.request({
    method: 'eth_requestAccounts',
  })) as string[];
  const address = accounts?.[0];
  if (!address) {
    throw new Error('No account returned by EVM wallet.');
  }
  return { provider: resolved.provider, address, name: resolved.name, providerName: resolved.name };
}

export async function connectSolanaWallet(preference?: CompatibleWalletId): Promise<{
  provider: SolanaInjectedProvider;
  address: string;
  name: string;
  providerName: string;
}> {
  const resolved = resolveInjectedSolanaProvider(preference);
  if (!resolved) {
    throw new Error('No Solana wallet detected. Open in Phantom, Trust Wallet, or OKX.');
  }
  const res = await resolved.provider.connect();
  const address = res.publicKey?.toString() || resolved.provider.publicKey?.toString();
  if (!address) {
    throw new Error('Could not read Solana public key.');
  }
  return { provider: resolved.provider, address, name: resolved.name, providerName: resolved.name };
}

export async function connectTronWallet(): Promise<{
  tronWeb: TronInjectedProvider;
  address: string;
  name: string;
  providerName: string;
}> {
  const resolved = resolveInjectedTronProvider();
  if (!resolved) {
    throw new Error('No TRON wallet detected. Open in TronLink, Trust Wallet, or OKX.');
  }
  if (resolved.tronLink?.request) {
    await resolved.tronLink.request({ method: 'tron_requestAccounts' }).catch(() => {});
  }
  const tronWeb = resolved.tronLink?.tronWeb || resolved.tronWeb;
  const address = tronWeb?.defaultAddress?.base58;
  if (!tronWeb || !address) {
    throw new Error('Unlock your TRON wallet account first.');
  }
  return { tronWeb, address, name: resolved.name, providerName: resolved.name };
}

function utf8ToHex(str: string): string {
  const bytes = new TextEncoder().encode(str);
  return '0x' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function bytesToHex(bytes: Uint8Array): string {
  return '0x' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function signEvmPersonalMessage(
  provider: Eip1193Provider,
  address: string,
  message: string
): Promise<string> {
  try {
    const sig = (await provider.request({
      method: 'personal_sign',
      params: [utf8ToHex(message), address],
    })) as string;
    if (typeof sig === 'string' && sig.startsWith('0x') && sig.length >= 130) return sig;
  } catch (err) {
    const code = (err as { code?: number })?.code;
    if (code === 4001) throw err;
    const sigFallback = (await provider.request({
      method: 'personal_sign',
      params: [message, address],
    })) as string;
    if (typeof sigFallback === 'string' && sigFallback.startsWith('0x')) return sigFallback;
    throw err;
  }
  throw new Error('امضای دریافت‌شده از کیف‌پول نامعتبر است.');
}

export async function signSolanaOwnershipMessage(
  provider: SolanaInjectedProvider,
  message: string
): Promise<string> {
  if (!provider.signMessage) {
    throw new Error('این نسخه کیف‌پول سولانا متد signMessage را پشتیبانی نمی‌کند.');
  }
  const encoded = new TextEncoder().encode(message);
  const res = await provider.signMessage(encoded, 'utf8');
  const sigBytes = res instanceof Uint8Array ? res : res?.signature;
  if (!sigBytes || sigBytes.length !== 64) {
    throw new Error('امضای Ed25519 دریافت‌شده نامعتبر است.');
  }
  return bytesToHex(sigBytes);
}

export async function signTronOwnershipMessage(
  tronWeb: TronInjectedProvider,
  message: string
): Promise<string> {
  if (tronWeb.trx?.signMessageV2) {
    const sig = await tronWeb.trx.signMessageV2(message);
    if (sig && sig.length >= 128) return sig.startsWith('0x') ? sig : `0x${sig}`;
  }
  throw new Error('این نسخه کیف‌پول ترون متد امضای پیام signMessageV2 را پشتیبانی نمی‌کند.');
}

export async function ensureEvmChain(
  provider: Eip1193Provider,
  targetChain: EvmChainId
): Promise<void> {
  const cfg = EVM_CHAIN_PARAMS[targetChain];
  const currentChainId = (await provider.request({ method: 'eth_chainId' }).catch(() => '')) as string;
  if (currentChainId?.toLowerCase() === cfg.chainId.toLowerCase()) return;

  try {
    await provider.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: cfg.chainId }],
    });
  } catch (err) {
    const code = (err as { code?: number })?.code;
    if (code === 4902) {
      await provider.request({
        method: 'wallet_addEthereumChain',
        params: [cfg],
      });
    } else {
      throw err;
    }
  }
}

export async function sendEvmOnChainTx(
  provider: Eip1193Provider,
  fromAddress: string,
  chain: EvmChainId,
  tx: Pick<OnChainTxPayload, 'to' | 'data' | 'value'> & { gas?: string; chainIdHex?: string }
): Promise<string> {
  await ensureEvmChain(provider, chain);
  const txParams: Record<string, string> = {
    from: fromAddress,
    to: tx.to,
    data: tx.data,
    value: tx.value || '0x0',
  };
  if (tx.gas) txParams.gas = tx.gas;

  const txHash = (await provider.request({
    method: 'eth_sendTransaction',
    params: [txParams],
  })) as string;

  if (!txHash || typeof txHash !== 'string' || !txHash.startsWith('0x')) {
    throw new Error('هش تراکنش معتبر از کیف‌پول بازگردانده نشد.');
  }
  return txHash;
}

export async function sendTronGatewayTransfer(params: {
  fromAddress: string;
  toAddress: string;
  tokenAddress: string | null;
  amountRaw: string;
}): Promise<string> {
  const tronRes = resolveInjectedTronProvider();
  const tronWeb = tronRes?.tronWeb;
  if (!tronWeb?.trx || !tronWeb.transactionBuilder) {
    throw new Error('کیف‌پول ترون (TronLink / Trust Wallet) در این مرورگر متصل نیست.');
  }
  let unsignedTx: unknown;
  if (!params.tokenAddress) {
    unsignedTx = await tronWeb.transactionBuilder.sendTrx?.(
      params.toAddress,
      Number(params.amountRaw),
      params.fromAddress
    );
  } else {
    const built = await tronWeb.transactionBuilder.triggerSmartContract?.(
      params.tokenAddress,
      'transfer(address,uint256)',
      { feeLimit: 40_000_000, callValue: 0 },
      [
        { type: 'address', value: params.toAddress },
        { type: 'uint256', value: params.amountRaw },
      ],
      params.fromAddress
    );
    if (!built?.result?.result || !built.transaction) {
      throw new Error('ساخت تراکنش TRC20 ناموفق بود.');
    }
    unsignedTx = built.transaction;
  }
  const signed = await tronWeb.trx.sign?.(unsignedTx);
  const broadcast = await tronWeb.trx.sendRawTransaction?.(signed);
  const txId = broadcast?.txid || broadcast?.transaction?.txID;
  if (!txId) {
    throw new Error('ارسال تراکنش ترون تایید نشد.');
  }
  return txId;
}

export async function sendSolanaGatewayTransfer(params: {
  fromAddress: string;
  toAddress: string;
  mint: string | null;
  amountRaw: string;
}): Promise<string> {
  const solRes = resolveInjectedSolanaProvider();
  if (!solRes?.provider) {
    throw new Error('کیف‌پول سولانا (Phantom / Trust Wallet) یافت نشد.');
  }
  if (!solRes.provider.publicKey) {
    await solRes.provider.connect();
  }
  const {
    Connection,
    PublicKey,
    SystemProgram,
    Transaction,
    TransactionInstruction,
  } = await import('@solana/web3.js');

  const conn = new Connection('https://solana-rpc.publicnode.com', 'confirmed');
  const fromPk = new PublicKey(params.fromAddress);
  const toPk = new PublicKey(params.toAddress);
  const tx = new Transaction();

  if (!params.mint) {
    tx.add(
      SystemProgram.transfer({
        fromPubkey: fromPk,
        toPubkey: toPk,
        lamports: Number(params.amountRaw),
      })
    );
  } else {
    const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
    const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
    const mintPk = new PublicKey(params.mint);

    const findAta = async (owner: InstanceType<typeof PublicKey>) =>
      (
        await PublicKey.findProgramAddress(
          [owner.toBytes(), TOKEN_PROGRAM_ID.toBytes(), mintPk.toBytes()],
          ASSOCIATED_TOKEN_PROGRAM_ID
        )
      )[0];

    const fromAta = await findAta(fromPk);
    const toAta = await findAta(toPk);

    // Create destination ATA idempotently if needed
    const toInfo = await conn.getAccountInfo(toAta).catch(() => null);
    if (!toInfo) {
      tx.add(
        new TransactionInstruction({
          programId: ASSOCIATED_TOKEN_PROGRAM_ID,
          keys: [
            { pubkey: fromPk, isSigner: true, isWritable: true },
            { pubkey: toAta, isSigner: false, isWritable: true },
            { pubkey: toPk, isSigner: false, isWritable: false },
            { pubkey: mintPk, isSigner: false, isWritable: false },
            { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
            { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
          ],
          data: new Uint8Array([1]) as any, // CreateIdempotent
        })
      );
    }

    // SPL Token Transfer instruction (tag = 3 + u64 little-endian amount)
    const data = new Uint8Array(9);
    data[0] = 3;
    let amt = BigInt(params.amountRaw);
    for (let i = 0; i < 8; i++) {
      data[1 + i] = Number(amt & 0xffn);
      amt >>= 8n;
    }
    tx.add(
      new TransactionInstruction({
        programId: TOKEN_PROGRAM_ID,
        keys: [
          { pubkey: fromAta, isSigner: false, isWritable: true },
          { pubkey: toAta, isSigner: false, isWritable: true },
          { pubkey: fromPk, isSigner: true, isWritable: false },
        ],
        data: data as any,
      })
    );
  }

  const { blockhash } = await conn.getLatestBlockhash('confirmed');
  tx.recentBlockhash = blockhash;
  tx.feePayer = fromPk;

  if (!solRes.provider.signAndSendTransaction) {
    throw new Error('این نسخه کیف‌پول سولانا متد signAndSendTransaction را پشتیبانی نمی‌کند.');
  }
  const sent = await solRes.provider.signAndSendTransaction(tx);
  const sig = typeof sent === 'string' ? sent : sent?.signature;
  if (!sig) throw new Error('تراکنش سولانا توسط کیف‌پول ارسال نشد.');
  return sig;
}

/**
 * Signs & broadcasts a serialized base64 Jupiter swap transaction using the user's Phantom / Trust / Solflare wallet.
 */
export async function sendSolanaSerializedSwapTx(swapTransactionBase64: string): Promise<string> {
  const solRes = resolveInjectedSolanaProvider();
  if (!solRes?.provider) {
    throw new Error('کیف‌پول سولانا (Phantom / Trust Wallet / Solflare) در مرورگر یافت نشد.');
  }
  if (!solRes.provider.signAndSendTransaction) {
    throw new Error('این نسخه کیف‌پول سولانا متد signAndSendTransaction را پشتیبانی نمی‌کند.');
  }
  await solRes.provider.connect();
  const { Transaction, VersionedTransaction } = await import('@solana/web3.js');
  const bin = atob(swapTransactionBase64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);

  let txObj: unknown;
  try {
    txObj = VersionedTransaction.deserialize(bytes);
  } catch {
    txObj = Transaction.from(bytes);
  }
  const sent = await solRes.provider.signAndSendTransaction(txObj);
  const sig = typeof sent === 'string' ? sent : sent?.signature;
  if (!sig) throw new Error('تراکنش سواپ سولانا توسط کیف‌پول ارسال نشد.');
  return sig;
}

export function subscribeEvmWalletEvents(
  onAccountsChanged: (accounts: string[]) => void,
  onChainChanged: (chainIdHex: string) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const w = window as WalletWindow;
  const target = w.trustwallet || w.ethereum;
  if (!target?.on) return () => {};

  const accListener = (accs: unknown) => {
    if (Array.isArray(accs)) onAccountsChanged(accs.filter((a): a is string => typeof a === 'string'));
  };
  const chainListener = (cid: unknown) => {
    if (typeof cid === 'string') onChainChanged(cid);
  };
  target.on('accountsChanged', accListener);
  target.on('chainChanged', chainListener);
  return () => {
    target.removeListener?.('accountsChanged', accListener);
    target.removeListener?.('chainChanged', chainListener);
  };
}
