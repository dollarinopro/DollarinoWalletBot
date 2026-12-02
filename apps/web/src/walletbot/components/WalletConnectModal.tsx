import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Coins,
  Copy,
  ExternalLink,
  Eye,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  QrCode,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import type {
  ChainId,
  CoreWalletChainId,
  LiveOnChainSwapBuild,
  WalletMultiChainAsset,
  WalletOwnershipStatus,
  WalletSessionState,
} from '@dollarino/core';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import { api } from '../lib/api';
import { fmtUsd, shortAddr } from '../lib/format';
import type { SavedPersonalWallet } from '../lib/walletBook';
import {
  COMPATIBLE_WALLETS,
  buildWalletDeepLink,
  isMobileDevice,
  mapChainIdHexToChain,
  resolveInjectedEvmProvider,
  resolveInjectedSolanaProvider,
  resolveInjectedTronProvider,
  sendEvmOnChainTx,
  sendSolanaSerializedSwapTx,
  signEvmPersonalMessage,
  signSolanaOwnershipMessage,
  signTronOwnershipMessage,
  type CompatibleWalletId,
  type CompatibleWalletMeta,
  type Eip6963ProviderDetail,
} from '../lib/web3';
import { ChainLogo, WalletLogo } from './BrandLogos';
import { ChainBadge } from './CoinIcon';

interface Props {
  open: boolean;
  lang: Lang;
  activeAddress: string;
  session?: WalletSessionState | null;
  wallets: SavedPersonalWallet[];
  initialTab?: 'list' | 'add' | 'assets' | 'swap';
  requireForLiveNotice?: boolean;
  onClose: () => void;
  onActivateWallet: (wallet: SavedPersonalWallet, forceUpdateBalance?: boolean) => Promise<void>;
  onAddAndActivateWallet: (wallet: Omit<SavedPersonalWallet, 'id' | 'addedAt'>) => Promise<void>;
  onRemoveWallet: (id: string) => void;
  onSyncSession?: () => Promise<void>;
}

const CORE_CHAINS: Array<{ id: CoreWalletChainId; labelFa: string; labelEn: string }> = [
  { id: 'solana', labelFa: 'سولانا', labelEn: 'Solana' },
  { id: 'ethereum', labelFa: 'اتریوم', labelEn: 'Ethereum' },
  { id: 'tron', labelFa: 'ترون', labelEn: 'Tron' },
  { id: 'bsc', labelFa: 'بایننس', labelEn: 'BNB' },
];

const SWAP_PRESETS: Record<
  Exclude<ChainId, 'tron'>,
  Array<{ symbol: string; name: string; address: string }>
