import type { GatewayChainId, GatewayPaymentOrder } from '../db/platform-store.js';
import { EVM_CHAIN_CONFIG, fetchLiveNativePricesUsd, SOLANA_RPCS } from './wallet-assets.js';

export interface GatewayTokenQuote {
  usdPrice: number;
  amountDecimal: number;
  amountDisplay: string;
  amountRaw: string;
  priceSource: string;
}

const ERC20_TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

function toBaseUnits(amountDecimal: number, decimals: number): string {
  const safeDec = Math.max(0, Math.min(18, decimals));
  const scaledStr = amountDecimal.toFixed(Math.min(safeDec, 8));
  const [intPart, fracPart = ''] = scaledStr.split('.');
  const paddedFrac = (fracPart + '0'.repeat(safeDec)).slice(0, safeDec);
  const combined = `${intPart}${paddedFrac}`.replace(/^0+/, '') || '0';
  return BigInt(combined).toString();
}

function padTopicAddress(addr: string): string {
  const clean = addr.toLowerCase().replace(/^0x/, '').padStart(64, '0');
  return `0x${clean}`;
}

export function encodeErc20TransferCalldata(toAddress: string, amountRaw: string): string {
  const methodId = 'a9059cbb'; // transfer(address,uint256)
  const cleanTo = toAddress.toLowerCase().replace(/^0x/, '').padStart(64, '0');
  const amountHex = BigInt(amountRaw).toString(16).padStart(64, '0');
  return `0x${methodId}${cleanTo}${amountHex}`;
}

export async function fetchAssetUsdPrice(params: {
  chain: GatewayChainId;
  symbol: string;
  address: string | null;
  isStablecoin?: boolean;
}): Promise<{ priceUsd: number; source: string }> {
  const sym = params.symbol.toUpperCase();
  if (params.isStablecoin || ['USDT', 'USDC', 'DAI', 'USDD', 'USDJ', 'BUSD', 'FDUSD'].includes(sym)) {
    return { priceUsd: 1, source: 'stablecoin_peg' };
  }

  const nativePrices = await fetchLiveNativePricesUsd();
  if (sym === 'ETH' || sym === 'WETH') return { priceUsd: nativePrices.ETH, source: nativePrices.source };
  if (sym === 'BNB' || sym === 'WBNB') return { priceUsd: nativePrices.BNB, source: nativePrices.source };
  if (sym === 'SOL' || sym === 'WSOL') return { priceUsd: nativePrices.SOL, source: nativePrices.source };
  if (sym === 'TRX' || sym === 'WTRX') return { priceUsd: nativePrices.TRX, source: nativePrices.source };
  if (sym === 'BTC' || sym === 'WBTC' || sym === 'BTCB') return { priceUsd: nativePrices.BTC, source: nativePrices.source };

  if (params.address) {
    try {
      const dsChain = params.chain === 'tron' ? 'tron' : params.chain;
      const res = await fetch(`https://api.dexscreener.com/tokens/v1/${dsChain}/${params.address}`, {
        signal: AbortSignal.timeout(3500),
      });
      if (res.ok) {
        const arr = (await res.json()) as Array<{ priceUsd?: string; liquidity?: { usd?: number } }>;
        if (Array.isArray(arr) && arr.length > 0) {
          const sorted = arr
            .filter((x) => Number(x.priceUsd || 0) > 0)
            .sort((a, b) => Number(b.liquidity?.usd || 0) - Number(a.liquidity?.usd || 0));
          if (sorted[0]) {
            return { priceUsd: Number(sorted[0].priceUsd), source: 'dexscreener_live' };
          }
        }
      }
    } catch {
      // ignore
    }
  }

  return { priceUsd: 1, source: 'fallback' };
}

export async function quoteGatewayAmount(params: {
  usdTotal: number;
  chain: GatewayChainId;
  symbol: string;
  address: string | null;
  decimals: number;
  isStablecoin?: boolean;
}): Promise<GatewayTokenQuote> {
  const { priceUsd, source } = await fetchAssetUsdPrice({
    chain: params.chain,
    symbol: params.symbol,
    address: params.address,
    isStablecoin: params.isStablecoin,
  });
  const safePrice = priceUsd > 0 ? priceUsd : 1;
  const rawDecimal = params.usdTotal / safePrice;
  const precision = safePrice >= 100 ? 6 : safePrice >= 1 ? 4 : 2;
  const amountDecimal = Number(rawDecimal.toFixed(precision));
  const amountDisplay = amountDecimal.toFixed(precision).replace(/\.?0+$/, '');
  const amountRaw = toBaseUnits(amountDecimal, params.decimals);
  return {
    usdPrice: safePrice,
    amountDecimal,
    amountDisplay,
    amountRaw,
    priceSource: source,
  };
}

