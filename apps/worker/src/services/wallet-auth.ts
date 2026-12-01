import { verifyMessage } from 'viem';
import type { ChainId, WalletOwnershipStatus } from '@dollarino/core';

export const DEMO_WALLET_ADDRESS_LOWER = '0x71c7656ec7ab88b098defb751b7401b5f6d8976f';

export function isDemoSandboxWalletAddress(addr: string): boolean {
  const clean = addr.trim().toLowerCase();
  if (!clean) return true;
  return clean === DEMO_WALLET_ADDRESS_LOWER || clean.startsWith('0xde00') || clean.startsWith('demo_');
}

export function isValidEvmAddress(addr: string): boolean {
  return /^0x[a-fA-F0-9]{40}$/.test(addr.trim());
}

export function isValidSolanaAddress(addr: string): boolean {
  const clean = addr.trim();
  if (clean.startsWith('0x')) return false;
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(clean)) return false;
  try {
    return decodeBase58(clean).length === 32;
  } catch {
    return false;
  }
}

export function isValidTronAddress(addr: string): boolean {
  const clean = addr.trim();
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(clean)) return false;
  try {
    const decoded = decodeBase58(clean);
    return decoded.length === 25 && decoded[0] === 0x41;
  } catch {
    return false;
  }
}

export function isRealOnChainWalletAddress(addr: string): boolean {
  const clean = addr.trim();
  if (!clean) return false;
  if (isDemoSandboxWalletAddress(clean)) return false;
  return isValidEvmAddress(clean) || isValidSolanaAddress(clean) || isValidTronAddress(clean);
}

export interface WalletAuthChallenge {
  nonce: string;
  walletAddress: string;
  walletKind: 'evm' | 'solana' | 'tron';
  chain: ChainId;
  purpose: 'ownership' | 'auto_trade';
  message: string;
  issuedAt: string;
  expiresAt: string;
  used: boolean;
}

export interface VerifiedWalletOwnership {
  walletAddress: string;
  walletKind: 'evm' | 'solana' | 'tron';
  ownershipStatus: WalletOwnershipStatus;
  purpose: 'ownership' | 'auto_trade';
  verifiedAt: string;
  verifiedChainId?: string;
  signaturePreview: string;
  provider?: string;
}

const NONCE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const activeChallenges = new Map<string, WalletAuthChallenge>();

function randomHex(byteLen: number): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const BASE58_MAP = new Map<string, number>(
  Array.from(BASE58_ALPHABET).map((ch, idx) => [ch, idx])
);

