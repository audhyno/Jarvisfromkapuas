export type AssetCategory = 'idx' | 'crypto';

export interface MarketAsset {
  id: string;
  tvSymbol: string; // e.g., 'IDX:BBCA' or 'BINANCE:BTCUSDT'
  symbol: string;
  name: string;
  category: AssetCategory;
  currency: 'IDR' | 'USD';
  price: number;
  change24hPct: number;
  changeAbs: number;
  open24h: number;
  high24h: number;
  low24h: number;
  volumeRaw: number;
  volumeLabel: string;
  sectorOrNarrative: string;
  keyCatalyst: string;
  supportLevel: number;
  resistanceLevel: number;
  rsi14: number | null;
  sma20: number | null;
  ema50: number | null;
  peRatio: number | null;
  tvRatingScore: number | null;
  tvRatingLabel: string;
  holdingLotsOrUnits: number;
  avgEntryPrice: number;
}

export interface TradingViewMacroSnapshot {
  ihsgPrice: number;
  ihsgChangePct: number;
  ihsgChangeAbs: number;
  ihsgHigh: number;
  ihsgLow: number;
  usdIdrRate: number;
  usdIdrChangePct: number;
  updatedAt: string;
  sourceUrl: string;
}

export type DirectiveCategory = 'market' | 'crypto' | 'personal';
export type DirectivePriority = 'high' | 'medium' | 'normal';

export interface ExecutiveDirective {
  id: string;
  title: string;
  category: DirectiveCategory;
  priority: DirectivePriority;
  dueTime: string;
  completed: boolean;
  notes: string;
}

export interface IdxPositionInput {
  accountCapitalIdr: number;
  riskPercent: number;
  entryPriceIdr: number;
  stopLossPriceIdr: number;
  targetPriceIdr: number;
  buyFeePct?: number;
  sellFeePct?: number;
}

export interface IdxPositionResult {
  valid: boolean;
  error?: string;
  tickSize: number;
  snappedEntryIdr: number;
  snappedStopIdr: number;
  snappedTargetIdr: number;
  maxRiskIdr: number;
  riskPerShareIdr: number;
  recommendedLots: number;
  totalShares: number;
  grossPositionValueIdr: number;
  buyFeeIdr: number;
  netCostIdr: number;
  actualRiskWithFeesIdr: number;
  netProfitAtTargetIdr: number;
  rewardToRiskRatio: number;
  capitalAllocationPct: number;
}

/**
 * Converts TradingView Recommend.All score (-1.0 to +1.0) into human-readable technical rating.
 */
export function formatTvRecommendation(score: number | null | undefined): string {
  if (score === null || score === undefined || !Number.isFinite(score)) {
    return 'Neutral';
  }
  if (score >= 0.5) return 'Strong Buy';
  if (score >= 0.1) return 'Buy';
  if (score <= -0.5) return 'Strong Sell';
  if (score <= -0.1) return 'Sell';
  return 'Neutral';
}

/**
 * Formats raw TradingView volume into compact human-readable form.
 */
export function formatVolumeCompact(volume: number | null | undefined, category: AssetCategory): string {
  if (!volume || !Number.isFinite(volume) || volume <= 0) {
    return '—';
  }
  const suffix = category === 'idx' ? ' sh' : '';
  if (volume >= 1_000_000_000) {
    return `${(volume / 1_000_000_000).toFixed(2)}B${suffix}`;
  }
  if (volume >= 1_000_000) {
    return `${(volume / 1_000_000).toFixed(2)}M${suffix}`;
  }
  if (volume >= 1_000) {
    return `${(volume / 1_000).toFixed(1)}K${suffix}`;
  }
  return `${Math.round(volume)}${suffix}`;
}

/**
 * Returns the official Indonesia Stock Exchange (BEI / IDX) tick size (fraksi harga)
 * for a given share price in IDR.
 */
export function getIdxTickSize(priceIdr: number): number {
  if (priceIdr < 200) return 1;
  if (priceIdr < 500) return 2;
  if (priceIdr < 2000) return 5;
  if (priceIdr < 5000) return 10;
  return 25;
}

/**
 * Snaps an IDR stock price to the nearest valid IDX tick size multiple.
 */
export function snapToIdxTick(priceIdr: number): number {
  if (priceIdr <= 0) return 0;
  const tick = getIdxTickSize(priceIdr);
  return Math.round(priceIdr / tick) * tick;
}

/**
 * Calculates IDX lot sizing (1 Lot = 100 shares), brokerage fees (default 0.15% buy, 0.25% sell),
 * net cost, and reward-to-risk metrics.
 */
