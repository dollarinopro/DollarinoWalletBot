import type { ChainId, WalletOwnershipStatus, WalletSessionState } from '@dollarino/core';
import { getStoredWalletAddress, isDemoWalletAddress } from './api';

export interface SavedPersonalWallet {
  id: string;
  label: string;
  address: string;
  chain: ChainId;
  provider: WalletSessionState['provider'];
  customBalanceUsd: number;
  nativeBalanceHint?: string;
  isRealConnected?: boolean;
  ownershipStatus?: WalletOwnershipStatus;
  verifiedAt?: string;
  addedAt: string;
}

const STORAGE_KEY = 'dollarino_personal_wallets_v1';
export const DEFAULT_DEMO_WALLET_ID = 'w-default-trust';
export const DEFAULT_DEMO_WALLET_ADDRESS = '0x71C7656EC7ab88b098defB751B7401B5f6d8976F';

function getInitialDemoEntry(): SavedPersonalWallet {
  const stored = getStoredWalletAddress();
  const demoAddr = isDemoWalletAddress(stored) ? stored : DEFAULT_DEMO_WALLET_ADDRESS;
  return {
    id: DEFAULT_DEMO_WALLET_ID,
    label: 'کیف‌پول آزمایشی پیش‌فرض (دمو)',
    address: demoAddr,
    chain: 'bsc',
    provider: 'trust_wallet',
    customBalanceUsd: 1000,
    isRealConnected: false,
    ownershipStatus: 'demo',
    addedAt: new Date().toISOString(),
  };
}

export function isRealPersonalWallet(
  wallets: SavedPersonalWallet[],
  activeAddress?: string | null
): boolean {
  if (!activeAddress) return false;
  if (isDemoWalletAddress(activeAddress)) return false;
  const clean = activeAddress.trim().toLowerCase();
  const match = wallets.find((w) => w.address.toLowerCase() === clean);
  if (!match) {
    return (
      /^0x[a-f0-9]{40}$/.test(clean) ||
      /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(activeAddress.trim()) ||
      /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(activeAddress.trim())
    );
  }
  if (match.ownershipStatus === 'verified_owner') return true;
  if (match.isRealConnected === false || match.ownershipStatus === 'demo') return false;
  return match.isRealConnected === true;
}

export function loadPersonalWallets(): SavedPersonalWallet[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [getInitialDemoEntry()];
    const parsed = JSON.parse(raw) as SavedPersonalWallet[];
    if (!Array.isArray(parsed) || parsed.length === 0) return [getInitialDemoEntry()];
    return parsed.map((w) => {
      const isDemo = w.id === DEFAULT_DEMO_WALLET_ID || isDemoWalletAddress(w.address);
      return {
        ...w,
        isRealConnected: isDemo ? false : Boolean(w.isRealConnected ?? true),
        ownershipStatus: w.ownershipStatus || (isDemo ? 'demo' : 'watch_only'),
      };
    });
  } catch {
    return [getInitialDemoEntry()];
  }
}

export function savePersonalWallets(list: SavedPersonalWallet[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

export function upsertPersonalWallet(
  list: SavedPersonalWallet[],
  entry: Omit<SavedPersonalWallet, 'id' | 'addedAt'>
): SavedPersonalWallet[] {
  const cleanAddr = entry.address.trim();
  const isDemo = isDemoWalletAddress(cleanAddr);
  const idx = list.findIndex((w) => w.address.toLowerCase() === cleanAddr.toLowerCase());
  const isReal = isDemo ? false : (entry.isRealConnected ?? true);
  const safeBalance = Math.max(0, Number.isFinite(entry.customBalanceUsd) ? entry.customBalanceUsd : 0);
  const status: WalletOwnershipStatus =
    entry.ownershipStatus || (isDemo ? 'demo' : isReal ? 'verified_owner' : 'watch_only');

  if (idx >= 0) {
    const next = [...list];
    next[idx] = {
      ...next[idx],
      label: entry.label.trim() || next[idx].label,
      chain: entry.chain,
      provider: entry.provider,
      customBalanceUsd: safeBalance,
      nativeBalanceHint: entry.nativeBalanceHint ?? next[idx].nativeBalanceHint,
      isRealConnected: isReal,
      ownershipStatus: status,
      verifiedAt: entry.verifiedAt ?? next[idx].verifiedAt,
    };
    savePersonalWallets(next);
    return next;
  }
  const added: SavedPersonalWallet = {
    id: `w_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    label: entry.label.trim() || `کیف‌پول شخصی ${list.length + 1}`,
    address: cleanAddr,
    chain: entry.chain,
    provider: entry.provider,
    customBalanceUsd: safeBalance,
    nativeBalanceHint: entry.nativeBalanceHint,
    isRealConnected: isReal,
    ownershipStatus: status,
    verifiedAt: entry.verifiedAt,
    addedAt: new Date().toISOString(),
  };
  const next = [added, ...list];
  savePersonalWallets(next);
  return next;
}

export function removePersonalWallet(list: SavedPersonalWallet[], id: string): SavedPersonalWallet[] {
  if (list.length <= 1) return list;
  const next = list.filter((w) => w.id !== id);
  savePersonalWallets(next);
  return next;
}
