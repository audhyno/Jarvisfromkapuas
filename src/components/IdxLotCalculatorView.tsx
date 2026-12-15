import React, { useEffect, useState } from 'react';
import { Calculator, Send } from 'lucide-react';
import {
  MarketAsset,
  calculateIdxPosition,
  formatIdr,
  snapToIdxTick,
} from '../utils/marketAndAssistantLogic';

interface IdxLotCalculatorViewProps {
  assets: MarketAsset[];
  onSendSetupToJarvis: (summaryPrompt: string) => void;
}

export const IdxLotCalculatorView: React.FC<IdxLotCalculatorViewProps> = ({
  assets,
  onSendSetupToJarvis,
}) => {
  const idxAssets = assets.filter((a) => a.category === 'idx');
  const defaultBca = idxAssets.find((a) => a.tvSymbol === 'IDX:BBCA') || idxAssets[0];

  const [selectedTicker, setSelectedTicker] = useState(
    defaultBca?.tvSymbol || 'IDX:BBCA'
  );
  const [capitalIdr, setCapitalIdr] = useState(100_000_000);
  const [riskPct, setRiskPct] = useState(1.5);
  const [entryPrice, setEntryPrice] = useState(defaultBca?.price || 5175);
  const [stopLossPrice, setStopLossPrice] = useState(
    snapToIdxTick((defaultBca?.low24h || 5100) * 0.98)
  );
  const [targetPrice, setTargetPrice] = useState(
    snapToIdxTick(
      Math.max((defaultBca?.high24h || 5275) * 1.08, defaultBca?.sma20 || 5850)
    )
  );

  // Sync initial BBCA price if live TradingView updates before user edits
  useEffect(() => {
    const match = idxAssets.find((a) => a.tvSymbol === selectedTicker);
    if (match && entryPrice === 5175 && match.price !== 5175) {
      setEntryPrice(match.price);
      setStopLossPrice(snapToIdxTick(match.low24h * 0.98));
      setTargetPrice(
        snapToIdxTick(Math.max(match.high24h * 1.08, match.sma20 || match.price * 1.08))
      );
    }
  }, [assets]);

  const applyLiveAssetPreset = (asset: MarketAsset) => {
    setSelectedTicker(asset.tvSymbol);
    const liveEntry = snapToIdxTick(asset.price);
    const liveStop = snapToIdxTick(Math.min(asset.low24h * 0.98, liveEntry * 0.96));
    const liveTarget = snapToIdxTick(
      Math.max(asset.high24h * 1.08, asset.sma20 && asset.sma20 > liveEntry ? asset.sma20 : liveEntry * 1.08)
    );
    setEntryPrice(liveEntry);
    setStopLossPrice(liveStop);
    setTargetPrice(liveTarget);
  };

  const result = calculateIdxPosition({
    accountCapitalIdr: capitalIdr,
    riskPercent: riskPct,
    entryPriceIdr: entryPrice,
    stopLossPriceIdr: stopLossPrice,
    targetPriceIdr: targetPrice,
  });

  const handleDispatchCritique = () => {
    if (!result.valid) return;
    const prompt = `J.A.R.V.I.S., run a Deep Strategy critique on my live TradingView IDX trade setup for ${selectedTicker}:
- Account Capital: ${formatIdr(capitalIdr)} (Max Risk: ${riskPct}% = ${formatIdr(result.maxRiskIdr)})
- Live TradingView Entry Price: ${formatIdr(result.snappedEntryIdr)} | Stop-Loss: ${formatIdr(result.snappedStopIdr)} | Target: ${formatIdr(result.snappedTargetIdr)}
- Recommended Size: ${result.recommendedLots} Lots (${result.totalShares.toLocaleString('en-US')} lembar saham)
- Net Cost (incl. 0.15% fee): ${formatIdr(result.netCostIdr)} (${result.capitalAllocationPct}% of capital)
- Projected Net Profit at Target (after 0.25% sell fee): ${formatIdr(result.netProfitAtTargetIdr)} (${result.rewardToRiskRatio}R).
Is this position sizing prudent given current TradingView IHSG technicals and tick-size mechanics, Sir?`;
    onSendSetupToJarvis(prompt);
  };

  return (
    <div className="space-y-8">
      <div className="border-b border-slate-800 pb-6 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-400">
            Live TradingView IDX Prices · BEI 1 Lot = 100 Lembar · Fraksi Harga Auto-Snap · 0.15% Buy / 0.25% Sell Fee
          </p>
          <h1 className="text-2xl font-bold text-slate-100 mt-1 tracking-tight">
            IDX Position Risk &amp; Lot Calculator
          </h1>
        </div>

        {/* Live TradingView Preset Selector Buttons */}
        <div className="flex items-center gap-2 flex-wrap">
          {idxAssets.slice(0, 5).map((asset) => (
            <button
              key={asset.tvSymbol}
              type="button"
              onClick={() => applyLiveAssetPreset(asset)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 font-mono ${
                selectedTicker === asset.tvSymbol
                  ? 'bg-sky-500/15 border-sky-500 text-sky-300'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              {asset.tvSymbol} ({formatIdr(asset.price)})
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left 5 Cols: Trade Parameter Inputs */}
        <div className="lg:col-span-5 p-6 bg-slate-900/80 border border-slate-800 rounded-xl space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <Calculator className="w-4 h-4 text-sky-400" />
              <span>Trade Parameters</span>
            </h2>
            <span className="text-xs font-mono text-slate-400">
              Tick Size: Rp {result.tickSize}
            </span>
          </div>

          <div className="space-y-4">
            <div>
              <label htmlFor="calc-ticker-input" className="block text-xs text-slate-400 mb-1">
                TradingView IDX Ticker
              </label>
              <input
                id="calc-ticker-input"
                type="text"
                value={selectedTicker}
                onChange={(e) => setSelectedTicker(e.target.value.toUpperCase())}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3.5 py-2 text-sm font-mono text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="calc-capital-input" className="block text-xs text-slate-400 mb-1">
                  Portfolio Capital (IDR)
                </label>
                <input
                  id="calc-capital-input"
                  type="number"
                  step={5000000}
                  value={capitalIdr}
                  onChange={(e) => setCapitalIdr(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3.5 py-2 text-sm font-mono tabular-nums text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </div>

              <div>
                <label htmlFor="calc-risk-input" className="block text-xs text-slate-400 mb-1">
                  Max Risk per Trade (%)
                </label>
                <input
                  id="calc-risk-input"
                  type="number"
                  step={0.25}
                  min={0.1}
                  max={25}
                  value={riskPct}
                  onChange={(e) => setRiskPct(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3.5 py-2 text-sm font-mono tabular-nums text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="calc-entry-input" className="block text-xs text-slate-400 mb-1">
                  Entry Price (IDR)
                </label>
                <input
                  id="calc-entry-input"
                  type="number"
                  step={result.tickSize}
                  value={entryPrice}
                  onChange={(e) => setEntryPrice(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </div>

              <div>
                <label htmlFor="calc-stop-input" className="block text-xs text-slate-400 mb-1">
                  Stop-Loss (IDR)
                </label>
                <input
                  id="calc-stop-input"
                  type="number"
                  step={result.tickSize}
                  value={stopLossPrice}
                  onChange={(e) => setStopLossPrice(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </div>

              <div>
                <label htmlFor="calc-target-input" className="block text-xs text-slate-400 mb-1">
                  Target Price (IDR)
                </label>
                <input
                  id="calc-target-input"
                  type="number"
                  step={result.tickSize}
                  value={targetPrice}
                  onChange={(e) => setTargetPrice(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Right 7 Cols: Calculated Output Table & JARVIS Dispatch */}
        <div className="lg:col-span-7 p-6 bg-slate-900/80 border border-slate-800 rounded-xl space-y-6">
          {!result.valid ? (
            <div role="alert" className="p-4 rounded-lg bg-red-950/40 border border-red-800/60 text-sm text-red-300">
              {result.error}
            </div>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-800">
                <div>
                  <span className="text-xs text-slate-400">
                    Optimal Position Size ({selectedTicker})
                  </span>
                  <div
                    data-testid="recommended-lots-output"
                    className="text-3xl font-bold font-mono tabular-nums text-sky-400 mt-1"
                  >
                    {result.recommendedLots.toLocaleString('en-US')} Lots{' '}
                    <span className="text-base font-normal text-slate-400">
                      ({result.totalShares.toLocaleString('en-US')} lembar)
                    </span>
                  </div>
                </div>

                <div className="text-left sm:text-right">
                  <span className="text-xs text-slate-400">Reward-to-Risk Ratio</span>
                  <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400 mt-1">
                    {result.rewardToRiskRatio} : 1
                  </div>
                </div>
              </div>

              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div className="p-3.5 rounded-lg bg-slate-950/60 border border-slate-800/80">
                  <dt className="text-xs text-slate-400">Snapped IDX Entry / Stop</dt>
                  <dd className="font-mono tabular-nums font-medium text-slate-100 mt-1 whitespace-nowrap">
                    {formatIdr(result.snappedEntryIdr)} / {formatIdr(result.snappedStopIdr)}
                  </dd>
                </div>

                <div className="p-3.5 rounded-lg bg-slate-950/60 border border-slate-800/80">
                  <dt className="text-xs text-slate-400">Max Allowed Risk ({riskPct}%)</dt>
                  <dd className="font-mono tabular-nums font-medium text-slate-100 mt-1 whitespace-nowrap">
                    {formatIdr(result.maxRiskIdr)}
                  </dd>
                </div>

                <div className="p-3.5 rounded-lg bg-slate-950/60 border border-slate-800/80">
                  <dt className="text-xs text-slate-400">Net Capital Outlay (incl. 0.15% Buy Fee)</dt>
                  <dd className="font-mono tabular-nums font-medium text-slate-100 mt-1 whitespace-nowrap">
                    {formatIdr(result.netCostIdr)} ({result.capitalAllocationPct}%)
                  </dd>
                </div>

                <div className="p-3.5 rounded-lg bg-slate-950/60 border border-slate-800/80">
                  <dt className="text-xs text-slate-400">Actual Stop-Loss Risk (incl. Fees)</dt>
                  <dd className="font-mono tabular-nums font-medium text-red-400 mt-1 whitespace-nowrap">
                    -{formatIdr(result.actualRiskWithFeesIdr)}
                  </dd>
                </div>

                <div className="p-3.5 rounded-lg bg-slate-950/60 border border-slate-800/80">
                  <dt className="text-xs text-slate-400">Brokerage Buy Fee (0.15%)</dt>
                  <dd className="font-mono tabular-nums font-medium text-slate-300 mt-1 whitespace-nowrap">
                    {formatIdr(result.buyFeeIdr)}
                  </dd>
                </div>

                <div className="p-3.5 rounded-lg bg-slate-950/60 border border-slate-800/80">
                  <dt className="text-xs text-slate-400">Net Profit at Target (after 0.25% Sell Fee)</dt>
                  <dd className="font-mono tabular-nums font-semibold text-emerald-400 mt-1 whitespace-nowrap">
                    +{formatIdr(result.netProfitAtTargetIdr)}
                  </dd>
                </div>
              </dl>

              <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <p className="text-xs text-slate-400">
                  J.A.R.V.I.S. Note: Preset buttons above pull live prices directly from TradingView Indonesia.
                </p>

                <button
                  type="button"
                  onClick={handleDispatchCritique}
                  className="px-4 py-2.5 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-2"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Audit Setup with J.A.R.V.I.S.</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