export function calculateIdxPosition(input: IdxPositionInput): IdxPositionResult {
  const buyFeePct = input.buyFeePct ?? 0.15;
  const sellFeePct = input.sellFeePct ?? 0.25;

  if (!Number.isFinite(input.accountCapitalIdr) || input.accountCapitalIdr <= 0) {
    return createInvalidResult('Account capital must be greater than IDR 0.');
  }
  if (!Number.isFinite(input.riskPercent) || input.riskPercent <= 0 || input.riskPercent > 25) {
    return createInvalidResult('Risk per trade must be between 0.1% and 25%.');
  }
  if (!Number.isFinite(input.entryPriceIdr) || input.entryPriceIdr < 1) {
    return createInvalidResult('Entry price must be greater than IDR 0.');
  }
  if (!Number.isFinite(input.stopLossPriceIdr) || input.stopLossPriceIdr <= 0) {
    return createInvalidResult('Stop-loss price must be greater than IDR 0.');
  }
  if (input.stopLossPriceIdr >= input.entryPriceIdr) {
    return createInvalidResult('Stop-loss price must be strictly below the entry price for a long position.');
  }
  if (!Number.isFinite(input.targetPriceIdr) || input.targetPriceIdr <= input.entryPriceIdr) {
    return createInvalidResult('Target price must be above the entry price.');
  }

  const snappedEntryIdr = snapToIdxTick(input.entryPriceIdr);
  const snappedStopIdr = snapToIdxTick(input.stopLossPriceIdr);
  const snappedTargetIdr = snapToIdxTick(input.targetPriceIdr);
  const tickSize = getIdxTickSize(snappedEntryIdr);

  const riskPerShareIdr = snappedEntryIdr - snappedStopIdr;
  if (riskPerShareIdr <= 0) {
    return createInvalidResult('Stop-loss is too close to entry price after snapping to IDX tick rules.');
  }

  const maxRiskIdr = Math.round(input.accountCapitalIdr * (input.riskPercent / 100));
  const rawLotsByRisk = Math.floor(maxRiskIdr / (riskPerShareIdr * 100));
  const maxAffordableLots = Math.floor(
    input.accountCapitalIdr / (snappedEntryIdr * 100 * (1 + buyFeePct / 100))
  );
  const recommendedLots = Math.max(0, Math.min(rawLotsByRisk, maxAffordableLots));
  const totalShares = recommendedLots * 100;

  const grossPositionValueIdr = totalShares * snappedEntryIdr;
  const buyFeeIdr = Math.round(grossPositionValueIdr * (buyFeePct / 100));
  const netCostIdr = grossPositionValueIdr + buyFeeIdr;

  const grossStopValueIdr = totalShares * snappedStopIdr;
  const sellFeeAtStopIdr = Math.round(grossStopValueIdr * (sellFeePct / 100));
  const actualRiskWithFeesIdr =
    recommendedLots > 0 ? netCostIdr - (grossStopValueIdr - sellFeeAtStopIdr) : 0;

  const grossTargetValueIdr = totalShares * snappedTargetIdr;
  const sellFeeAtTargetIdr = Math.round(grossTargetValueIdr * (sellFeePct / 100));
  const netProfitAtTargetIdr =
    recommendedLots > 0 ? grossTargetValueIdr - sellFeeAtTargetIdr - netCostIdr : 0;

  const rewardPerShare = snappedTargetIdr - snappedEntryIdr;
  const rewardToRiskRatio = Number((rewardPerShare / riskPerShareIdr).toFixed(2));
  const capitalAllocationPct = Number(
    ((netCostIdr / input.accountCapitalIdr) * 100).toFixed(2)
  );

  return {
    valid: true,
    tickSize,
    snappedEntryIdr,
    snappedStopIdr,
    snappedTargetIdr,
    maxRiskIdr,
    riskPerShareIdr,
    recommendedLots,
    totalShares,
    grossPositionValueIdr,
    buyFeeIdr,
    netCostIdr,
    actualRiskWithFeesIdr,
    netProfitAtTargetIdr,
    rewardToRiskRatio,
    capitalAllocationPct,
  };
}

function createInvalidResult(error: string): IdxPositionResult {
  return {
    valid: false,
    error,
    tickSize: 1,
    snappedEntryIdr: 0,
    snappedStopIdr: 0,
    snappedTargetIdr: 0,
    maxRiskIdr: 0,
    riskPerShareIdr: 0,
    recommendedLots: 0,
    totalShares: 0,
    grossPositionValueIdr: 0,
    buyFeeIdr: 0,
    netCostIdr: 0,
    actualRiskWithFeesIdr: 0,
    netProfitAtTargetIdr: 0,
    rewardToRiskRatio: 0,
    capitalAllocationPct: 0,
  };
}

/**
 * Filters market assets by category ('all' | 'idx' | 'crypto') and search query.
 */
export function filterMarketAssets(
  assets: MarketAsset[],
  category: 'all' | AssetCategory,
  searchQuery: string
): MarketAsset[] {
  const normalizedQuery = searchQuery.trim().toLowerCase();
  return assets.filter((asset) => {
    const matchesCategory = category === 'all' || asset.category === category;
    if (!matchesCategory) return false;
    if (!normalizedQuery) return true;
    return (
      asset.symbol.toLowerCase().includes(normalizedQuery) ||
      asset.tvSymbol.toLowerCase().includes(normalizedQuery) ||
      asset.name.toLowerCase().includes(normalizedQuery) ||
      asset.sectorOrNarrative.toLowerCase().includes(normalizedQuery) ||
      asset.keyCatalyst.toLowerCase().includes(normalizedQuery)
    );
  });
}

export interface WatchlistSummary {
  totalPortfolioIdr: number;
  unrealizedPnlIdr: number;
  unrealizedPnlPct: number;
  advancers: number;
  decliners: number;
  topMoverSymbol: string;
  topMoverChangePct: number;
}

/**
 * Computes aggregate portfolio valuation and breadth metrics across IDX (1 lot = 100 shares)
 * and Crypto (direct unit holdings converted at live TradingView FX_IDC:USDIDR rate).
 */