export function buildWalletPaymentPayload(order: GatewayPaymentOrder): {
  kind: 'evm' | 'solana' | 'tron';
  chain: GatewayChainId;
  evmTx?: { to: string; data: string; value: string };
  solanaTransfer?: {
    to: string;
    mint: string | null;
    amountRaw: string;
    decimals: number;
    amountDisplay: string;
  };
  tronTransfer?: {
    to: string;
    tokenAddress: string | null;
    amountRaw: string;
    decimals: number;
  };
} {
  if (order.chain === 'solana') {
    return {
      kind: 'solana',
      chain: 'solana',
      solanaTransfer: {
        to: order.receiverWallet,
        mint: order.assetAddress,
        amountRaw: order.expectedAmountRaw,
        decimals: order.assetDecimals,
        amountDisplay: order.expectedAmountDisplay,
      },
    };
  }
  if (order.chain === 'tron') {
    return {
      kind: 'tron',
      chain: 'tron',
      tronTransfer: {
        to: order.receiverWallet,
        tokenAddress: order.assetAddress,
        amountRaw: order.expectedAmountRaw,
        decimals: order.assetDecimals,
      },
    };
  }
  // EVM native or ERC20
  if (!order.assetAddress) {
    const valHex = '0x' + BigInt(order.expectedAmountRaw).toString(16);
    return {
      kind: 'evm',
      chain: order.chain,
      evmTx: {
        to: order.receiverWallet,
        data: '0x',
        value: valHex,
      },
    };
  }
  return {
    kind: 'evm',
    chain: order.chain,
    evmTx: {
      to: order.assetAddress,
      data: encodeErc20TransferCalldata(order.receiverWallet, order.expectedAmountRaw),
      value: '0x0',
    },
  };
}

async function rpcCall(rpcs: string[], method: string, params: unknown[]): Promise<unknown> {
  for (const rpc of rpcs) {
    try {
      const res = await fetch(rpc, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) continue;
      const json = (await res.json()) as { result?: unknown; error?: unknown };
      if (json.result !== undefined && !json.error) return json.result;
    } catch {
      // try next RPC
    }
  }
  return null;
}

function meetsMinimumAmount(actualRaw: bigint, expectedRaw: bigint, tolerancePct: number): boolean {
  if (expectedRaw <= 0n) return actualRaw > 0n;
  const tolBps = BigInt(Math.round(Math.max(0, Math.min(10, tolerancePct)) * 100));
  const minAccepted = (expectedRaw * (10_000n - tolBps)) / 10_000n;
  return actualRaw >= minAccepted;
}