export function decodeBase58(input: string): Uint8Array {
  if (!input) return new Uint8Array(0);
  const bytes: number[] = [0];
  for (let i = 0; i < input.length; i++) {
    const val = BASE58_MAP.get(input[i]);
    if (val === undefined) throw new Error('Invalid Base58 character');
    let carry = val;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  for (let k = 0; k < input.length && input[k] === '1'; k++) {
    bytes.push(0);
  }
  return new Uint8Array(bytes.reverse());
}

export function encodeBase58(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  const digits = [0];
  for (let i = 0; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  let leadingZeros = '';
  for (let i = 0; i < bytes.length && bytes[i] === 0; i++) {
    leadingZeros += '1';
  }
  return (
    leadingZeros +
    digits
      .reverse()
      .map((d) => BASE58_ALPHABET[d])
      .join('')
  );
}

function decodeSolanaSignature(sig: string): Uint8Array {
  const clean = sig.trim();
  // 0x-prefixed hex (64 bytes = 128 hex chars)
  if (/^0x[a-fA-F0-9]{128}$/.test(clean)) {
    const out = new Uint8Array(64);
    for (let i = 0; i < 64; i++) {
      out[i] = parseInt(clean.slice(2 + i * 2, 4 + i * 2), 16);
    }
    return out;
  }
  // Base64 (commonly returned by mobile adapters)
  if (/^[A-Za-z0-9+/]+={0,2}$/.test(clean) && clean.length >= 84 && clean.length <= 92 && (clean.includes('+') || clean.includes('/') || clean.endsWith('='))) {
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    if (out.length === 64) return out;
  }
  // Base58 (standard Phantom / Trust Wallet Solana)
  const b58 = decodeBase58(clean);
  if (b58.length === 64) return b58;
  throw new Error(`Invalid Solana Ed25519 signature length (${b58.length} bytes, expected 64)`);
}

function normalizeAddrKey(address: string): string {
  const clean = address.trim();
  return clean.startsWith('0x') ? clean.toLowerCase() : clean;
}

function pruneExpiredChallenges(): void {
  const now = Date.now();
  for (const [k, ch] of activeChallenges.entries()) {
    if (Date.parse(ch.expiresAt) < now || ch.used) {
      activeChallenges.delete(k);
    }
  }
}

/**
 * Issues a single-use cryptographic ownership challenge (EIP-4361 / SIWE style for EVM,
 * plain UTF-8 challenge for Solana Ed25519). Zero gas, zero on-chain transaction.
 */
export function issueWalletAuthChallenge(params: {
  walletAddress: string;
  chain?: ChainId;
  domain?: string;
  purpose?: 'ownership' | 'auto_trade';
  maxPerTradeUsd?: number;
  dailyLimitUsd?: number;
}): WalletAuthChallenge {
  pruneExpiredChallenges();
  const cleanAddr = params.walletAddress.trim();
  const isEvm = isValidEvmAddress(cleanAddr);
  const isTron = !isEvm && isValidTronAddress(cleanAddr);
  const isSol = !isEvm && !isTron && isValidSolanaAddress(cleanAddr);

  if (!isEvm && !isSol && !isTron) {
    throw new Error('آدرس کیف‌پول معتبر نیست (باید آدرس استاندارد EVM 0x، Solana Base58 یا Tron T... باشد).');
  }

  const walletKind: 'evm' | 'solana' | 'tron' = isEvm ? 'evm' : isTron ? 'tron' : 'solana';
  const chain: ChainId = params.chain || (isTron ? 'tron' : isSol ? 'solana' : 'bsc');
  const purpose = params.purpose || 'ownership';
  const domain = (params.domain || 'dollarino.app').replace(/[^a-zA-Z0-9.-:]/g, '').slice(0, 80) || 'dollarino.app';
  const nonce = randomHex(16);
  const issuedAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + NONCE_TTL_MS).toISOString();

  const chainLabel = walletKind === 'evm' ? 'Ethereum/BNB (EVM)' : walletKind === 'tron' ? 'Tron (TRX)' : 'Solana (SOL)';
  const scopeLines =
    purpose === 'auto_trade'
      ? [
          'Dollarino Non-Custodial Auto-Trade Session Authorization.',
          'Scope: Automated Copy-Trade & DEX Radar Swaps ONLY (Withdrawals are strictly BLOCKED).',
          `Chains: SOLANA, ETHEREUM, TRON, BSC`,
          `Max Per Trade: $${params.maxPerTradeUsd ?? 50} | Daily Limit: $${params.dailyLimitUsd ?? 250}`,
          'Zero gas fee. You can revoke this permission anytime with 1 tap.',
        ]
      : [
          'Dollarino Non-Custodial Wallet Ownership Verification.',
          'This signature only proves you own this wallet — NO gas fee and NO fund transfer.',
        ];

  const message = [
    `${domain} wants you to sign in with your ${chainLabel} wallet:`,
    cleanAddr,
    '',
    ...scopeLines,
    '',
    `URI: https://${domain}`,
    `Chain: ${chain.toUpperCase()}`,
    `Nonce: ${nonce}`,
    `Issued At: ${issuedAt}`,
    `Expiration Time: ${expiresAt}`,
  ].join('\n');

  const challenge: WalletAuthChallenge = {
    nonce,
    walletAddress: cleanAddr,
    walletKind,
    chain,
    purpose,
    message,
    issuedAt,
    expiresAt,
    used: false,
  };

  activeChallenges.set(nonce, challenge);
  return challenge;
}

/**
 * Cryptographically verifies a signed challenge message using:
 *  - EVM: viem `verifyMessage` (real secp256k1 EIP-191 ecrecover)
 *  - Solana: native WebCrypto Ed25519 signature verification
 */
export async function verifyWalletAuthSignature(params: {
  walletAddress: string;
  nonce: string;
  signature: string;
  message?: string;
  chainIdHex?: string;
  provider?: string;
}): Promise<{ ok: true; record: VerifiedWalletOwnership } | { ok: false; error: string }> {
  const cleanAddr = params.walletAddress.trim();
  const nonce = (params.nonce || '').trim();
  const signature = (params.signature || '').trim();

  if (!cleanAddr || !nonce || !signature) {
    return { ok: false, error: 'آدرس، nonce و امضای رمزنگاری‌شده هر سه الزامی هستند.' };
  }

  const challenge = activeChallenges.get(nonce);
  if (!challenge) {
    return { ok: false, error: 'کد چالش (Nonce) یافت نشد یا منقضی شده است — لطفاً مجدد درخواست امضا دهید.' };
  }
  if (challenge.used) {
    return { ok: false, error: 'این چالش امنیتی قبلاً مصرف شده است (حفاظت در برابر Replay Attack).' };
  }
  if (Date.now() > Date.parse(challenge.expiresAt)) {
    activeChallenges.delete(nonce);
    return { ok: false, error: 'مهلت زمانی امضا (۱۰ دقیقه) تمام شده است — مجدد تلاش کنید.' };
  }
  if (normalizeAddrKey(challenge.walletAddress) !== normalizeAddrKey(cleanAddr)) {
    return { ok: false, error: 'آدرس کیف‌پول با آدرس ثبت‌شده در چالش مطابقت ندارد.' };
  }

  const msgToVerify = challenge.message;
  if (params.message && params.message !== msgToVerify) {
    return { ok: false, error: 'متن پیام امضاشده با چالش صادرشده از سرور یکسان نیست.' };
  }

  let valid = false;
  try {
    if (challenge.walletKind === 'evm') {
      if (!/^0x[a-fA-F0-9]{130}$/.test(signature)) {
        return { ok: false, error: 'فرمت امضای EIP-191 نامعتبر است (باید 65 بایت هگز با پیشوند 0x باشد).' };
      }
      valid = await verifyMessage({
        address: cleanAddr as `0x${string}`,
        message: msgToVerify,
        signature: signature as `0x${string}`,
      });
    } else if (challenge.walletKind === 'tron') {
      // Tron TIP-191 (`signMessageV2`) produces a 65-byte secp256k1 signature (hex)
      const hexSig = signature.startsWith('0x') ? signature : `0x${signature}`;
      if (!/^0x[a-fA-F0-9]{130}$/.test(hexSig)) {
        return { ok: false, error: 'فرمت امضای ترون (TIP-191) نامعتبر است (باید 65 بایت هگز باشد).' };
      }
      // Recover EVM-equivalent 20-byte address from Tron Base58Check (strip 0x41 prefix and 4-byte checksum)
      const decoded = decodeBase58(cleanAddr);
      const evmHexAddr = ('0x' +
        Array.from(decoded.slice(1, 21), (b) => b.toString(16).padStart(2, '0')).join('')) as `0x${string}`;
      // Try TIP-191 & EIP-191 recovery via viem
      const { keccak256, recoverAddress, toBytes } = await import('viem');
      const msgBytes = toBytes(msgToVerify);
      const tronPrefix = toBytes(`\x19TRON Signed Message:\n${msgBytes.length}`);
      const combined = new Uint8Array(tronPrefix.length + msgBytes.length);
      combined.set(tronPrefix, 0);
      combined.set(msgBytes, tronPrefix.length);
      const digest = keccak256(combined);
      try {
        const recovered = await recoverAddress({ hash: digest, signature: hexSig as `0x${string}` });
        valid = recovered.toLowerCase() === evmHexAddr.toLowerCase();
      } catch {
        valid = false;
      }
      if (!valid) {
        valid = await verifyMessage({
          address: evmHexAddr,
          message: msgToVerify,
          signature: hexSig as `0x${string}`,
        }).catch(() => false);
      }
    } else {
      const pubBytes = decodeBase58(cleanAddr);
      const sigBytes = decodeSolanaSignature(signature);
      const pubKey = await crypto.subtle.importKey('raw', pubBytes as BufferSource, 'Ed25519', false, ['verify']);
      const msgBytes = new TextEncoder().encode(msgToVerify);
      valid = await crypto.subtle.verify('Ed25519', pubKey, sigBytes as BufferSource, msgBytes as BufferSource);
    }
  } catch (err) {
    return {
      ok: false,
      error: `خطای بررسی رمزنگاری امضا: ${err instanceof Error ? err.message : 'Invalid signature'}`,
    };
  }

  if (!valid) {
    return {
      ok: false,
      error: 'امضای رمزنگاری‌شده با آدرس این کیف‌پول مطابقت ندارد (تایید مالکیت رد شد).',
    };
  }

  // Single-use nonce consumption (anti-replay)
  challenge.used = true;
  activeChallenges.delete(nonce);

  const verifiedAt = new Date().toISOString();
  const record: VerifiedWalletOwnership = {
    walletAddress: cleanAddr,
    walletKind: challenge.walletKind,
    ownershipStatus: 'verified_owner',
    purpose: challenge.purpose,
    verifiedAt,
    verifiedChainId: params.chainIdHex || challenge.chain,
    signaturePreview: `${signature.slice(0, 12)}…${signature.slice(-8)}`,
    provider: params.provider,
  };

  return { ok: true, record };
}