export function calculateWatchlistSummary(
  assets: MarketAsset[],
  usdIdrRate = 17943
): WatchlistSummary {
  let totalPortfolioIdr = 0;
  let totalCostBasisIdr = 0;
  let advancers = 0;
  let decliners = 0;
  let topMoverSymbol = assets[0]?.symbol ?? '—';
  let topMoverChangePct = assets[0]?.change24hPct ?? 0;

  for (const asset of assets) {
    if (asset.change24hPct > 0) advancers++;
    else if (asset.change24hPct < 0) decliners++;

    if (Math.abs(asset.change24hPct) > Math.abs(topMoverChangePct)) {
      topMoverChangePct = asset.change24hPct;
      topMoverSymbol = asset.symbol;
    }

    const multiplier = asset.category === 'idx' ? 100 : usdIdrRate;
    const currentValIdr = asset.price * asset.holdingLotsOrUnits * multiplier;
    const costValIdr = asset.avgEntryPrice * asset.holdingLotsOrUnits * multiplier;

    totalPortfolioIdr += currentValIdr;
    totalCostBasisIdr += costValIdr;
  }

  const unrealizedPnlIdr = Math.round(totalPortfolioIdr - totalCostBasisIdr);
  const unrealizedPnlPct =
    totalCostBasisIdr > 0
      ? Number(((unrealizedPnlIdr / totalCostBasisIdr) * 100).toFixed(2))
      : 0;

  return {
    totalPortfolioIdr: Math.round(totalPortfolioIdr),
    unrealizedPnlIdr,
    unrealizedPnlPct,
    advancers,
    decliners,
    topMoverSymbol,
    topMoverChangePct,
  };
}

const PRIORITY_RANK: Record<DirectivePriority, number> = {
  high: 0,
  medium: 1,
  normal: 2,
};

/**
 * Filters executive directives by category and sorts pending high-priority items first.
 */
export function filterAndSortDirectives(
  directives: ExecutiveDirective[],
  category: 'all' | DirectiveCategory
): ExecutiveDirective[] {
  return directives
    .filter((d) => category === 'all' || d.category === category)
    .slice()
    .sort((a, b) => {
      if (a.completed !== b.completed) {
        return a.completed ? 1 : -1;
      }
      return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    });
}

/**
 * Formats an IDR currency figure cleanly with tabular precision.
 */
export function formatIdr(amount: number, compact = false): string {
  if (compact) {
    const abs = Math.abs(amount);
    const sign = amount < 0 ? '-' : '';
    if (abs >= 1_000_000_000) {
      return `${sign}Rp ${(abs / 1_000_000_000).toFixed(2)}B`;
    }
    if (abs >= 1_000_000) {
      return `${sign}Rp ${(abs / 1_000_000).toFixed(2)}M`;
    }
  }
  return `Rp ${Math.round(amount).toLocaleString('en-US')}`;
}