async function verifyEvmOrderOnChain(
  order: GatewayPaymentOrder,
  tolerancePct: number,
  txHashHint?: string
): Promise<{ confirmed: boolean; txHash?: string; amountRaw?: string; reason?: string }> {
  const cfg = EVM_CHAIN_CONFIG[order.chain as keyof typeof EVM_CHAIN_CONFIG];
  if (!cfg) return { confirmed: false, reason: 'Unsupported EVM chain' };
  const senderLower = order.senderWallet.toLowerCase();
  const receiverLower = order.receiverWallet.toLowerCase();
  const expectedBig = BigInt(order.expectedAmountRaw);

  // 1) If browser wallet returned a tx hash silently, verify receipt + sender/receiver/amount on RPC
  if (txHashHint && /^0x[a-fA-F0-9]{64}$/.test(txHashHint)) {
    const receipt = (await rpcCall(cfg.rpcs, 'eth_getTransactionReceipt', [txHashHint])) as {
      status?: string;
      from?: string;
      to?: string | null;
      logs?: Array<{ address?: string; topics?: string[]; data?: string }>;
    } | null;

    if (receipt && receipt.status === '0x1') {
      const txFrom = (receipt.from || '').toLowerCase();
      if (txFrom === senderLower) {
        if (!order.assetAddress) {
          const tx = (await rpcCall(cfg.rpcs, 'eth_getTransactionByHash', [txHashHint])) as {
            to?: string | null;
            value?: string;
          } | null;
          if (tx && (tx.to || '').toLowerCase() === receiverLower && tx.value) {
            const val = BigInt(tx.value);
            if (meetsMinimumAmount(val, expectedBig, tolerancePct)) {
              return { confirmed: true, txHash: txHashHint, amountRaw: val.toString() };
            }
          }
        } else {
          const tokenLower = order.assetAddress.toLowerCase();
          for (const log of receipt.logs || []) {
            if (
              (log.address || '').toLowerCase() === tokenLower &&
              log.topics?.[0]?.toLowerCase() === ERC20_TRANSFER_TOPIC &&
              log.topics?.[1]?.toLowerCase() === padTopicAddress(senderLower) &&
              log.topics?.[2]?.toLowerCase() === padTopicAddress(receiverLower) &&
              log.data
            ) {
              const transferred = BigInt(log.data);
              if (meetsMinimumAmount(transferred, expectedBig, tolerancePct)) {
                return { confirmed: true, txHash: txHashHint, amountRaw: transferred.toString() };
              }
            }
          }
        }
      }
    }
  }

  // 2) Automatic chain log scan (NO tx hash needed from user!)
  const latestHex = (await rpcCall(cfg.rpcs, 'eth_blockNumber', [])) as string | null;
  if (!latestHex) return { confirmed: false, reason: 'Waiting for RPC block height' };
  const latestBlock = parseInt(latestHex, 16);
  const fromBlockHex = '0x' + Math.max(0, latestBlock - 400).toString(16);

  if (order.assetAddress) {
    const logs = (await rpcCall(cfg.rpcs, 'eth_getLogs', [
      {
        address: order.assetAddress,
        fromBlock: fromBlockHex,
        toBlock: 'latest',
        topics: [ERC20_TRANSFER_TOPIC, padTopicAddress(senderLower), padTopicAddress(receiverLower)],
      },
    ])) as Array<{ transactionHash?: string; data?: string }> | null;

    if (Array.isArray(logs)) {
      for (let i = logs.length - 1; i >= 0; i--) {
        const log = logs[i];
        if (!log.data || !log.transactionHash) continue;
        const val = BigInt(log.data);
        if (meetsMinimumAmount(val, expectedBig, tolerancePct)) {
          return { confirmed: true, txHash: log.transactionHash, amountRaw: val.toString() };
        }
      }
    }
  } else {
    // Native coin scan via Blockscout/Etherscan public API for this chain
    const explorerApis: Record<string, string> = {
      ethereum: 'https://eth.blockscout.com/api',
      base: 'https://base.blockscout.com/api',
      arbitrum: 'https://arbitrum.blockscout.com/api',
      bsc: 'https://api.bscscan.com/api',
    };
    const apiUrl = explorerApis[order.chain];
    if (apiUrl) {
      try {
        const url = `${apiUrl}?module=account&action=txlist&address=${order.receiverWallet}&startblock=${Math.max(0, latestBlock - 800)}&endblock=${latestBlock}&sort=desc`;
        const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
        if (res.ok) {
          const data = (await res.json()) as {
            result?: Array<{
              hash?: string;
              from?: string;
              to?: string;
              value?: string;
              timeStamp?: string;
              isError?: string;
            }>;
          };
          if (Array.isArray(data.result)) {
            const minSec = Math.floor(order.minBlockTimeMs / 1000) - 60;
            for (const tx of data.result.slice(0, 30)) {
              if (
                tx.isError === '0' &&
                (tx.from || '').toLowerCase() === senderLower &&
                (tx.to || '').toLowerCase() === receiverLower &&
                Number(tx.timeStamp || 0) >= minSec &&
                tx.value &&
                tx.hash
              ) {
                const val = BigInt(tx.value);
                if (meetsMinimumAmount(val, expectedBig, tolerancePct)) {
                  return { confirmed: true, txHash: tx.hash, amountRaw: val.toString() };
                }
              }
            }
          }
        }
      } catch {
        // ignore explorer rate limits
      }
    }
  }

  return { confirmed: false, reason: 'Awaiting on-chain confirmation from connected wallet' };
}

