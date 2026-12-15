import React, { useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart2,
  ExternalLink,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';
import {
  AssetCategory,
  MarketAsset,
  TradingViewMacroSnapshot,
  calculateWatchlistSummary,
  filterMarketAssets,
  formatIdr,
  formatUsd,
} from '../utils/marketAndAssistantLogic';
import { IhsgSentimentTrendChart } from './IhsgSentimentTrendChart';

interface MarketTerminalViewProps {
  assets: MarketAsset[];
  macro: TradingViewMacroSnapshot;
  isSyncingTv: boolean;
  onSyncTradingView: () => void;
  onAddAsset: (asset: MarketAsset) => void;
  onAskJarvisAboutAsset: (asset: MarketAsset) => void;
  onAskJarvisOutlook?: (summaryPrompt: string) => void;
}

interface TickerIntelState {
  symbol: string;
  loading: boolean;
  intel: string | null;
  modelUsed?: string;
  citations: Array<{ title: string; uri: string }>;
  error?: string;
}

export const MarketTerminalView: React.FC<MarketTerminalViewProps> = ({
  assets,
  macro,
  isSyncingTv,
  onSyncTradingView,
  onAddAsset,
  onAskJarvisAboutAsset,
  onAskJarvisOutlook,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<'all' | AssetCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [selectedChartSymbol, setSelectedChartSymbol] = useState<string>('IDX:BBCA');
  const [showLiveChart, setShowLiveChart] = useState<boolean>(true);

  // Add Asset via Live TradingView Lookup State
  const [newSymbol, setNewSymbol] = useState('');
  const [newCategory, setNewCategory] = useState<AssetCategory>('idx');
  const [newHoldings, setNewHoldings] = useState('50');
  const [newAvgEntry, setNewAvgEntry] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Live Google Search Catalyst State
  const [activeIntel, setActiveIntel] = useState<TickerIntelState | null>(null);

  const filteredAssets = filterMarketAssets(assets, categoryFilter, searchQuery);
  const summary = calculateWatchlistSummary(assets, macro.usdIdrRate);

  const handleScanCatalyst = async (asset: MarketAsset) => {
    setActiveIntel({
      symbol: asset.tvSymbol,
      loading: true,
      intel: null,
      citations: [],
    });

    try {
      const response = await fetch('/api/gemini/ticker-intel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: asset.symbol,
          tvSymbol: asset.tvSymbol,
          name: asset.name,
          category:
            asset.category === 'idx'
              ? 'Indonesia Stock Exchange (IDX / BEI)'
              : 'Crypto Asset',
          price: asset.price,
          change24hPct: asset.change24hPct,
          rsi14: asset.rsi14,
          sma20: asset.sma20,
          tvRatingLabel: asset.tvRatingLabel,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to scan live catalyst.');
      }
      setActiveIntel({
        symbol: asset.tvSymbol,
        loading: false,
        intel: data.intel,
        modelUsed: data.modelUsed,
        citations: data.citations || [],
      });
    } catch (err: any) {
      setActiveIntel({
        symbol: asset.tvSymbol,
        loading: false,
        intel: null,
        citations: [],
        error: err?.message || 'Unable to retrieve live search grounding right now.',
      });
    }
  };

  const handleCreateAssetFromTradingView = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanSymbol = newSymbol.trim().toUpperCase();
    const parsedHoldings = Number(newHoldings || '0');
    const parsedEntry = newAvgEntry.trim() ? Number(newAvgEntry) : undefined;

    if (!cleanSymbol) {
      setFormError(
        'Please enter a valid TradingView ticker symbol (e.g., ADRO, ANTM, TPIA, or BNB).'
      );
      return;
    }
    if (!Number.isFinite(parsedHoldings) || parsedHoldings < 0) {
      setFormError('Holdings cannot be negative.');
      return;
    }

    setLookupLoading(true);
    try {
      const response = await fetch('/api/market/tradingview/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: cleanSymbol,
          category: newCategory,
          holdings: parsedHoldings,
          avgEntryPrice: parsedEntry,
        }),
      });

      const data = await response.json();
      if (!response.ok || !data.asset) {
        throw new Error(
          data.error || `Could not find ${cleanSymbol} on TradingView.`
        );
      }

      onAddAsset(data.asset);
      setSelectedChartSymbol(data.asset.tvSymbol);
      setNewSymbol('');
      setNewHoldings('50');
      setNewAvgEntry('');
      setShowAddForm(false);
    } catch (err: any) {
      setFormError(err?.message || 'Failed to lookup ticker on TradingView.');
    } finally {
      setLookupLoading(false);
    }
  };

  const formattedUpdatedTime = new Date(macro.updatedAt).toLocaleTimeString(
    'en-GB',
    {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }
  );

  return (
    <div className="space-y-8">
      {/* Section Header & Live TradingView Macro Strip */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 border-b border-slate-800 pb-6">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-400 flex-wrap">
            <a
              href="https://id.tradingview.com/markets/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-sky-400 hover:underline inline-flex items-center gap-1 font-medium"
            >
              <span>Live Feed: id.tradingview.com/markets</span>
              <ExternalLink className="w-3 h-3" />
            </a>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Synced {formattedUpdatedTime} WIB
            </span>
          </div>
          <h1 className="text-2xl font-bold text-slate-100 mt-1 tracking-tight">
            TradingView Live IDX &amp; Crypto Radar
          </h1>
        </div>

        {/* 4-Column Live Macro & Portfolio Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 lg:gap-8">
          <div>
            <div className="text-xs text-slate-400">IHSG (IDX:COMPOSITE)</div>
            <div className="text-lg font-semibold font-mono tabular-nums text-slate-100 mt-0.5 flex items-baseline gap-1.5">
              <span>{macro.ihsgPrice.toLocaleString('en-US')}</span>
              <span
                className={`text-xs ${
                  macro.ihsgChangePct >= 0 ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {macro.ihsgChangePct >= 0 ? '+' : ''}
                {macro.ihsgChangePct}%
              </span>
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-400">USD / IDR (FX_IDC)</div>
            <div className="text-lg font-semibold font-mono tabular-nums text-slate-100 mt-0.5">
              {formatIdr(macro.usdIdrRate)}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-400">Tracked Portfolio (IDR)</div>
            <div className="text-lg font-semibold font-mono tabular-nums text-slate-100 mt-0.5">
              {formatIdr(summary.totalPortfolioIdr, true)}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-400">Session Breadth</div>
            <div className="text-lg font-semibold font-mono tabular-nums text-sky-400 mt-0.5">
              {summary.advancers} Up / {summary.decliners} Down
            </div>
          </div>
        </div>
      </div>

      {/* 7-Day Historical IHSG Sentiment & Trajectory Trend Line (Recharts) */}
      <IhsgSentimentTrendChart
        macro={macro}
        assets={assets}
        onAskJarvisOutlook={onAskJarvisOutlook}
      />

      {/* Filter, Search & Live Sync Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div
          role="group"
          aria-label="Filter market assets by asset class"
          className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg self-start"
        >
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              categoryFilter === 'all'
                ? 'bg-sky-500 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            All Assets ({assets.length})
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter('idx')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              categoryFilter === 'idx'
                ? 'bg-sky-500 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            IDX Equities ({assets.filter((a) => a.category === 'idx').length})
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter('crypto')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              categoryFilter === 'crypto'
                ? 'bg-sky-500 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Crypto Assets ({assets.filter((a) => a.category === 'crypto').length})
          </button>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Search tickers, names, or catalysts"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter ticker (e.g. BBCA, BREN, BTC)..."
              className="w-full bg-slate-900 border border-slate-800 rounded-lg pl-9 pr-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
            />
          </div>

          <button
            type="button"
            onClick={onSyncTradingView}
            disabled={isSyncingTv}
            className="px-3.5 py-2 text-xs font-medium text-slate-100 bg-slate-900 border border-slate-700 hover:border-sky-500 rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isSyncingTv ? 'animate-spin text-sky-400' : ''}`}
            />
            <span>{isSyncingTv ? 'Syncing...' : 'Sync TradingView'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowLiveChart((prev) => !prev)}
            className="px-3.5 py-2 text-xs font-medium text-slate-100 bg-slate-900 border border-slate-700 hover:border-sky-500 rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
          >
            <BarChart2 className="w-3.5 h-3.5 text-sky-400" />
            <span>{showLiveChart ? 'Hide TV Chart' : 'Show TV Chart'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="px-3.5 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showAddForm ? 'Close Form' : 'Add TradingView Ticker'}</span>
          </button>
        </div>
      </div>

      {/* Expandable Add Ticker Form (Direct Live Lookup from scanner.tradingview.com) */}
      {showAddForm && (
        <form
          onSubmit={handleCreateAssetFromTradingView}
          aria-label="Add new IDX or Crypto ticker from live TradingView Scanner"
          className="p-5 bg-slate-900/90 border border-slate-800 rounded-xl space-y-4"
        >
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-sm font-semibold text-slate-100">
              Add Live Ticker from TradingView (scanner.tradingview.com)
            </h2>
            <span className="text-xs text-slate-400">
              Price, 24h High/Low, Volume, RSI(14) &amp; SMA(20) are fetched automatically in real time
            </span>
          </div>

          {formError && (
            <p role="alert" className="text-xs text-red-400">
              {formError}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="new-ticker-category" className="block text-xs text-slate-400 mb-1">
                Exchange / Asset Class
              </label>
              <select
                id="new-ticker-category"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as AssetCategory)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100"
              >
                <option value="idx">Indonesia Stock Exchange (IDX:)</option>
                <option value="crypto">Crypto Spot (BINANCE:)</option>
              </select>
            </div>

            <div>
              <label htmlFor="new-ticker-symbol" className="block text-xs text-slate-400 mb-1">
                TradingView Symbol
              </label>
              <input
                id="new-ticker-symbol"
                type="text"
                value={newSymbol}
                onChange={(e) => setNewSymbol(e.target.value)}
                placeholder={
                  newCategory === 'idx'
                    ? 'e.g. ADRO, ANTM, TPIA, UNVR'
                    : 'e.g. BNB, XRP, DOGE, SUI'
                }
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono"
              />
            </div>

            <div>
              <label htmlFor="new-ticker-holdings" className="block text-xs text-slate-400 mb-1">
                Your Holdings ({newCategory === 'idx' ? 'Lots' : 'Units'})
              </label>
              <input
                id="new-ticker-holdings"
                type="number"
                step="any"
                value={newHoldings}
                onChange={(e) => setNewHoldings(e.target.value)}
                placeholder="50"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono"
              />
            </div>

            <div>
              <label htmlFor="new-ticker-entry" className="block text-xs text-slate-400 mb-1">
                Avg Entry Price (Optional, defaults to Live TV Price)
              </label>
              <input
                id="new-ticker-entry"
                type="number"
                step="any"
                value={newAvgEntry}
                onChange={(e) => setNewAvgEntry(e.target.value)}
                placeholder="Auto from TradingView"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-4 py-2 text-xs font-medium text-slate-400 hover:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={lookupLoading}
              className="px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {lookupLoading ? 'Querying TradingView...' : 'Fetch & Add from TradingView'}
            </button>
          </div>
        </form>
      )}

      {/* Native Live TradingView Technical & Price Action Visualizer (Zero Cross-Origin Iframe Overhead) */}
      {showLiveChart && (() => {
        const activeAsset =
          assets.find((a) => a.tvSymbol === selectedChartSymbol) || assets[0];
        if (!activeAsset) return null;

        const isUp = activeAsset.change24hPct >= 0;
        const rangeSpan = Math.max(0.0001, activeAsset.high24h - activeAsset.low24h);
        const closePctInRange = Math.min(
          100,
          Math.max(0, ((activeAsset.price - activeAsset.low24h) / rangeSpan) * 100)
        );
        const openPctInRange = Math.min(
          100,
          Math.max(0, ((activeAsset.open24h - activeAsset.low24h) / rangeSpan) * 100)
        );
        const rsiVal = activeAsset.rsi14 ?? 50;
        const fmtVal = (v: number) =>
          activeAsset.currency === 'IDR' ? formatIdr(v) : formatUsd(v);

        return (
          <section
            aria-label={`Live TradingView Telemetry for ${activeAsset.tvSymbol}`}
            className="border border-slate-800 rounded-xl bg-slate-900/70 overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-4 flex-wrap">
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <BarChart2 className="w-4 h-4 text-sky-400" />
                <span className="font-semibold text-slate-100">
                  TradingView Live Technical Structure: {activeAsset.tvSymbol}
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-slate-400">{activeAsset.name}</span>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto">
                {assets.slice(0, 8).map((a) => (
                  <button
                    key={a.tvSymbol}
                    type="button"
                    onClick={() => setSelectedChartSymbol(a.tvSymbol)}
                    className={`px-2.5 py-1 text-xs font-mono rounded transition-colors whitespace-nowrap shrink-0 ${
                      selectedChartSymbol === a.tvSymbol
                        ? 'bg-sky-500 text-slate-950 font-semibold'
                        : 'bg-slate-950 text-slate-400 hover:text-slate-200 border border-slate-800'
                    }`}
                  >
                    {a.tvSymbol}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
              {/* Left 5 Cols: Primary Quote & OHLC Readout */}
              <div className="lg:col-span-5 space-y-4">
                <div className="flex items-baseline justify-between gap-4">
                  <div>
                    <div className="text-xs text-slate-400 font-mono">
                      {activeAsset.tvSymbol} · {activeAsset.sectorOrNarrative}
                    </div>
                    <div className="text-3xl font-bold font-mono tabular-nums text-slate-100 mt-1">
                      {fmtVal(activeAsset.price)}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div
                      className={`text-base font-semibold inline-flex items-center gap-1 ${
                        isUp ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {isUp ? (
                        <ArrowUpRight className="w-4 h-4" />
                      ) : (
                        <ArrowDownRight className="w-4 h-4" />
                      )}
                      <span>
                        {isUp ? '+' : ''}
                        {activeAsset.change24hPct.toFixed(2)}%
                      </span>
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      {activeAsset.changeAbs >= 0 ? '+' : ''}
                      {activeAsset.changeAbs.toLocaleString('en-US')} today
                    </div>
                  </div>
                </div>

                {/* Intraday Low-to-High Range Bar */}
                <div className="space-y-1.5 pt-1">
                  <div className="flex justify-between text-xs font-mono tabular-nums text-slate-400">
                    <span>Low: {fmtVal(activeAsset.low24h)}</span>
                    <span>Open: {fmtVal(activeAsset.open24h)}</span>
                    <span>High: {fmtVal(activeAsset.high24h)}</span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-950 border border-slate-800 relative overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        isUp ? 'bg-emerald-500/70' : 'bg-sky-500/70'
                      }`}
                      style={{
                        marginLeft: `${Math.min(openPctInRange, closePctInRange)}%`,
                        width: `${Math.max(
                          6,
                          Math.abs(closePctInRange - openPctInRange)
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Right 7 Cols: Live TradingView Oscillators & Moving Averages */}
              <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-lg bg-slate-950/70 border border-slate-800/80">
                  <div className="text-xs text-slate-400">RSI (14)</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-slate-100 mt-1">
                    {activeAsset.rsi14 !== null ? activeAsset.rsi14 : '—'}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {rsiVal < 35
                      ? 'Oversold Zone (<35)'
                      : rsiVal > 70
                      ? 'Overbought (>70)'
                      : 'Neutral Momentum'}
                  </div>
                </div>

                <div className="p-3.5 rounded-lg bg-slate-950/70 border border-slate-800/80">
                  <div className="text-xs text-slate-400">SMA (20)</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-slate-100 mt-1 whitespace-nowrap">
                    {activeAsset.sma20 !== null
                      ? activeAsset.sma20.toLocaleString('en-US')
                      : '—'}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {activeAsset.sma20 && activeAsset.price >= activeAsset.sma20
                      ? 'Price Above SMA20'
                      : 'Below SMA20'}
                  </div>
                </div>

                <div className="p-3.5 rounded-lg bg-slate-950/70 border border-slate-800/80">
                  <div className="text-xs text-slate-400">EMA (50)</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-slate-100 mt-1 whitespace-nowrap">
                    {activeAsset.ema50 !== null
                      ? activeAsset.ema50.toLocaleString('en-US')
                      : '—'}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Vol {activeAsset.volumeLabel}
                  </div>
                </div>

                <div className="p-3.5 rounded-lg bg-slate-950/70 border border-slate-800/80">
                  <div className="text-xs text-slate-400">TV Technical Rating</div>
                  <div className="text-base font-semibold font-mono text-sky-400 mt-1 whitespace-nowrap">
                    {activeAsset.tvRatingLabel}
                  </div>
                  <a
                    href={`https://id.tradingview.com/symbols/${activeAsset.tvSymbol.replace(
                      ':',
                      '-'
                    )}/`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] text-slate-400 hover:text-sky-400 inline-flex items-center gap-1 mt-0.5"
                  >
                    <span>Full Chart on TV</span>
                    <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                </div>
              </div>
            </div>
          </section>
        );
      })()}

      {/* Live Search Grounding Catalyst Drawer */}
      {activeIntel && (
        <div
          aria-live="polite"
          className="p-5 bg-slate-900 border border-sky-500/40 rounded-xl space-y-3"
        >
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2 text-xs text-sky-400">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span className="font-semibold">
                Live TradingView + Google Search Report: {activeIntel.symbol}
              </span>
              {activeIntel.modelUsed && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-slate-400">{activeIntel.modelUsed}</span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setActiveIntel(null)}
              className="text-xs text-slate-400 hover:text-slate-200"
            >
              Dismiss
            </button>
          </div>

          {activeIntel.loading ? (
            <p className="text-xs text-slate-300 animate-pulse">
              J.A.R.V.I.S. is combining live TradingView technicals for {activeIntel.symbol} with Google Search news &amp; filings...
            </p>
          ) : activeIntel.error ? (
            <p className="text-xs text-red-400">{activeIntel.error}</p>
          ) : (
            <div className="text-sm text-slate-200 whitespace-pre-line leading-relaxed">
              {activeIntel.intel}
            </div>
          )}

          {activeIntel.citations.length > 0 && (
            <div className="pt-2 border-t border-slate-800 flex items-center gap-4 flex-wrap text-xs text-slate-400">
              <span>Verified Sources:</span>
              {activeIntel.citations.slice(0, 4).map((cite, idx) => (
                <a
                  key={idx}
                  href={cite.uri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sky-400 hover:underline inline-flex items-center gap-1"
                >
                  <span className="truncate max-w-xs">{cite.title}</span>
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
              ))}
            </div>
          )}
        </div>
      )}

      {/* High-Density Live TradingView Market Table */}
      <div className="border border-slate-800 rounded-xl overflow-hidden bg-slate-900/60">
        {filteredAssets.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-300">
              No IDX equities or crypto assets match &ldquo;{searchQuery}&rdquo;.
            </p>
            <button
              type="button"
              onClick={() => {
                setCategoryFilter('all');
                setSearchQuery('');
              }}
              className="px-4 py-2 text-xs font-medium text-slate-950 bg-sky-400 rounded-lg hover:bg-sky-300 transition-colors"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-xs text-slate-400 bg-slate-950/60">
                  <th className="py-3 px-4 font-medium whitespace-nowrap">
                    TradingView Symbol &amp; Telemetry
                  </th>
                  <th className="py-3 px-4 font-medium text-right whitespace-nowrap">
                    Live Price
                  </th>
                  <th className="py-3 px-4 font-medium text-right whitespace-nowrap">
                    24h Change
                  </th>
                  <th className="py-3 px-4 font-medium text-right whitespace-nowrap">
                    Day Range (Low / High)
                  </th>
                  <th className="py-3 px-4 font-medium text-right whitespace-nowrap">
                    RSI(14) · SMA(20)
                  </th>
                  <th className="py-3 px-4 font-medium text-right whitespace-nowrap">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-sm">
                {filteredAssets.map((asset) => {
                  const isPositive = asset.change24hPct >= 0;
                  const formattedPrice =
                    asset.currency === 'IDR'
                      ? formatIdr(asset.price)
                      : formatUsd(asset.price);
                  const tvUrl = `https://id.tradingview.com/symbols/${asset.tvSymbol.replace(
                    ':',
                    '-'
                  )}/`;

                  return (
                    <tr
                      key={asset.id}
                      onClick={() => setSelectedChartSymbol(asset.tvSymbol)}
                      className={`hover:bg-slate-800/40 transition-colors cursor-pointer ${
                        selectedChartSymbol === asset.tvSymbol ? 'bg-slate-800/25' : ''
                      }`}
                    >
                      <td className="py-3.5 px-4">
                        <div className="flex items-baseline gap-2 flex-wrap">
                          <span className="font-mono font-semibold text-slate-100">
                            {asset.tvSymbol}
                          </span>
                          <span className="text-xs text-slate-300">{asset.name}</span>
                          <a
                            href={tvUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            aria-label={`Open ${asset.tvSymbol} on id.tradingview.com`}
                            className="text-xs text-sky-400 hover:underline inline-flex items-center gap-0.5"
                          >
                            <span>TV</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5">
                          <span>{asset.sectorOrNarrative}</span>
                          <span aria-hidden="true"> · </span>
                          <span>Vol {asset.volumeLabel}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="text-slate-300">
                            Rating: {asset.tvRatingLabel}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-100 whitespace-nowrap">
                        {formattedPrice}
                      </td>

                      <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        <span
                          className={`inline-flex items-center justify-end gap-1 font-medium ${
                            isPositive ? 'text-emerald-400' : 'text-red-400'
                          }`}
                        >
                          {isPositive ? (
                            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>
                            {isPositive ? '+' : ''}
                            {asset.change24hPct.toFixed(2)}%
                          </span>
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs text-slate-300 whitespace-nowrap">
                        {asset.low24h.toLocaleString('en-US')} /{' '}
                        {asset.high24h.toLocaleString('en-US')}
                      </td>

                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs text-slate-300 whitespace-nowrap">
                        <div>RSI {asset.rsi14 !== null ? asset.rsi14 : '—'}</div>
                        <div className="text-slate-400">
                          SMA20{' '}
                          {asset.sma20 !== null
                            ? asset.sma20.toLocaleString('en-US')
                            : '—'}
                        </div>
                      </td>

                      <td
                        className="py-3.5 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => handleScanCatalyst(asset)}
                            aria-label={`Scan live catalyst for ${asset.tvSymbol}`}
                            className="px-2.5 py-1.5 text-xs font-medium text-sky-300 bg-slate-950 border border-slate-800 hover:border-sky-500 rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1"
                          >
                            <Sparkles className="w-3 h-3" />
                            <span>Scan Catalyst</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => onAskJarvisAboutAsset(asset)}
                            aria-label={`Analyze ${asset.tvSymbol} with J.A.R.V.I.S.`}
                            className="px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-slate-950 border border-slate-800 hover:border-slate-600 rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1"
                          >
                            <MessageSquare className="w-3 h-3" />
                            <span>Ask J.A.R.V.I.S.</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