> = {
  bsc: [
    { symbol: 'WBNB', name: 'Wrapped BNB', address: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c' },
    { symbol: 'CAKE', name: 'PancakeSwap', address: '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82' },
    { symbol: 'USDT', name: 'Tether USD', address: '0x55d398326f99059fF775485246999027B3197955' },
  ],
  ethereum: [
    { symbol: 'WETH', name: 'Wrapped ETH', address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2' },
    { symbol: 'PEPE', name: 'Pepe', address: '0x6982508145454Ce325dDbE47a25d4ec3d2311933' },
  ],
  base: [
    { symbol: 'WETH', name: 'Base WETH', address: '0x4200000000000000000000000000000000000006' },
    { symbol: 'AERO', name: 'Aerodrome', address: '0x940181a94A35A4569E4529A3CDfB74e38FD98631' },
  ],
  arbitrum: [
    { symbol: 'WETH', name: 'Arb WETH', address: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1' },
    { symbol: 'ARB', name: 'Arbitrum', address: '0x912CE59144191C1204E64559FE8253a0e49E6548' },
  ],
  solana: [
    { symbol: 'SOL', name: 'Wrapped SOL', address: 'So11111111111111111111111111111111111111112' },
    { symbol: 'JUP', name: 'Jupiter', address: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN' },
  ],
};

function RealScannableQr({ value, alt }: { value: string; alt: string }) {
  const [dataUrl, setDataUrl] = useState<string>('');
  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, {
      width: 184,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [value]);

  if (!dataUrl) {
    return (
      <div className="w-[152px] h-[152px] rounded-xl bg-white border border-slate-200 flex items-center justify-center shrink-0">
        <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
      </div>
    );
  }
  return (
    <img
      src={dataUrl}
      alt={alt}
      width={152}
      height={152}
      data-qr-value={value}
      className="w-[152px] h-[152px] rounded-xl bg-white p-1.5 border border-slate-200 shadow-sm shrink-0"
    />
  );
}

function OwnershipBadge({ status, lang }: { status?: WalletOwnershipStatus; lang: Lang }) {
  if (status === 'verified_owner') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/35">
        <ShieldCheck className="w-3 h-3" />
        {t(lang, 'امضا تایید شده ✓', 'Signed ✓')}
      </span>
    );
  }
  if (status === 'watch_only') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/35">
        <Eye className="w-3 h-3" />
        {t(lang, 'مشاهده‌ای', 'Watch-Only')}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-slate-500/15 text-sub border border-[var(--line)]">
      {t(lang, 'دمو', 'Demo')}
    </span>
  );
}

export const WalletConnectModal: React.FC<Props> = ({
  open,
  lang,
  activeAddress,
  session,
  wallets,
  initialTab = 'list',
  requireForLiveNotice = false,
  onClose,
  onActivateWallet,
  onAddAndActivateWallet,
  onRemoveWallet,
  onSyncSession,
}) => {
  const isFa = lang === 'fa';
  const [tab, setTab] = useState<'list' | 'assets' | 'swap'>(
    initialTab === 'assets' ? 'assets' : initialTab === 'swap' ? 'swap' : 'list'
  );
  const [discovered, setDiscovered] = useState<Eip6963ProviderDetail[]>([]);
  const [connectingWalletId, setConnectingWalletId] = useState<CompatibleWalletId | null>(null);
  const [deepLinkFallback, setDeepLinkFallback] = useState<CompatibleWalletMeta | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'info' | 'success' | 'error'; text: string } | null>(null);
  const [showWatchOnly, setShowWatchOnly] = useState(false);
  const [watchAddr, setWatchAddr] = useState('');
  const [watchChain, setWatchChain] = useState<CoreWalletChainId>('bsc');
  const [watchBusy, setWatchBusy] = useState(false);

  // Assets tab (>= $0.10 filter + 4 core chains)
  const [walletAssets, setWalletAssets] = useState<WalletMultiChainAsset[]>([]);
  const [assetsLoading, setAssetsLoading] = useState(false);
  const [onChainTotalUsd, setOnChainTotalUsd] = useState(0);
  const [filteredDustCount, setFilteredDustCount] = useState(0);
  const [assetsChains, setAssetsChains] = useState<ChainId[]>([]);
  const [assetsPriceSource, setAssetsPriceSource] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [showChainLinker, setShowChainLinker] = useState(false);
  const [linkSol, setLinkSol] = useState('');
  const [linkEth, setLinkEth] = useState('');
  const [linkTron, setLinkTron] = useState('');
  const [linkBsc, setLinkBsc] = useState('');
  const [savingLinks, setSavingLinks] = useState(false);

  // Swap tab
  const [swapChain, setSwapChain] = useState<Exclude<ChainId, 'tron'>>(() =>
    !activeAddress.startsWith('0x') && !activeAddress.startsWith('T') ? 'solana' : 'bsc'
  );
  const [swapPayWith, setSwapPayWith] = useState<'usdt' | 'usdc' | 'native' | 'custom'>('usdt');
  const [swapCustomInput, setSwapCustomInput] = useState<{ address: string; symbol: string; decimals: number } | null>(null);
  const [swapTokenOut, setSwapTokenOut] = useState(() =>
    !activeAddress.startsWith('0x') && !activeAddress.startsWith('T')
      ? SWAP_PRESETS.solana[0].address
      : SWAP_PRESETS.bsc[0].address
  );
  const [swapTokenSymbol, setSwapTokenSymbol] = useState(() =>
    !activeAddress.startsWith('0x') && !activeAddress.startsWith('T')
      ? SWAP_PRESETS.solana[0].symbol
      : SWAP_PRESETS.bsc[0].symbol
  );
  const [swapAmountUsd, setSwapAmountUsd] = useState('10');
  const [swapBuilding, setSwapBuilding] = useState(false);
  const [swapSending, setSwapSending] = useState(false);
  const [swapBuilt, setSwapBuilt] = useState<LiveOnChainSwapBuild | null>(null);
  const [swapTxHash, setSwapTxHash] = useState<{ hash: string; explorerUrl: string; status: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab === 'assets' ? 'assets' : initialTab === 'swap' ? 'swap' : 'list');
    setStatusMsg(null);
    setDeepLinkFallback(null);
    const found: Eip6963ProviderDetail[] = [];
    const onAnnounce = (ev: Event) => {
      const detail = (ev as CustomEvent<Eip6963ProviderDetail>).detail;
      if (detail?.info?.uuid && detail?.provider && !found.some((x) => x.info.uuid === detail.info.uuid)) {
        found.push(detail);
        setDiscovered([...found]);
      }
    };
    window.addEventListener('eip6963:announceProvider', onAnnounce);
    window.dispatchEvent(new Event('eip6963:requestProvider'));
    return () => {
      window.removeEventListener('eip6963:announceProvider', onAnnounce);
    };
  }, [open, initialTab]);

  useEffect(() => {
    if (!open || !session?.linkedChains) return;
    setLinkSol(session.linkedChains.solana || '');
    setLinkEth(session.linkedChains.ethereum || '');
    setLinkTron(session.linkedChains.tron || '');
    setLinkBsc(session.linkedChains.bsc || '');
  }, [open, session?.linkedChains]);

  const loadMultiChainAssets = async (addr: string, syncBalance = false) => {
    if (!addr || addr.length < 18) return;
    setAssetsLoading(true);
    try {
      const res = await api.getWalletAssets(addr, syncBalance);
      setWalletAssets(res.assets || []);
      setOnChainTotalUsd(res.onChainTotalUsd ?? res.totalUsd ?? 0);
      setFilteredDustCount(res.filteredDustCount ?? 0);
      setAssetsChains(res.chainsScanned || []);
      setAssetsPriceSource(res.priceSource || '');
      if (syncBalance && onSyncSession) await onSyncSession();
    } catch (e) {
      setStatusMsg({
        kind: 'error',
        text: e instanceof Error ? e.message : t(lang, 'خطا در اسکن دارایی‌های کیف‌پول', 'Failed scanning wallet assets'),
      });
    } finally {
      setAssetsLoading(false);
    }
  };

  useEffect(() => {
    if (open && tab === 'assets' && activeAddress) {
      void loadMultiChainAssets(activeAddress, false);
    }
  }, [open, tab, activeAddress]);

  const activeWalletObj = useMemo(
    () => wallets.find((w) => w.address.toLowerCase() === activeAddress.toLowerCase()),
    [wallets, activeAddress]
  );

  // Direct 1-tap connection handler for ANY wallet card in the clean icon grid!
  const handleSelectWallet = async (meta: CompatibleWalletMeta) => {
    setStatusMsg(null);
    setDeepLinkFallback(null);
    setConnectingWalletId(meta.id);

    try {
      // WalletConnect -> show direct QR / deep link launcher
      if (meta.id === 'walletconnect') {
        setDeepLinkFallback(meta);
        setConnectingWalletId(null);
        return;
      }

      // 1) TRONLink direct connection
      if (meta.id === 'tronlink') {
        const tronResolved = resolveInjectedTronProvider();
        if (!tronResolved) {
          if (isMobileDevice()) {
            window.location.href = buildWalletDeepLink('tronlink');
          }
          setDeepLinkFallback(meta);
          return;
        }
        if (tronResolved.tronLink?.request) {
          await tronResolved.tronLink.request({ method: 'tron_requestAccounts' }).catch(() => {});
        }
        const tronWeb = tronResolved.tronLink?.tronWeb || tronResolved.tronWeb;
        const addr = tronWeb?.defaultAddress?.base58;
        if (!addr || !addr.startsWith('T')) {
          throw new Error(t(lang, 'لطفاً TronLink را باز کرده و اتصال حساب را تایید کنید.', 'Unlock TronLink and approve connection.'));
        }
        const { challenge } = await api.requestWalletAuthNonce(addr, 'tron', {
          purpose: 'auto_trade',
          maxPerTradeUsd: 50,
          dailyLimitUsd: 250,
        });
        setStatusMsg({
          kind: 'info',
          text: t(lang, 'لطفاً درخواست تایید مالکیت و مجوز ترید خودکار را داخل TronLink امضا کنید (بدون کارمزد)...', 'Sign ownership & auto-trade authorization in TronLink (zero gas)...'),
        });
        const sig = await signTronOwnershipMessage(tronWeb!, challenge.message);
        const verified = await api.verifyWalletAuthSignature({
          walletAddress: addr,
          nonce: challenge.nonce,
          signature: sig,
          message: challenge.message,
          provider: 'tron_injected',
          chainType: 'tron',
          syncOnChainBalance: true,
          grantAutoTrade: true,
          linkedChains: { tron: addr },
        });
        await onAddAndActivateWallet({
          label: 'TronLink (TRX)',
          address: addr,
          chain: 'tron',
          provider: 'tron_injected',
          ownershipStatus: 'verified_owner',
          verifiedAt: verified.ownership.verifiedAt,
          customBalanceUsd: verified.liveOnChainUsd,
          nativeBalanceHint: 'TRX · TRC-20',
        });
        if (onSyncSession) await onSyncSession();
        setStatusMsg({
          kind: 'success',
          text: t(lang, `TronLink متصل شد ✓ | دسترسی ترید خودکار فعال | موجودی زنده: ${fmtUsd(verified.liveOnChainUsd, 2)}`, `TronLink connected ✓ | Auto-Trade authorized | Live: ${fmtUsd(verified.liveOnChainUsd, 2)}`),
        });
        setTab('assets');
        void loadMultiChainAssets(addr, false);
        return;
      }

      // 2) Phantom / Solana-first wallet
      if (meta.id === 'phantom') {
        const solResolved = resolveInjectedSolanaProvider('phantom');
        if (!solResolved) {
          if (isMobileDevice()) {
            window.location.href = buildWalletDeepLink('phantom');
          }
          setDeepLinkFallback(meta);
          return;
        }
        const resp = await solResolved.provider.connect();
        const pub = resp?.publicKey?.toString?.() || solResolved.provider.publicKey?.toString?.();
        if (!pub) throw new Error(t(lang, 'آدرس سولانا از Phantom دریافت نشد.', 'No Solana address returned by Phantom.'));
        const { challenge } = await api.requestWalletAuthNonce(pub, 'solana', {
          purpose: 'auto_trade',
          maxPerTradeUsd: 50,
          dailyLimitUsd: 250,
        });
        setStatusMsg({
          kind: 'info',
          text: t(lang, 'درخواست تایید مالکیت و مجوز ترید خودکار داخل Phantom ارسال شد (بدون کارمزد)...', 'Sign ownership & auto-trade permission in Phantom (zero gas)...'),
        });
        const sig = await signSolanaOwnershipMessage(solResolved.provider, challenge.message);
        const verified = await api.verifyWalletAuthSignature({
          walletAddress: pub,
          nonce: challenge.nonce,
          signature: sig,
          message: challenge.message,
          provider: 'solana_injected',
          chainType: 'solana',
          syncOnChainBalance: true,
          grantAutoTrade: true,
          linkedChains: { solana: pub },
        });
        await onAddAndActivateWallet({
          label: 'Phantom (SOL)',
          address: pub,
          chain: 'solana',
          provider: 'solana_injected',
          ownershipStatus: 'verified_owner',
          verifiedAt: verified.ownership.verifiedAt,
          customBalanceUsd: verified.liveOnChainUsd,
          nativeBalanceHint: 'SOL · SPL',
        });
        if (onSyncSession) await onSyncSession();
        setStatusMsg({
          kind: 'success',
          text: t(lang, `Phantom متصل شد ✓ | مجوز ترید خودکار فعال | موجودی زنده: ${fmtUsd(verified.liveOnChainUsd, 2)}`, `Phantom connected ✓ | Auto-Trade authorized | Live: ${fmtUsd(verified.liveOnChainUsd, 2)}`),
        });
        setTab('assets');
        void loadMultiChainAssets(pub, false);
        return;
      }

      // 3) Trust Wallet, MetaMask, OKX, Bitget, SafePal, Coinbase, Rabby, Rainbow, TokenPocket (Multi-Chain EVM + auto-link SOL & TRX!)
      const evmResolved = resolveInjectedEvmProvider(meta.id, discovered);
      if (!evmResolved) {
        // On mobile browser outside the wallet app -> IMMEDIATELY open the selected wallet app directly!
        if (isMobileDevice()) {
          window.location.href = buildWalletDeepLink(meta.id);
        }
        setDeepLinkFallback(meta);
        return;
      }

      const accounts = (await evmResolved.provider.request({ method: 'eth_requestAccounts' })) as string[];
      const evmAddr = accounts?.[0];
      if (!evmAddr || !/^0x[a-fA-F0-9]{40}$/.test(evmAddr)) {
        throw new Error(t(lang, 'آدرس معتبر از کیف‌پول دریافت نشد.', 'No valid address returned by wallet.'));
      }

      const chainIdHex = (await evmResolved.provider.request({ method: 'eth_chainId' }).catch(() => '0x38')) as string;
      const detectedChain = mapChainIdHexToChain(chainIdHex);

      // Automatically link Solana & Tron addresses if exposed inside the same multi-chain wallet (e.g. Trust Wallet / OKX / Bitget)
      const linkedChains: Partial<Record<CoreWalletChainId, string>> = {
        ethereum: evmAddr,
        bsc: evmAddr,
      };
      try {
        const solCompanion = resolveInjectedSolanaProvider(meta.id);
        if (solCompanion) {
          const solConn = await solCompanion.provider.connect().catch(() => null);
          const solPub = solConn?.publicKey?.toString?.() || solCompanion.provider.publicKey?.toString?.();
          if (solPub && !solPub.startsWith('0x')) linkedChains.solana = solPub;
        }
      } catch {
        // optional companion chain
      }
      try {
        const tronCompanion = resolveInjectedTronProvider();
        const tronAddr = tronCompanion?.tronWeb?.defaultAddress?.base58;
        if (tronAddr && tronAddr.startsWith('T')) linkedChains.tron = tronAddr;
      } catch {
        // optional companion chain
      }

      const { challenge } = await api.requestWalletAuthNonce(evmAddr, detectedChain, {
        purpose: 'auto_trade',
        maxPerTradeUsd: 50,
        dailyLimitUsd: 250,
      });

      setStatusMsg({
        kind: 'info',
        text: t(
          lang,
          `درخواست امضای تایید مالکیت و مجوز ترید خودکار داخل ${evmResolved.name} باز شد — بدون گس و بدون امکان برداشت...`,
          `Sign ownership & auto-trade authorization inside ${evmResolved.name} (zero gas, swap-only)...`
        ),
      });

      const signature = await signEvmPersonalMessage(evmResolved.provider, evmAddr, challenge.message);
      const verified = await api.verifyWalletAuthSignature({
        walletAddress: evmAddr,
        nonce: challenge.nonce,
        signature,
        message: challenge.message,
        chainIdHex,
        provider: evmResolved.walletProviderType,
        chainType: 'multichain',
        syncOnChainBalance: true,
        grantAutoTrade: true,
        linkedChains,
      });

      await onAddAndActivateWallet({
        label: evmResolved.name,
        address: evmAddr,
        chain: detectedChain,
        provider: evmResolved.walletProviderType,
        ownershipStatus: 'verified_owner',
        verifiedAt: verified.ownership.verifiedAt,
        customBalanceUsd: verified.liveOnChainUsd,
        nativeBalanceHint: 'SOL · ETH · TRX · BNB',
      });
      if (onSyncSession) await onSyncSession();

      setStatusMsg({
        kind: 'success',
        text: t(
          lang,
          `${evmResolved.name} متصل شد ✓ | دسترسی ترید خودکار فعال | موجودی زنده: ${fmtUsd(verified.liveOnChainUsd, 2)}`,
          `${evmResolved.name} connected ✓ | Auto-Trade authorized | Live: ${fmtUsd(verified.liveOnChainUsd, 2)}`
        ),
      });
      setTab('assets');
      void loadMultiChainAssets(evmAddr, false);
    } catch (err) {
      const code = (err as { code?: number })?.code;
      setStatusMsg({
        kind: 'error',
        text:
          code === 4001
            ? t(lang, 'درخواست اتصال یا امضا توسط شما رد شد.', 'Connection or signature was rejected.')
            : err instanceof Error
              ? err.message
              : t(lang, 'خطا در برقراری اتصال با کیف‌پول.', 'Wallet connection failed.'),
      });
    } finally {
      setConnectingWalletId(null);
    }
  };

  const handleToggleAutoTradePermission = async () => {
    if (!session) return;
    setAuthBusy(true);
    setStatusMsg(null);
    try {
      if (session.autoTradePermission?.authorized) {
        await api.revokeAutoTrade();
        if (onSyncSession) await onSyncSession();
        setStatusMsg({
          kind: 'info',
          text: t(lang, 'دسترسی ترید خودکار با موفقیت لغو شد.', 'Auto-Trade permission revoked.'),
        });
      } else {
        await api.authorizeAutoTrade({
          authorized: true,
          maxPerTradeUsd: session.autoTradePermission?.maxPerTradeUsd ?? 50,
          dailyLimitUsd: session.autoTradePermission?.dailyLimitUsd ?? 250,
          chains: ['solana', 'ethereum', 'tron', 'bsc'],
          walletProvider: activeWalletObj?.label || session.provider,
        });
        if (onSyncSession) await onSyncSession();
        setStatusMsg({
          kind: 'success',
          text: t(lang, 'دسترسی ترید خودکار برای ۴ شبکه SOL · ETH · TRX · BNB فعال شد ✓ (برداشت کاملاً مسدود)', 'Auto-Trade permission granted for SOL · ETH · TRX · BNB ✓'),
        });
      }
    } catch (e) {
      setStatusMsg({ kind: 'error', text: e instanceof Error ? e.message : 'Failed' });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSaveLinkedChains = async () => {
    setSavingLinks(true);
    try {
      await api.updateLinkedChains({
        solana: linkSol.trim() || undefined,
        ethereum: linkEth.trim() || undefined,
        tron: linkTron.trim() || undefined,
        bsc: linkBsc.trim() || undefined,
      });
      if (onSyncSession) await onSyncSession();
      setShowChainLinker(false);
      await loadMultiChainAssets(activeAddress, true);
      setStatusMsg({
        kind: 'success',
        text: t(lang, 'آدرس‌های ۴ شبکه اصلی همگام و موجودی کامل استعلام شد ✓', '4 core networks synced & rescanned ✓'),
      });
    } catch (e) {
      setStatusMsg({ kind: 'error', text: e instanceof Error ? e.message : 'Save failed' });
    } finally {
      setSavingLinks(false);
    }
  };

  const handleAddWatchOnly = async () => {
    const clean = watchAddr.trim();
    if (clean.length < 26) {
      setStatusMsg({ kind: 'error', text: t(lang, 'آدرس کیف‌پول معتبر وارد کنید.', 'Enter a valid wallet address.') });
      return;
    }
    setWatchBusy(true);
    setStatusMsg(null);
    try {
      const res = await api.inspectWalletBalance(clean, watchChain);
      await onAddAndActivateWallet({
        label: `مشاهده‌ای (${watchChain.toUpperCase()})`,
        address: clean,
        chain: watchChain,
        provider: 'watch_demo',
        ownershipStatus: 'watch_only',
        customBalanceUsd: res.estimatedUsd,
        nativeBalanceHint: `${res.nativeBalance} ${res.nativeSymbol}`,
      });
      setWatchAddr('');
      setShowWatchOnly(false);
      setTab('assets');
      void loadMultiChainAssets(clean, false);
    } catch (e) {
      setStatusMsg({ kind: 'error', text: e instanceof Error ? e.message : 'Inspect failed' });
    } finally {
      setWatchBusy(false);
    }
  };

  const handleBuildLiveSwap = async () => {
    setSwapBuilding(true);
    setSwapBuilt(null);
    setSwapTxHash(null);
    setStatusMsg(null);
    try {
      const amt = Math.max(1, Number(swapAmountUsd) || 10);
      const res = await api.buildLiveSwapTx({
        walletAddress: activeAddress,
        chain: swapChain,
        tokenOutAddress: swapTokenOut.trim(),
        tokenOutSymbol: swapTokenSymbol.trim() || undefined,
        amountUsd: amt,
        payWith: swapPayWith,
        inputTokenAddress: swapPayWith === 'custom' ? swapCustomInput?.address : undefined,
        inputTokenSymbol: swapPayWith === 'custom' ? swapCustomInput?.symbol : undefined,
        inputTokenDecimals: swapPayWith === 'custom' ? swapCustomInput?.decimals : undefined,
        slippageBps: 150,
      });
      setSwapBuilt(res.tx);
    } catch (err) {
      setStatusMsg({ kind: 'error', text: err instanceof Error ? err.message : 'Swap build failed' });
    } finally {
      setSwapBuilding(false);
    }
  };

  const handleBroadcastLiveSwap = async () => {
    if (!swapBuilt) return;
    setSwapSending(true);
    setStatusMsg(null);
    try {
      let txHash = '';
      if (swapChain === 'solana') {
        if (!swapBuilt.solanaSwapTransactionBase64) {
          throw new Error(t(lang, 'تراکنش سولانا آماده نیست.', 'Solana swap transaction missing.'));
        }
        txHash = await sendSolanaSerializedSwapTx(swapBuilt.solanaSwapTransactionBase64);
      } else {
        const resolved = resolveInjectedEvmProvider('any', discovered);
        if (!resolved) {
          throw new Error(t(lang, 'هیچ کیف‌پول EVM در مرورگر شناسایی نشد.', 'No EVM wallet extension detected.'));
        }
        if (swapBuilt.needsApproval && swapBuilt.approveTx) {
          await sendEvmOnChainTx(resolved.provider, activeAddress, swapChain, swapBuilt.approveTx);
        }
        if (!swapBuilt.swapTx) throw new Error('Swap payload missing');
        txHash = await sendEvmOnChainTx(resolved.provider, activeAddress, swapChain, swapBuilt.swapTx);
      }
      const recRes = await api
        .verifyLiveTxReceipt({ chain: swapChain, txHash })
        .catch(() => ({ receipt: { txHash, status: 'pending' as const, explorerUrl: `${swapBuilt.explorerBaseUrl}/tx/${txHash}` } }));
      const rec = 'receipt' in recRes ? recRes.receipt : recRes;
      setSwapTxHash({ hash: txHash, explorerUrl: rec.explorerUrl, status: rec.status });
      void loadMultiChainAssets(activeAddress, true);
    } catch (err) {
      const code = (err as { code?: number })?.code;
      setStatusMsg({
        kind: 'error',
        text: code === 4001 ? t(lang, 'تراکنش توسط شما لغو شد.', 'Transaction rejected.') : err instanceof Error ? err.message : 'Broadcast failed',
      });
    } finally {
      setSwapSending(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const autoTradeOn = Boolean(session?.autoTradePermission?.authorized);
  const deepLinkUrl = deepLinkFallback ? buildWalletDeepLink(deepLinkFallback.id) : '';

  const modalContent = (
    <div
      dir={isFa ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/55 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-[540px] max-h-[92dvh] overflow-y-auto panel-elevated rounded-t-[28px] sm:rounded-[28px] shadow-2xl border border-[var(--line-strong)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Clean Compact Header */}
        <div className="sticky top-0 z-10 px-4 sm:px-5 pt-4 pb-3 border-b border-[var(--line)] bg-[var(--panel)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <WalletLogo wallet="universal" size={34} />
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-black text-main truncate">
                  {t(lang, 'اتصال کیف‌پول', 'Connect Wallet')}
                </h2>
                <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                  {CORE_CHAINS.map((c) => (
                    <span
                      key={c.id}
                      className="inline-flex items-center gap-1 text-[10px] font-bold text-sub"
                    >
                      <ChainLogo chain={c.id} size={13} />
                      <span>{isFa ? c.labelFa : c.labelEn}</span>
                    </span>
                  ))}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-8 h-8 rounded-full surface-soft hover:bg-[var(--soft)] grid place-items-center text-sub hover:text-main shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Minimal 3-Tab Switcher — always side-by-side in 3 equal columns! */}
          <div className="grid grid-cols-3 gap-1.5 mt-3 p-1 rounded-2xl surface-soft border hairline">
            <button
              type="button"
              onClick={() => {
                setTab('list');
                setDeepLinkFallback(null);
              }}
              className={`py-1.5 px-2 rounded-xl text-[11px] font-black transition whitespace-nowrap ${
                tab === 'list' ? 'bg-blue-600 text-white shadow-sm' : 'text-sub hover:text-main'
              }`}
            >
              {t(lang, 'انتخاب ولت', 'Wallets')}
            </button>
            <button
              type="button"
              onClick={() => setTab('assets')}
              className={`py-1.5 px-2 rounded-xl text-[11px] font-black transition whitespace-nowrap inline-flex items-center justify-center gap-1 ${
                tab === 'assets' ? 'bg-blue-600 text-white shadow-sm' : 'text-sub hover:text-main'
              }`}
            >
              <Coins className="w-3.5 h-3.5 shrink-0" />
              <span>{t(lang, 'دارایی‌ها', 'Assets')}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('swap')}
              className={`py-1.5 px-2 rounded-xl text-[11px] font-black transition whitespace-nowrap inline-flex items-center justify-center gap-1 ${
                tab === 'swap' ? 'bg-blue-600 text-white shadow-sm' : 'text-sub hover:text-main'
              }`}
            >
              <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
              <span>{t(lang, 'سواپ آن‌چین', 'On-Chain')}</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4">
          {requireForLiveNotice && (
            <div className="rounded-2xl p-3 bg-emerald-500/10 border border-emerald-500/35 text-[11px] font-bold text-emerald-700 dark:text-emerald-200 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-500" />
              <span>
                {t(
                  lang,
                  'برای ورود به حالت واقعی، روی کیف‌پول خود بزنید تا اتصال مستقیم و مجوز ترید خودکار (بدون ۱۲ کلمه) تایید شود.',
                  'Tap your wallet below to connect directly & verify ownership + auto-trade permission.'
                )}
              </span>
            </div>
          )}

          {statusMsg && (
            <div
              className={`rounded-2xl p-3 text-xs font-bold flex items-start gap-2 border ${
                statusMsg.kind === 'error'
                  ? 'bg-rose-500/10 border-rose-500/35 text-rose-600 dark:text-rose-200'
                  : statusMsg.kind === 'success'
                    ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-700 dark:text-emerald-200'
                    : 'bg-blue-500/10 border-blue-500/35 text-blue-700 dark:text-sky-200'
              }`}
            >
              {statusMsg.kind === 'error' ? (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              ) : statusMsg.kind === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <Loader2 className="w-4 h-4 shrink-0 mt-0.5 animate-spin" />
              )}
              <span className="leading-relaxed">{statusMsg.text}</span>
            </div>
          )}

          {/* TAB 1: CLEAN ICON + NAME WALLET GRID (Exactly what the user requested!) */}
          {tab === 'list' && (
            <div className="space-y-4">
              {deepLinkFallback ? (
                <div className="rounded-2xl p-4 surface-soft border border-[var(--line-strong)] space-y-3.5 text-center">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <WalletLogo wallet={deepLinkFallback.id} size={32} />
                      <div className="text-start">
                        <div className="text-sm font-black text-main">{deepLinkFallback.name}</div>
                        <div className="text-[10.5px] text-dim">{isFa ? deepLinkFallback.subtitleFa : deepLinkFallback.subtitleEn}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDeepLinkFallback(null)}
                      className="px-2.5 py-1 rounded-xl surface-soft border hairline text-[11px] font-bold text-sub hover:text-main"
                    >
                      {t(lang, 'بازگشت', 'Back')}
                    </button>
                  </div>

                  <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-1">
                    <RealScannableQr value={deepLinkUrl} alt={`Connect ${deepLinkFallback.name}`} />
                    <div className="space-y-2.5 text-start flex-1 w-full">
                      <div className="text-xs font-extrabold text-main">
                        {t(
                          lang,
                          `باز کردن مستقیم داخل ${deepLinkFallback.name}`,
                          `Open directly inside ${deepLinkFallback.name}`
                        )}
                      </div>
                      <p className="text-[11px] text-sub leading-relaxed">
                        {t(
                          lang,
                          'در موبایل روی دکمه زیر بزنید تا مستقیم اپلیکیشن کیف‌پول باز شود و به سولانا، اتریوم، ترون و بایننس متصل گردد؛ یا QR را با دوربین گوشی اسکن کنید.',
                          'On mobile tap below to open the wallet app directly across SOL, ETH, TRX & BNB, or scan the QR code.'
                        )}
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <a
                          href={deepLinkUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-black inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                        >
                          <Smartphone className="w-3.5 h-3.5" />
                          {t(lang, `باز کردن ${deepLinkFallback.name}`, `Open ${deepLinkFallback.name}`)}
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(deepLinkUrl);
                            setCopiedLink(true);
                            window.setTimeout(() => setCopiedLink(false), 1500);
                          }}
                          className="py-2 px-3 rounded-xl surface-soft border hairline text-[11px] font-bold text-main inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                        >
                          {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                          {copiedLink ? t(lang, 'کپی شد', 'Copied') : t(lang, 'کپی لینک', 'Copy Link')}
                        </button>
                      </div>
                      <a
                        href={deepLinkFallback.installUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[10.5px] font-bold text-blue-600 dark:text-sky-400 hover:underline"
                      >
                        <ExternalLink className="w-3 h-3" />
                        {t(lang, `دانلود / نصب افزونه رسمی ${deepLinkFallback.name}`, `Download official ${deepLinkFallback.name}`)}
                      </a>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {/* PURE CLEAN GRID OF COMPATIBLE WALLET ICONS + NAMES */}
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                    {COMPATIBLE_WALLETS.map((w) => {
                      const busy = connectingWalletId === w.id;
                      const detected = Boolean(
                        (w.id === 'tronlink' && resolveInjectedTronProvider()) ||
                          (w.id === 'phantom' && resolveInjectedSolanaProvider('phantom')) ||
                          (w.id !== 'tronlink' && w.id !== 'phantom' && w.id !== 'walletconnect' && resolveInjectedEvmProvider(w.id, discovered))
                      );
                      return (
                        <button
                          key={w.id}
                          type="button"
                          disabled={connectingWalletId !== null}
                          onClick={() => void handleSelectWallet(w)}
                          data-wallet-id={w.id}
                          className="relative flex flex-col items-center justify-center gap-2 p-3 rounded-2xl surface-soft border border-[var(--line)] hover:border-blue-500/60 hover:bg-blue-500/8 active:scale-[0.97] transition text-center cursor-pointer disabled:opacity-60"
                        >
                          {detected && (
                            <span
                              title={t(lang, 'نصب‌شده و آماده', 'Detected')}
                              className="absolute top-2 end-2 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-[var(--panel)]"
                            />
                          )}
                          {busy ? (
                            <div className="w-11 h-11 rounded-2xl bg-blue-500/15 grid place-items-center">
                              <Loader2 className="w-5 h-5 animate-spin text-blue-500" />
                            </div>
                          ) : (
                            <WalletLogo wallet={w.id} size={44} className="rounded-2xl shadow-sm" />
                          )}
                          <span className="text-[11.5px] font-black text-main leading-tight line-clamp-1">
                            {w.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Minimal Footer Row: Saved Wallets Switcher & Optional Watch-Only */}
                  <div className="pt-2 border-t border-[var(--line)] space-y-2.5">
                    {wallets.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[10.5px] font-extrabold text-dim px-1">
                          {t(lang, 'حساب‌های ذخیره‌شده', 'Saved Accounts')}
                        </div>
                        <div className="space-y-1.5 max-h-[150px] overflow-y-auto">
                          {wallets.map((w) => {
                            const isAct = w.address.toLowerCase() === activeAddress.toLowerCase();
                            return (
                              <div
                                key={w.id}
                                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs ${
                                  isAct
                                    ? 'bg-emerald-500/10 border-emerald-500/40'
                                    : 'surface-soft border-[var(--line)]'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => void onActivateWallet(w)}
                                  className="flex items-center gap-2 min-w-0 flex-1 text-start"
                                >
                                  <span className={`w-2 h-2 rounded-full shrink-0 ${isAct ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                                  <span className="font-extrabold text-main truncate">{w.label}</span>
                                  <span className="num text-[10.5px] text-dim font-mono shrink-0">{shortAddr(w.address)}</span>
                                </button>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <OwnershipBadge status={w.ownershipStatus} lang={lang} />
                                  {wallets.length > 1 && w.provider !== 'watch_demo' && (
                                    <button
                                      type="button"
                                      onClick={() => onRemoveWallet(w.id)}
                                      className="p-1 text-dim hover:text-rose-500"
                                      aria-label="Delete"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 text-[11px] text-dim px-1">
                      <span className="inline-flex items-center gap-1">
                        <Lock className="w-3 h-3 text-emerald-500" />
                        {t(lang, 'بدون نیاز به ۱۲ کلمه · برداشت فقط توسط مالک', 'Zero seed phrase · Owner-only withdrawals')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowWatchOnly((v) => !v)}
                        className="font-extrabold text-blue-600 dark:text-sky-400 hover:underline whitespace-nowrap"
                      >
                        {showWatchOnly ? t(lang, 'بستن', 'Hide') : t(lang, 'آدرس مشاهده‌ای +', '+ Watch-Only')}
                      </button>
                    </div>

                    {showWatchOnly && (
                      <div className="rounded-2xl p-3 surface-soft border hairline space-y-2.5">
                        <div className="grid grid-cols-4 gap-1.5">
                          {CORE_CHAINS.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => setWatchChain(c.id)}
                              className={`py-1.5 px-2 rounded-xl text-[10.5px] font-black border flex items-center justify-center gap-1 ${
                                watchChain === c.id
                                  ? 'bg-blue-600 text-white border-blue-600'
                                  : 'surface-soft border-[var(--line)] text-sub'
                              }`}
                            >
                              <ChainLogo chain={c.id} size={13} />
                              <span>{isFa ? c.labelFa : c.labelEn}</span>
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            dir="ltr"
                            value={watchAddr}
                            onChange={(e) => setWatchAddr(e.target.value)}
                            placeholder={watchChain === 'tron' ? 'T...' : watchChain === 'solana' ? 'Solana Base58...' : '0x...'}
                            className="flex-1 min-w-0 px-3 py-2 rounded-xl surface-soft border border-[var(--line)] text-xs font-mono text-main"
                          />
                          <button
                            type="button"
                            disabled={watchBusy}
                            onClick={() => void handleAddWatchOnly()}
                            className="px-3.5 py-2 rounded-xl bg-blue-600 text-white text-xs font-black whitespace-nowrap disabled:opacity-60"
                          >
                            {watchBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : t(lang, 'بررسی', 'Inspect')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 2: COMPLETE WALLET BALANCE & ALL ASSETS >= $0.10 + AUTO-TRADE PERMISSION */}
          {tab === 'assets' && (
            <div className="space-y-3.5">
              {/* Total Balance + Auto-Trade Permission Card */}
              <div className="rounded-2xl p-3.5 surface-soft border border-[var(--line-strong)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-bold text-dim">
                      {t(lang, 'موجودی کامل کیف‌پول (۴ شبکه اصلی)', 'Total Multi-Chain Wallet Balance')}
                    </div>
                    <div className="text-2xl font-black num text-main mt-0.5">
                      {fmtUsd(onChainTotalUsd, 2)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowChainLinker((v) => !v)}
                      className="px-2.5 py-1.5 rounded-xl surface-soft border hairline text-[11px] font-bold text-main inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Link2 className="w-3.5 h-3.5 text-blue-500" />
                      {t(lang, '۴ شبکه', '4 Chains')}
                    </button>
                    <button
                      type="button"
                      disabled={assetsLoading}
                      onClick={() => void loadMultiChainAssets(activeAddress, true)}
                      className="h-8 w-8 rounded-xl surface-soft border hairline grid place-items-center text-sub hover:text-main"
                      title={t(lang, 'بروزرسانی موجودی زنده', 'Refresh live balances')}
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${assetsLoading ? 'animate-spin' : ''}`} />
                    </button>
                  </div>
                </div>

                {/* 4 Core Networks Status Strip */}
                <div className="grid grid-cols-4 gap-1.5">
                  {CORE_CHAINS.map((c) => {
                    const linked = Boolean(session?.linkedChains?.[c.id] || assetsChains.includes(c.id));
                    return (
                      <div
                        key={c.id}
                        className={`px-2 py-1.5 rounded-xl border text-[10px] font-black flex items-center justify-center gap-1 ${
                          linked
                            ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                            : 'surface-soft border-[var(--line)] text-dim'
                        }`}
                      >
                        <ChainLogo chain={c.id} size={13} />
                        <span>{isFa ? c.labelFa : c.labelEn}</span>
                      </div>
                    );
                  })}
                </div>

                {/* Auto-Trade Permission Banner */}
                <div className="pt-2.5 border-t border-[var(--line)] flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11.5px] font-black text-main flex items-center gap-1.5">
                      <KeyRound className={`w-3.5 h-3.5 shrink-0 ${autoTradeOn ? 'text-emerald-500' : 'text-amber-500'}`} />
                      <span>
                        {autoTradeOn
                          ? t(lang, 'دسترسی ترید خودکار فعال ✓', 'Auto-Trade Permission Active ✓')
                          : t(lang, 'دسترسی ترید خودکار غیرفعال', 'Auto-Trade Permission Off')}
                      </span>
                    </div>
                    <div className="text-[10px] text-dim mt-0.5">
                      {t(lang, 'فقط اجرای سواپ خودکار روی SOL/ETH/TRX/BNB — برداشت غیرممکن است.', 'Swap-only auto-trade scope — withdrawals strictly blocked.')}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => void handleToggleAutoTradePermission()}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-black whitespace-nowrap shrink-0 transition ${
                      autoTradeOn
                        ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/35'
                        : 'bg-emerald-600 text-white shadow-sm'
                    }`}
                  >
                    {authBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : autoTradeOn ? (
                      t(lang, 'لغو دسترسی', 'Revoke')
                    ) : (
                      t(lang, 'اعطای دسترسی', 'Authorize')
                    )}
                  </button>
                </div>

                {/* Multi-Chain 4-Network Address Linker */}
                {showChainLinker && (
                  <div className="pt-2.5 border-t border-[var(--line)] space-y-2">
                    <div className="text-[10.5px] font-extrabold text-sub">
                      {t(lang, 'اتصال هم‌زمان آدرس ۴ شبکه اصلی برای نمایش یکپارچه همه دارایی‌ها:', 'Link all 4 core chain addresses for unified asset scanning:')}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        dir="ltr"
                        value={linkSol}
                        onChange={(e) => setLinkSol(e.target.value)}
                        placeholder="Solana (SOL) address..."
                        className="px-2.5 py-1.5 rounded-xl surface-soft border hairline text-[11px] font-mono text-main"
                      />
                      <input
                        dir="ltr"
                        value={linkEth}
                        onChange={(e) => setLinkEth(e.target.value)}
                        placeholder="Ethereum (0x...) address..."
                        className="px-2.5 py-1.5 rounded-xl surface-soft border hairline text-[11px] font-mono text-main"
                      />
                      <input
                        dir="ltr"
                        value={linkTron}
                        onChange={(e) => setLinkTron(e.target.value)}
                        placeholder="Tron (T...) address..."
                        className="px-2.5 py-1.5 rounded-xl surface-soft border hairline text-[11px] font-mono text-main"
                      />
                      <input
                        dir="ltr"
                        value={linkBsc}
                        onChange={(e) => setLinkBsc(e.target.value)}
                        placeholder="BNB Chain (0x...) address..."
                        className="px-2.5 py-1.5 rounded-xl surface-soft border hairline text-[11px] font-mono text-main"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={savingLinks}
                      onClick={() => void handleSaveLinkedChains()}
                      className="w-full py-2 rounded-xl bg-blue-600 text-white text-xs font-black inline-flex items-center justify-center gap-1.5"
                    >
                      {savingLinks ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                      {t(lang, 'ذخیره و اسکن زنده هر ۴ شبکه', 'Save & Live-Scan All 4 Chains')}
                    </button>
                  </div>
                )}
              </div>

              {/* Asset Filter Banner: strictly >= $0.10 USD */}
              <div className="flex items-center justify-between text-[10.5px] text-dim px-1">
                <span>
                  {t(lang, `دارایی‌های با ارزش حداقل $0.10 (${walletAssets.length} مورد)`, `Assets ≥ $0.10 (${walletAssets.length} items)`)}
                </span>
                {filteredDustCount > 0 && (
                  <span>
                    {t(lang, `${filteredDustCount} ریزدارایی زیر $0.10 مخفی شد`, `${filteredDustCount} dust < $0.10 hidden`)}
                  </span>
                )}
              </div>

              {/* Assets List */}
              {assetsLoading ? (
                <div className="py-10 text-center text-xs text-sub flex flex-col items-center gap-2">
                  <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
                  <span>{t(lang, 'در حال خواندن زنده دارایی‌های SOL, ETH, TRX, BNB...', 'Scanning live SOL, ETH, TRX, BNB balances...')}</span>
                </div>
              ) : walletAssets.length === 0 ? (
                <div className="rounded-2xl p-6 surface-soft border hairline text-center space-y-1.5">
                  <Coins className="w-7 h-7 mx-auto text-dim" />
                  <div className="text-xs font-black text-main">
                    {t(lang, 'هیچ دارایی با ارزش حداقل $0.10 یافت نشد', 'No assets worth ≥ $0.10 found')}
                  </div>
                  <div className="text-[11px] text-dim">
                    {t(lang, 'موجودی واقعی این کیف‌پول روی شبکه‌های اصلی در حال حاضر $0.00 است (یا زیر $0.10).', 'Real on-chain balance is currently $0.00 (or below $0.10 threshold).')}
                  </div>
                </div>
              ) : (
                <div className="space-y-2 max-h-[290px] overflow-y-auto pe-0.5">
                  {walletAssets.map((a) => (
                    <div
                      key={a.id}
                      className="flex items-center justify-between gap-2.5 p-3 rounded-2xl surface-soft border border-[var(--line)]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <ChainLogo chain={a.chain} size={26} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-black text-main truncate">{a.symbol}</span>
                            <ChainBadge chain={a.chain} />
                          </div>
                          <div className="text-[10.5px] text-dim truncate">{a.name}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-end">
                          <div className="text-xs font-black num text-main">{fmtUsd(a.valueUsd, 2)}</div>
                          <div className="text-[10.5px] num text-dim">
                            {a.balance.toLocaleString('en-US', { maximumFractionDigits: 5 })} {a.symbol.split(' ')[0]}
                          </div>
                        </div>
                        {a.source === 'onchain_rpc' && a.chain !== 'tron' && a.balance > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              const cid = a.chain as Exclude<ChainId, 'tron'>;
                              setSwapChain(cid);
                              const preset = SWAP_PRESETS[cid][0];
                              setSwapTokenOut(preset.address);
                              setSwapTokenSymbol(preset.symbol);
                              if (a.isNative) {
                                setSwapPayWith('native');
                                setSwapCustomInput(null);
                              } else if (a.symbol.toUpperCase() === 'USDT') {
                                setSwapPayWith('usdt');
                                setSwapCustomInput(null);
                              } else if (a.symbol.toUpperCase() === 'USDC') {
                                setSwapPayWith('usdc');
                                setSwapCustomInput(null);
                              } else {
                                setSwapPayWith('custom');
                                setSwapCustomInput({
                                  address: a.tokenAddress,
                                  symbol: a.symbol,
                                  decimals: a.decimals || 6,
                                });
                              }
                              setSwapBuilt(null);
                              setTab('swap');
                            }}
                            className="px-2 py-1 rounded-lg bg-blue-600/15 border border-blue-500/35 text-[10px] font-black text-blue-600 dark:text-sky-300 cursor-pointer"
                          >
                            {t(lang, 'معامله', 'Swap')}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {assetsPriceSource && (
                <div className="text-[10px] text-dim text-center">
                  {t(lang, `منبع قیمت لحظه‌ای: ${assetsPriceSource}`, `Live pricing: ${assetsPriceSource}`)}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: REAL ON-CHAIN SWAP EXECUTION */}
          {tab === 'swap' && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                {(['bsc', 'ethereum', 'solana', 'base', 'arbitrum'] as const).map((cid) => (
                  <button
                    key={cid}
                    type="button"
                    onClick={() => {
                      setSwapChain(cid);
                      const preset = SWAP_PRESETS[cid][0];
                      setSwapTokenOut(preset.address);
                      setSwapTokenSymbol(preset.symbol);
                      setSwapBuilt(null);
                    }}
                    className={`py-1.5 px-2 rounded-xl text-[10.5px] font-black border flex items-center justify-center gap-1 ${
                      swapChain === cid ? 'bg-blue-600 text-white border-blue-600' : 'surface-soft border-[var(--line)] text-sub'
                    }`}
                  >
                    <ChainLogo chain={cid} size={13} />
                    <span>{cid.toUpperCase()}</span>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10.5px] font-bold text-dim block mb-1">{t(lang, 'مبلغ معامله ($)', 'Amount ($)')}</label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    dir="ltr"
                    value={swapAmountUsd}
                    onChange={(e) => setSwapAmountUsd(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl surface-soft border hairline text-xs font-black num text-main"
                  />
                </div>
                <div>
                  <label className="text-[10.5px] font-bold text-dim block mb-1">{t(lang, 'ارز پرداختی', 'Pay With')}</label>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-xl surface-soft border hairline">
                    <button
                      type="button"
                      onClick={() => {
                        setSwapPayWith('usdt');
                        setSwapCustomInput(null);
                        setSwapBuilt(null);
                      }}
                      className={`py-1 rounded-lg text-[10.5px] font-black cursor-pointer ${swapPayWith === 'usdt' ? 'bg-blue-600 text-white' : 'text-sub'}`}
                    >
                      USDT
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSwapPayWith('usdc');
                        setSwapCustomInput(null);
                        setSwapBuilt(null);
                      }}
                      className={`py-1 rounded-lg text-[10.5px] font-black cursor-pointer ${swapPayWith === 'usdc' ? 'bg-blue-600 text-white' : 'text-sub'}`}
                    >
                      USDC
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSwapPayWith('native');
                        setSwapCustomInput(null);
                        setSwapBuilt(null);
                      }}
                      className={`py-1 rounded-lg text-[10.5px] font-black cursor-pointer ${swapPayWith === 'native' ? 'bg-blue-600 text-white' : 'text-sub'}`}
                    >
                      {swapChain === 'bsc' ? 'BNB' : swapChain === 'solana' ? 'SOL' : 'ETH'}
                    </button>
                  </div>
                </div>
              </div>

              {walletAssets.filter((a) => a.source === 'onchain_rpc' && a.chain === swapChain && a.balance > 0).length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-bold text-dim">{t(lang, 'موجودی ولت:', 'Wallet:') }</span>
                  {walletAssets
                    .filter((a) => a.source === 'onchain_rpc' && a.chain === swapChain && a.balance > 0)
                    .slice(0, 5)
                    .map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => {
                          if (a.isNative) {
                            setSwapPayWith('native');
                            setSwapCustomInput(null);
                          } else if (a.symbol.toUpperCase() === 'USDT') {
                            setSwapPayWith('usdt');
                            setSwapCustomInput(null);
                          } else if (a.symbol.toUpperCase() === 'USDC') {
                            setSwapPayWith('usdc');
                            setSwapCustomInput(null);
                          } else {
                            setSwapPayWith('custom');
                            setSwapCustomInput({ address: a.tokenAddress, symbol: a.symbol, decimals: a.decimals || 6 });
                          }
                          setSwapBuilt(null);
                        }}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black border cursor-pointer ${
                          swapPayWith === 'custom' && swapCustomInput?.address === a.tokenAddress
                            ? 'bg-emerald-500/20 border-emerald-500 text-emerald-500'
                            : 'surface-soft hairline text-sub'
                        }`}
                      >
                        {a.symbol}: {a.balance.toLocaleString('en-US', { maximumFractionDigits: 3 })}
                      </button>
                    ))}
                </div>
              )}

              <div className="flex flex-wrap gap-1.5">
                {SWAP_PRESETS[swapChain].map((pr) => (
                  <button
                    key={pr.address}
                    type="button"
                    onClick={() => {
                      setSwapTokenOut(pr.address);
                      setSwapTokenSymbol(pr.symbol);
                      setSwapBuilt(null);
                    }}
                    className={`px-2.5 py-1 rounded-full text-[10.5px] font-black border ${
                      swapTokenOut === pr.address ? 'bg-blue-600/15 border-blue-500 text-blue-600 dark:text-sky-300' : 'surface-soft hairline text-sub'
                    }`}
                  >
                    {pr.symbol}
                  </button>
                ))}
              </div>

              <input
                type="text"
                dir="ltr"
                value={swapTokenOut}
                onChange={(e) => setSwapTokenOut(e.target.value)}
                placeholder="Token contract address..."
                className="w-full px-3 py-2 rounded-xl surface-soft border hairline text-[11px] font-mono text-main"
              />

              <button
                type="button"
                disabled={swapBuilding}
                onClick={() => void handleBuildLiveSwap()}
                className="w-full py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {swapBuilding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
                {t(lang, 'ساخت مسیر و تراکنش واقعی DEX', 'Build Live DEX Route & Calldata')}
              </button>

              {swapBuilt && (
                <div className="rounded-2xl p-3.5 surface-soft border border-[var(--line-strong)] space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-dim">{t(lang, 'روتر DEX:', 'Router:')}</span>
                    <span className="font-black text-main">{swapBuilt.routerName}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-dim">{t(lang, 'مقدار تقریبی دریافتی:', 'Est. Output:')}</span>
                    <span className="font-black num text-emerald-500">{fmtUsd(swapBuilt.tokenOut.amountUsd, 2)} ({swapBuilt.tokenOut.symbol})</span>
                  </div>
                  {(swapBuilt.warningFa || swapBuilt.warningEn) && (
                    <div className="p-2.5 rounded-xl bg-amber-500/12 border border-amber-500/35 text-[11px] font-bold text-amber-800 dark:text-amber-200">
                      {isFa ? swapBuilt.warningFa : swapBuilt.warningEn}
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={swapSending}
                    onClick={() => void handleBroadcastLiveSwap()}
                    className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black inline-flex items-center justify-center gap-1.5"
                  >
                    {swapSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    {t(lang, 'ارسال و امضا داخل کیف‌پول شما', 'Sign & Broadcast in Wallet')}
                  </button>
                </div>
              )}

              {swapTxHash && (
                <a
                  href={swapTxHash.explorerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block rounded-2xl p-3 bg-emerald-500/12 border border-emerald-500/35 text-xs font-black text-emerald-700 dark:text-emerald-200 text-center"
                >
                  {t(lang, 'مشاهده تراکنش در اکسپلورر ←', 'View Transaction on Explorer →')} ({shortAddr(swapTxHash.hash)})
                </a>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
};