async function verifySolanaOrderOnChain(
  order: GatewayPaymentOrder,
  tolerancePct: number,
  txHashHint?: string
): Promise<{ confirmed: boolean; txHash?: string; amountRaw?: string; reason?: string }> {
  const expectedBig = BigInt(order.expectedAmountRaw);
  const sigsToCheck: string[] = [];
  if (txHashHint) sigsToCheck.push(txHashHint);

  const recentSigs = (await rpcCall(SOLANA_RPCS, 'getSignaturesForAddress', [
    order.receiverWallet,
    { limit: 15 },
  ])) as Array<{ signature: string; blockTime?: number; err?: unknown }> | null;

  if (Array.isArray(recentSigs)) {
    const minBlockSec = Math.floor(order.minBlockTimeMs / 1000) - 60;
    for (const s of recentSigs) {
      if (s.err) continue;
      if (s.blockTime && s.blockTime < minBlockSec) continue;
      if (!sigsToCheck.includes(s.signature)) sigsToCheck.push(s.signature);
    }
  }

  for (const sig of sigsToCheck.slice(0, 10)) {
    const tx = (await rpcCall(SOLANA_RPCS, 'getTransaction', [
      sig,
      { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
    ])) as {
      meta?: {
        err?: unknown;
        preBalances?: number[];
        postBalances?: number[];
        preTokenBalances?: Array<{ owner?: string; mint?: string; uiTokenAmount?: { amount?: string } }>;
        postTokenBalances?: Array<{ owner?: string; mint?: string; uiTokenAmount?: { amount?: string } }>;
      };
      transaction?: {
        message?: { accountKeys?: Array<{ pubkey?: string } | string> };
      };
    } | null;

    if (!tx?.meta || tx.meta.err) continue;
    const keys = (tx.transaction?.message?.accountKeys || []).map((k) =>
      typeof k === 'string' ? k : k.pubkey || ''
    );
    if (!keys.includes(order.senderWallet)) continue;

    if (!order.assetAddress) {
      const recvIdx = keys.indexOf(order.receiverWallet);
      if (recvIdx >= 0 && tx.meta.preBalances && tx.meta.postBalances) {
        const delta = BigInt(Math.max(0, (tx.meta.postBalances[recvIdx] || 0) - (tx.meta.preBalances[recvIdx] || 0)));
        if (meetsMinimumAmount(delta, expectedBig, tolerancePct)) {
          return { confirmed: true, txHash: sig, amountRaw: delta.toString() };
        }
      }
    } else {
      const preMap = new Map<string, bigint>();
      for (const b of tx.meta.preTokenBalances || []) {
        if (b.owner === order.receiverWallet && b.mint === order.assetAddress) {
          preMap.set(b.mint, BigInt(b.uiTokenAmount?.amount || '0'));
        }
      }
      for (const b of tx.meta.postTokenBalances || []) {
        if (b.owner === order.receiverWallet && b.mint === order.assetAddress) {
          const post = BigInt(b.uiTokenAmount?.amount || '0');
          const pre = preMap.get(b.mint) ?? 0n;
          const delta = post > pre ? post - pre : 0n;
          if (meetsMinimumAmount(delta, expectedBig, tolerancePct)) {
            return { confirmed: true, txHash: sig, amountRaw: delta.toString() };
          }
        }
      }
    }
  }

  return { confirmed: false, reason: 'Awaiting Solana confirmation' };
}

async function verifyTronOrderOnChain(
  order: GatewayPaymentOrder,
  tolerancePct: number
): Promise<{ confirmed: boolean; txHash?: string; amountRaw?: string; reason?: string }> {
  const expectedBig = BigInt(order.expectedAmountRaw);
  const minMs = order.minBlockTimeMs - 60_000;
  try {
    if (order.assetAddress) {
      const url = `https://api.trongrid.io/v1/accounts/${order.receiverWallet}/transactions/trc20?limit=25&only_to=true`;
      const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
      if (res.ok) {
        const json = (await res.json()) as {
          data?: Array<{
            transaction_id?: string;
            token_info?: { address?: string };
            from?: string;
            to?: string;
            value?: string;
            block_timestamp?: number;
          }>;
        };
        for (const item of json.data || []) {
          if (
            item.from === order.senderWallet &&
            item.to === order.receiverWallet &&
            item.token_info?.address === order.assetAddress &&
            Number(item.block_timestamp || 0) >= minMs &&
            item.value &&
            item.transaction_id
          ) {
            const val = BigInt(item.value);
            if (meetsMinimumAmount(val, expectedBig, tolerancePct)) {
              return { confirmed: true, txHash: item.transaction_id, amountRaw: val.toString() };
            }
          }
        }
      }
    } else {
      const url = `https://api.trongrid.io/v1/accounts/${order.receiverWallet}/transactions?limit=25&only_to=true`;
      const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
      if (res.ok) {
        const json = (await res.json()) as {
          data?: Array<{
            txID?: string;
            block_timestamp?: number;
            raw_data?: {
              contract?: Array<{
                type?: string;
                parameter?: { value?: { amount?: number; owner_address?: string; to_address?: string } };
              }>;
            };
          }>;
        };
        for (const tx of json.data || []) {
          if (Number(tx.block_timestamp || 0) < minMs) continue;
          const c0 = tx.raw_data?.contract?.[0];
          const amt = c0?.parameter?.value?.amount;
          if (c0?.type === 'TransferContract' && amt && tx.txID) {
            const val = BigInt(amt);
            if (meetsMinimumAmount(val, expectedBig, tolerancePct)) {
              return { confirmed: true, txHash: tx.txID, amountRaw: val.toString() };
            }
          }
        }
      }
    }
  } catch {
    // ignore Trongrid transient error
  }
  return { confirmed: false, reason: 'Awaiting TRON confirmation' };
}

export async function verifyGatewayOrderOnChain(
  order: GatewayPaymentOrder,
  tolerancePct = 1.5,
  txHashHint?: string
): Promise<{ confirmed: boolean; txHash?: string; amountRaw?: string; reason?: string }> {
  if (order.chain === 'solana') {
    return verifySolanaOrderOnChain(order, tolerancePct, txHashHint);
  }
  if (order.chain === 'tron') {
    return verifyTronOrderOnChain(order, tolerancePct);
  }
  return verifyEvmOrderOnChain(order, tolerancePct, txHashHint);
}