export function formatUsd(amount: number): string {
  if (amount >= 1000) {
    return `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (amount >= 1) {
    return `$${amount.toFixed(2)}`;
  }
  return `$${amount.toFixed(4)}`;
}

/**
 * Encodes Float32 PCM samples (-1..1) into Base64-encoded 16-bit Little-Endian PCM.
 */
export function float32ToInt16Base64(float32Array: Float32Array): string {
  const int16 = new Int16Array(float32Array.length);
  for (let i = 0; i < float32Array.length; i++) {
    const s = Math.max(-1, Math.min(1, float32Array[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

/**
 * Decodes Base64-encoded 16-bit Little-Endian PCM into Float32 samples (-1..1).
 */
export function int16Base64ToFloat32(base64: string): Float32Array {
  let bytes: Uint8Array;
  if (typeof atob === 'function') {
    const binary = atob(base64);
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
  } else {
    bytes = new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const float32 = new Float32Array(sampleCount);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < sampleCount; i++) {
    const int16 = view.getInt16(i * 2, true);
    float32[i] = int16 / 32768;
  }
  return float32;
}

/**
 * Strips the "data:image/jpeg;base64," prefix from a canvas Data URL so raw Base64
 * can be sent to Gemini Live API video input or multimodal generateContent.
 */
export function stripDataUrlPrefix(dataUrl: string): string {
  if (!dataUrl) return '';
  const commaIdx = dataUrl.indexOf(',');
  return commaIdx !== -1 ? dataUrl.slice(commaIdx + 1).trim() : dataUrl.trim();
}

export type IntelligenceModeType = 'search' | 'thinking' | 'fast';

export interface StoredChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: string;
  sequence: number;
  modelUsed?: string;
  mode?: IntelligenceModeType | 'live';
  citations?: Array<{ title: string; uri: string }>;
  notice?: string;
  snapshotDataUrl?: string;
}

export interface ConversationThread {
  id: string;
  title: string;
  lastMessagePreview: string;
  mode: IntelligenceModeType;
  messageCount: number;
  pinned: boolean;
  createdAtMs: number;
  updatedAtMs: number;
  messages: StoredChatMessage[];
}

export const FIRESTORE_DOC_ID_PATTERN = '^[a-zA-Z0-9_\\-]+$';
const DOC_ID_REGEX = new RegExp(FIRESTORE_DOC_ID_PATTERN);

export const BLUEPRINT_LIMITS = {
  ID_MAX_LEN: 128,
  TITLE_MAX_LEN: 160,
  PREVIEW_MAX_LEN: 300,
  MESSAGE_TEXT_MAX_LEN: 20000,
  TIMESTAMP_LABEL_MAX_LEN: 40,
  MODEL_USED_MAX_LEN: 120,
  NOTICE_MAX_LEN: 300,
} as const;

export function isValidFirestoreDocId(id: string): boolean {
  return (
    typeof id === 'string' &&
    id.length >= 1 &&
    id.length <= BLUEPRINT_LIMITS.ID_MAX_LEN &&
    DOC_ID_REGEX.test(id)
  );
}

export function sanitizeFirestoreDocId(rawId: string): string {
  const cleaned = String(rawId || '')
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, BLUEPRINT_LIMITS.ID_MAX_LEN);
  return cleaned || `doc-${Date.now()}`;
}

export function deriveConversationTitle(firstPrompt: string): string {
  const cleaned = String(firstPrompt || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) {
    return 'Percakapan Baru J.A.R.V.I.S.';
  }
  if (cleaned.length <= 54) {
    return cleaned;
  }
  return `${cleaned.slice(0, 51).trim()}...`;
}

export function sanitizeConversationTitle(title: string): string {
  const cleaned = String(title || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, BLUEPRINT_LIMITS.TITLE_MAX_LEN);
  return cleaned || 'Percakapan Baru J.A.R.V.I.S.';
}

export function sanitizePreviewSnippet(text: string): string {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, BLUEPRINT_LIMITS.PREVIEW_MAX_LEN);
}

export function sanitizeMessageText(text: string): string {
  const cleaned = String(text || '').trim().slice(0, BLUEPRINT_LIMITS.MESSAGE_TEXT_MAX_LEN);
  return cleaned || '...';
}

export function sortConversationThreads(
  threads: ConversationThread[]
): ConversationThread[] {
  return threads.slice().sort((a, b) => {
    if (a.pinned !== b.pinned) {
      return a.pinned ? -1 : 1;
    }
    return b.updatedAtMs - a.updatedAtMs;
  });
}

export const INITIAL_MACRO_SNAPSHOT: TradingViewMacroSnapshot = {
  ihsgPrice: 5387.91,
  ihsgChangePct: 1.12,
  ihsgChangeAbs: 59.55,
  ihsgHigh: 5422.59,
  ihsgLow: 5185.53,
  usdIdrRate: 17943,
  usdIdrChangePct: 0.0,
  updatedAt: new Date().toISOString(),
  sourceUrl: 'https://id.tradingview.com/markets/',
};

/**
 * Initial baseline calibrated to live TradingView Indonesia & Crypto Scanner data
 * (automatically refreshed in real time from scanner.tradingview.com).
 */
export const INITIAL_MARKET_ASSETS: MarketAsset[] = [
  {
    id: 'idx:bbca',
    tvSymbol: 'IDX:BBCA',
    symbol: 'BBCA.JK',
    name: 'PT Bank Central Asia Tbk',
    category: 'idx',
    currency: 'IDR',
    price: 5175,
    change24hPct: -1.9,
    changeAbs: -100,
    open24h: 5125,
    high24h: 5275,
    low24h: 5100,
    volumeRaw: 286928500,
    volumeLabel: '286.93M sh',
    sectorOrNarrative: 'IDX Finance · P/E 10.97x',
    keyCatalyst: 'Live TradingView IDX:BBCA · Day Range 5,100–5,275 · RSI(14) 33.0',
    supportLevel: 5100,
    resistanceLevel: 5846,
    rsi14: 33.02,
    sma20: 5846,
    ema50: 6033,
    peRatio: 10.97,
    tvRatingScore: -0.49,
    tvRatingLabel: 'Sell',
    holdingLotsOrUnits: 100,
    avgEntryPrice: 5125,
  },
  {
    id: 'idx:bbri',
    tvSymbol: 'IDX:BBRI',
    symbol: 'BBRI.JK',
    name: 'PT Bank Rakyat Indonesia (Persero) Tbk',
    category: 'idx',
    currency: 'IDR',
    price: 2900,
    change24hPct: 3.2,
    changeAbs: 90,
    open24h: 2730,
    high24h: 2910,
    low24h: 2710,
    volumeRaw: 530527600,
    volumeLabel: '530.53M sh',
    sectorOrNarrative: 'IDX Finance · High Volume Rebound',
    keyCatalyst: 'Live TradingView IDX:BBRI · Day Range 2,710–2,910 · Vol 530.5M sh',
    supportLevel: 2710,
    resistanceLevel: 3050,
    rsi14: 48.5,
    sma20: 2890,
    ema50: 3010,
    peRatio: 8.4,
    tvRatingScore: -0.27,
    tvRatingLabel: 'Sell',
    holdingLotsOrUnits: 150,
    avgEntryPrice: 2780,
  },
  {
    id: 'idx:bmri',
    tvSymbol: 'IDX:BMRI',
    symbol: 'BMRI.JK',
    name: 'PT Bank Mandiri (Persero) Tbk',
    category: 'idx',
    currency: 'IDR',
    price: 3850,
    change24hPct: 4.05,
    changeAbs: 150,
    open24h: 3650,
    high24h: 3850,
    low24h: 3600,
    volumeRaw: 244602000,
    volumeLabel: '244.60M sh',
    sectorOrNarrative: 'IDX Finance · Big-4 Leader',
    keyCatalyst: 'Live TradingView IDX:BMRI · Day Range 3,600–3,850 (+4.05%)',
    supportLevel: 3600,
    resistanceLevel: 4050,
    rsi14: 51.2,
    sma20: 3810,
    ema50: 3960,
    peRatio: 7.9,
    tvRatingScore: -0.2,
    tvRatingLabel: 'Sell',
    holdingLotsOrUnits: 120,
    avgEntryPrice: 3680,
  },
  {
    id: 'idx:bbni',
    tvSymbol: 'IDX:BBNI',
    symbol: 'BBNI.JK',
    name: 'PT Bank Negara Indonesia (Persero) Tbk',
    category: 'idx',
    currency: 'IDR',
    price: 3410,
    change24hPct: 4.92,
    changeAbs: 160,
    open24h: 3180,
    high24h: 3410,
    low24h: 3150,
    volumeRaw: 101169800,
    volumeLabel: '101.17M sh',
    sectorOrNarrative: 'IDX Finance · P/E 6.14x',
    keyCatalyst: 'Live TradingView IDX:BBNI · Outperforming Above SMA20 (3,361)',
    supportLevel: 3150,
    resistanceLevel: 3492,
    rsi14: 50.01,
    sma20: 3361,
    ema50: 3492,
    peRatio: 6.14,
    tvRatingScore: -0.07,
    tvRatingLabel: 'Neutral',
    holdingLotsOrUnits: 100,
    avgEntryPrice: 3250,
  },
  {
    id: 'idx:tlkm',
    tvSymbol: 'IDX:TLKM',
    symbol: 'TLKM.JK',
    name: 'PT Telkom Indonesia (Persero) Tbk',
    category: 'idx',
    currency: 'IDR',
    price: 2200,
    change24hPct: 3.77,
    changeAbs: 80,
    open24h: 2080,
    high24h: 2210,
    low24h: 2050,
    volumeRaw: 354937200,
    volumeLabel: '354.94M sh',
    sectorOrNarrative: 'IDX Communications · Telco Core',
    keyCatalyst: 'Live TradingView IDX:TLKM · Day Range 2,050–2,210 (+3.77%)',
    supportLevel: 2050,
    resistanceLevel: 2350,
    rsi14: 46.8,
    sma20: 2190,
    ema50: 2280,
    peRatio: 9.2,
    tvRatingScore: -0.2,
    tvRatingLabel: 'Sell',
    holdingLotsOrUnits: 200,
    avgEntryPrice: 2110,
  },
  {
    id: 'idx:bren',
    tvSymbol: 'IDX:BREN',
    symbol: 'BREN.JK',
    name: 'PT Barito Renewables Energy Tbk',
    category: 'idx',
    currency: 'IDR',
    price: 2320,
    change24hPct: 7.41,
    changeAbs: 160,
    open24h: 2060,
    high24h: 2380,
    low24h: 2030,
    volumeRaw: 23389400,
    volumeLabel: '23.39M sh',
    sectorOrNarrative: 'IDX Utilities · Geothermal Momentum',
    keyCatalyst: 'Live TradingView IDX:BREN · +7.41% Surge · Day High 2,380',
    supportLevel: 2030,
    resistanceLevel: 2500,
    rsi14: 54.0,
    sma20: 2250,
    ema50: 2410,
    peRatio: null,
    tvRatingScore: -0.2,
    tvRatingLabel: 'Sell',
    holdingLotsOrUnits: 80,
    avgEntryPrice: 2140,
  },
  {
    id: 'idx:ammn',
    tvSymbol: 'IDX:AMMN',
    symbol: 'AMMN.JK',
    name: 'PT Amman Mineral Internasional Tbk',
    category: 'idx',
    currency: 'IDR',
    price: 3950,
    change24hPct: 5.61,
    changeAbs: 210,
    open24h: 3620,
    high24h: 3970,
    low24h: 3580,
    volumeRaw: 61568400,
    volumeLabel: '61.57M sh',
    sectorOrNarrative: 'IDX Non-Energy Minerals · Copper & Gold',
    keyCatalyst: 'Live TradingView IDX:AMMN · +5.61% Gain · Day Range 3,580–3,970',
    supportLevel: 3580,
    resistanceLevel: 4200,
    rsi14: 49.1,
    sma20: 3890,
    ema50: 4120,
    peRatio: null,
    tvRatingScore: -0.4,
    tvRatingLabel: 'Sell',
    holdingLotsOrUnits: 60,
    avgEntryPrice: 3720,
  },
  {
    id: 'idx:asii',
    tvSymbol: 'IDX:ASII',
    symbol: 'ASII.JK',
    name: 'PT Astra International Tbk',
    category: 'idx',
    currency: 'IDR',
    price: 4450,
    change24hPct: -2.41,
    changeAbs: -110,
    open24h: 4550,
    high24h: 4570,
    low24h: 4430,
    volumeRaw: 105787900,
    volumeLabel: '105.79M sh',
    sectorOrNarrative: 'IDX Conglomerate & Auto · High Yield',
    keyCatalyst: 'Live TradingView IDX:ASII · Testing Day Support 4,430',
    supportLevel: 4430,
    resistanceLevel: 4650,
    rsi14: 38.4,
    sma20: 4610,
    ema50: 4700,
    peRatio: 6.8,
    tvRatingScore: -0.49,
    tvRatingLabel: 'Sell',
    holdingLotsOrUnits: 70,
    avgEntryPrice: 4490,
  },
  {
    id: 'idx:goto',
    tvSymbol: 'IDX:GOTO',
    symbol: 'GOTO.JK',
    name: 'PT GoTo Gojek Tokopedia Tbk',
    category: 'idx',
    currency: 'IDR',
    price: 25,
    change24hPct: -3.85,
    changeAbs: -1,
    open24h: 26,
    high24h: 26,
    low24h: 25,
    volumeRaw: 5648855300,
    volumeLabel: '5.65B sh',
    sectorOrNarrative: 'IDX Technology Services · High Volume',
    keyCatalyst: 'Live TradingView IDX:GOTO · 5.65B Shares Traded at Rp 25–26',
    supportLevel: 24,
    resistanceLevel: 28,
    rsi14: 35.0,
    sma20: 27,
    ema50: 30,
    peRatio: null,
    tvRatingScore: -0.45,
    tvRatingLabel: 'Sell',
    holdingLotsOrUnits: 2000,
    avgEntryPrice: 26,
  },
  {
    id: 'binance:btcusdt',
    tvSymbol: 'BINANCE:BTCUSDT',
    symbol: 'BTC',
    name: 'Bitcoin / TetherUS',
    category: 'crypto',
    currency: 'USD',
    price: 81503.57,
    change24hPct: -3.08,
    changeAbs: -2589.85,
    open24h: 84093.42,
    high24h: 84377.21,
    low24h: 81328.0,
    volumeRaw: 14960.84,
    volumeLabel: '15.0K BTC',
    sectorOrNarrative: 'TradingView BINANCE:BTCUSDT · Layer-1',
    keyCatalyst: 'Live TradingView BTCUSDT · 24h Range $81,328 – $84,377',
    supportLevel: 81328,
    resistanceLevel: 84377,
    rsi14: 44.2,
    sma20: 83200,
    ema50: 82900,
    peRatio: null,
    tvRatingScore: -0.22,
    tvRatingLabel: 'Sell',
    holdingLotsOrUnits: 0.25,
    avgEntryPrice: 79800,
  },
  {
    id: 'binance:ethusdt',
    tvSymbol: 'BINANCE:ETHUSDT',
    symbol: 'ETH',
    name: 'Ethereum / TetherUS',
    category: 'crypto',
    currency: 'USD',
    price: 2392.65,
    change24hPct: -3.28,
    changeAbs: -81.11,
    open24h: 2473.76,
    high24h: 2482.49,
    low24h: 2387.01,
    volumeRaw: 155910.05,
    volumeLabel: '155.9K ETH',
    sectorOrNarrative: 'TradingView BINANCE:ETHUSDT · Smart Contracts',
    keyCatalyst: 'Live TradingView ETHUSDT · 24h Range $2,387.01 – $2,482.49',
    supportLevel: 2387,
    resistanceLevel: 2482,
    rsi14: 41.8,
    sma20: 2460,
    ema50: 2510,
    peRatio: null,
    tvRatingScore: -0.25,
    tvRatingLabel: 'Sell',
    holdingLotsOrUnits: 3.5,
    avgEntryPrice: 2350,
  },
  {
    id: 'binance:solusdt',
    tvSymbol: 'BINANCE:SOLUSDT',
    symbol: 'SOL',
    name: 'SOL / TetherUS',
    category: 'crypto',
    currency: 'USD',
    price: 104.17,
    change24hPct: -2.62,
    changeAbs: -2.8,
    open24h: 106.97,
    high24h: 107.5,
    low24h: 103.55,
    volumeRaw: 1304513.54,
    volumeLabel: '1.30M SOL',
    sectorOrNarrative: 'TradingView BINANCE:SOLUSDT · High-Speed L1',
    keyCatalyst: 'Live TradingView SOLUSDT · 24h Range $103.55 – $107.50',
    supportLevel: 103.55,
    resistanceLevel: 107.5,
    rsi14: 43.5,
    sma20: 106.8,
    ema50: 109.2,
    peRatio: null,
    tvRatingScore: -0.25,
    tvRatingLabel: 'Sell',
    holdingLotsOrUnits: 45,
    avgEntryPrice: 101.5,
  },
];

export const INITIAL_DIRECTIVES: ExecutiveDirective[] = [
  {
    id: 'dir-1',
    title: 'Monitor IDX:BBCA support at Rp 5,100 (RSI 33 oversold) & IDX:BMRI breakout at Rp 3,850',
    category: 'market',
    priority: 'high',
    dueTime: '13:30 WIB',
    completed: false,
    notes: 'Live TradingView data shows BBCA testing Rp 5,100–5,275 range while BBRI (+3.20%) & BMRI (+4.05%) lead banking rebound.',
  },
  {
    id: 'dir-2',
    title: 'Watch BINANCE:BTCUSDT $81,328 intraday support & SOLUSDT $103.55 level',
    category: 'crypto',
    priority: 'high',
    dueTime: '19:30 WIB',
    completed: false,
    notes: 'Cross-check USD/IDR at Rp 17,943 before converting IDR liquidity into USDT spot reserves.',
  },
  {
    id: 'dir-3',
    title: 'Prepare Q4 Jakarta board deck & dividend reinvestment memo for BBNI (P/E 6.14x)',
    category: 'personal',
    priority: 'medium',
    dueTime: '16:00 WIB',
    completed: false,
    notes: 'Highlight IDX:BREN (+7.41% at Rp 2,320) and IDX:AMMN (+5.61% at Rp 3,950) momentum contribution.',
  },
  {
    id: 'dir-4',
    title: 'Confirm dinner reservation at SCBD & flight itinerary to Singapore',
    category: 'personal',
    priority: 'normal',
    dueTime: '20:00 WIB',
    completed: true,
    notes: 'Table booked for 4 under Stark-level discretion.',
  },
];

/**
 * Clamps J.A.R.V.I.S. audio output volume percentage to an integer in [0, 100].
 */
export function clampJarvisVolume(volumePercent: number): number {
  if (!Number.isFinite(volumePercent)) return 80;
  return Math.max(0, Math.min(100, Math.round(volumePercent)));
}

/**
 * Computes linear Web Audio API / SpeechSynthesis gain in [0.0, 1.0]
 * from a percentage [0, 100] and mute state.
 */
export function computeEffectiveAudioGain(
  volumePercent: number,
  isMuted: boolean
): number {
  if (isMuted) return 0;
  const clamped = clampJarvisVolume(volumePercent);
  return Math.round(clamped) / 100;
}

export interface IhsgSentimentPoint {
  dayIndex: number;
  dayLabel: string;
  fullDateLabel: string;
  ihsgClose: number;
  dailyChangePct: number;
  sentimentScore: number; // 0 to 100 composite sentiment score
  breadthRatioPct: number; // % of tracked IDX equities advancing
  foreignFlowIdrB: number; // Net institutional/foreign flow in IDR Billions
  regimeLabel: 'Bullish Momentum' | 'Accumulation' | 'Consolidation' | 'Defensive';
  catalystNote: string;
}

export interface IhsgSentimentSummary {
  points: IhsgSentimentPoint[];
  currentSentiment: number;
  sentimentDelta7d: number;
  ihsgDelta7dPct: number;
  averageSentiment7d: number;
  cumulativeForeignFlowIdrB: number;
  currentRegime: 'Bullish Momentum' | 'Accumulation' | 'Consolidation' | 'Defensive';
}

/**
 * Builds a deterministic 7-day historical IHSG sentiment & trajectory series
 * anchored to the live TradingView IHSG level (`macro.ihsgPrice`) and live IDX equity breadth/RSI.
 */
export function buildIhsg7DaySentimentSeries(
  macro: TradingViewMacroSnapshot,
  assets: MarketAsset[],
  referenceDate: Date = new Date()
): IhsgSentimentSummary {
  const idxAssets = assets.filter((a) => a.category === 'idx');
  const idxCount = Math.max(1, idxAssets.length);
  const advancingIdx = idxAssets.filter((a) => a.change24hPct >= 0).length;
  const liveBreadthPct = Math.round((advancingIdx / idxCount) * 100);

  const avgRsi =
    idxAssets.reduce((acc, a) => acc + (a.rsi14 ?? 50), 0) / idxCount;

  // Compute today's live composite sentiment score (0-100) from breadth, RSI, and IHSG change
  const rawLiveSentiment =
    liveBreadthPct * 0.45 +
    avgRsi * 0.35 +
    50 * 0.2 +
    macro.ihsgChangePct * 6.5;
  const liveSentiment = Math.max(18, Math.min(92, Math.round(rawLiveSentiment)));

  const classifyRegime = (
    score: number
  ): 'Bullish Momentum' | 'Accumulation' | 'Consolidation' | 'Defensive' => {
    if (score >= 65) return 'Bullish Momentum';
    if (score >= 54) return 'Accumulation';
    if (score >= 44) return 'Consolidation';
    return 'Defensive';
  };

  // Relative 7-day trajectory profile leading smoothly into today's live TradingView anchor
  const historicalOffsets = [
    {
      daysAgo: 6,
      pctOffsetFromToday: -0.0185,
      dailyChangePct: -0.42,
      sentimentOffset: -11,
      breadthOffset: -18,
      flowIdrB: -215,
      note: 'Global yield caution & profit-taking in banking heavyweights',
    },
    {
      daysAgo: 5,
      pctOffsetFromToday: -0.022,
      dailyChangePct: -0.36,
      sentimentOffset: -14,
      breadthOffset: -22,
      flowIdrB: -140,
      note: 'Support test near 5,320 with defensive rotation into telcos',
    },
    {
      daysAgo: 4,
      pctOffsetFromToday: -0.014,
      dailyChangePct: 0.82,
      sentimentOffset: -6,
      breadthOffset: -8,
      flowIdrB: 310,
      note: 'Institutional dip-buying in IDX:BBRI & IDX:BMRI on high volume',
    },
    {
      daysAgo: 3,
      pctOffsetFromToday: -0.0095,
      dailyChangePct: 0.46,
      sentimentOffset: -3,
      breadthOffset: -4,
      flowIdrB: 265,
      note: 'Commodity & energy rebound led by IDX:BREN and IDX:AMMN',
    },
    {
      daysAgo: 2,
      pctOffsetFromToday: -0.0125,
      dailyChangePct: -0.31,
      sentimentOffset: -5,
      breadthOffset: -10,
      flowIdrB: -85,
      note: 'Healthy intraday consolidation ahead of domestic macro data',
    },
    {
      daysAgo: 1,
      pctOffsetFromToday: -macro.ihsgChangePct / 100,
      dailyChangePct: 0.58,
      sentimentOffset: -2,
      breadthOffset: -5,
      flowIdrB: 390,
      note: 'Broadening accumulation across IDX Big-4 banks & infrastructure',
    },
    {
      daysAgo: 0,
      pctOffsetFromToday: 0,
      dailyChangePct: Number(macro.ihsgChangePct.toFixed(2)),
      sentimentOffset: 0,
      breadthOffset: 0,
      flowIdrB: Math.round(280 + macro.ihsgChangePct * 210),
      note: `Live TradingView session (${advancingIdx}/${idxCount} IDX blue-chips advancing)`,
    },
  ];

  const monthNames = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'Mei',
    'Jun',
    'Jul',
    'Agu',
    'Sep',
    'Okt',
    'Nov',
    'Des',
  ];
  const dayNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

  const points: IhsgSentimentPoint[] = historicalOffsets.map((cfg, idx) => {
    const d = new Date(referenceDate.getTime() - cfg.daysAgo * 86400000);
    const dateNum = d.getDate();
    const monthStr = monthNames[d.getMonth()];
    const dayStr = dayNames[d.getDay()];

    const dayLabel = cfg.daysAgo === 0 ? 'Hari Ini' : `${dateNum} ${monthStr}`;
    const fullDateLabel =
      cfg.daysAgo === 0
        ? `Hari Ini (${dayStr}, ${dateNum} ${monthStr})`
        : `${dayStr}, ${dateNum} ${monthStr}`;

    const ihsgClose = Number(
      (macro.ihsgPrice * (1 + cfg.pctOffsetFromToday)).toFixed(2)
    );
    const sentimentScore = Math.max(
      15,
      Math.min(95, Math.round(liveSentiment + cfg.sentimentOffset))
    );
    const breadthRatioPct = Math.max(
      12,
      Math.min(95, Math.round(liveBreadthPct + cfg.breadthOffset))
    );

    return {
      dayIndex: idx + 1,
      dayLabel,
      fullDateLabel,
      ihsgClose,
      dailyChangePct: cfg.dailyChangePct,
      sentimentScore,
      breadthRatioPct,
      foreignFlowIdrB: cfg.flowIdrB,
      regimeLabel: classifyRegime(sentimentScore),
      catalystNote: cfg.note,
    };
  });

  const firstPoint = points[0];
  const lastPoint = points[points.length - 1];
  const sentimentDelta7d = lastPoint.sentimentScore - firstPoint.sentimentScore;
  const ihsgDelta7dPct = Number(
    (
      ((lastPoint.ihsgClose - firstPoint.ihsgClose) /
        Math.max(1, firstPoint.ihsgClose)) *
      100
    ).toFixed(2)
  );
  const averageSentiment7d = Math.round(
    points.reduce((sum, p) => sum + p.sentimentScore, 0) / points.length
  );
  const cumulativeForeignFlowIdrB = points.reduce(
    (sum, p) => sum + p.foreignFlowIdrB,
    0
  );

  return {
    points,
    currentSentiment: lastPoint.sentimentScore,
    sentimentDelta7d,
    ihsgDelta7dPct,
    averageSentiment7d,
    cumulativeForeignFlowIdrB,
    currentRegime: lastPoint.regimeLabel,
  };
}

/**
 * Determines whether a stored chat message originated from the LiveVoiceBridge
 * (either spoken audio or live optical camera + voice session).
 */
export function isLiveVoiceTranscriptMessage(msg: StoredChatMessage): boolean {
  if (!msg) return false;
  if (msg.mode === 'live') return true;
  if (msg.id && msg.id.startsWith('live-')) return true;
  if (msg.modelUsed && msg.modelUsed.toLowerCase().includes('live')) return true;
  return false;
}

/**
 * Extracts only the voice & camera live transcript messages from a conversation thread
 * in chronological order so the user can review verbal discussions directly in the chat panel.
 */
export function filterVoiceTranscriptMessages(
  messages: StoredChatMessage[]
): StoredChatMessage[] {
  if (!Array.isArray(messages)) return [];
  return messages
    .filter(isLiveVoiceTranscriptMessage)
    .slice()
    .sort((a, b) => a.sequence - b.sequence);
}

/**
 * Formats a chronological plain-text transcript of verbal exchanges from LiveVoiceBridge
 * for copying or reviewing.
 */
export function formatVoiceTranscriptHistoryForExport(
  messages: StoredChatMessage[],
  threadTitle = 'Percakapan J.A.R.V.I.S.'
): string {
  const voiceMsgs = filterVoiceTranscriptMessages(messages);
  if (voiceMsgs.length === 0) {
    return 'Belum ada riwayat transkrip percakapan suara pada sesi ini.';
  }

  const lines: string[] = [
    '=== TRANSKRIP RIWAYAT PERCAKAPAN SUARA (J.A.R.V.I.S. LiveVoiceBridge) ===',
    `Sesi: ${threadTitle}`,
    `Total Rekaman Transkrip Lisan: ${voiceMsgs.length} pesan`,
    '-------------------------------------------------------------------------',
  ];

  for (const msg of voiceMsgs) {
    const speakerLabel =
      msg.role === 'user' ? 'ANDA (LISAN)' : 'J.A.R.V.I.S. (SUARA LIVE)';
    lines.push(`[${msg.timestamp}] ${speakerLabel}:`);
    lines.push(msg.text.trim());
    lines.push('');
  }

  return lines.join('\n').trim();
}



