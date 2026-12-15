import React, { useMemo, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowDownRight, ArrowUpRight, MessageSquare, TrendingUp } from 'lucide-react';
import {
  IhsgSentimentPoint,
  MarketAsset,
  TradingViewMacroSnapshot,
  buildIhsg7DaySentimentSeries,
} from '../utils/marketAndAssistantLogic';

interface IhsgSentimentTrendChartProps {
  macro: TradingViewMacroSnapshot;
  assets: MarketAsset[];
  onAskJarvisOutlook?: (summaryPrompt: string) => void;
}

type ChartDisplayMode = 'composite' | 'index_only';

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload: IhsgSentimentPoint;
  }>;
}

const CustomIhsgSentimentTooltip: React.FC<CustomTooltipProps> = ({
  active,
  payload,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0].payload;
  const isPositiveChange = pt.dailyChangePct >= 0;
  const isPositiveFlow = pt.foreignFlowIdrB >= 0;

  return (
    <div className="rounded-xl bg-[#0a0e17]/95 border border-white/[0.12] p-3.5 shadow-[0_8px_28px_-4px_rgba(0,0,0,0.65)] text-xs space-y-2 max-w-xs">
      <div className="flex items-center justify-between gap-4 border-b border-white/[0.08] pb-1.5">
        <span className="font-semibold text-[#f8fafc]">{pt.fullDateLabel}</span>
        <span className="font-mono text-[11px] text-[#94a3b8]">
          {pt.regimeLabel}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 font-mono tabular-nums">
        <div>
          <div className="text-[11px] text-[#94a3b8] font-sans">
            Sentiment Index
          </div>
          <div className="text-sm font-semibold text-emerald-400">
            {pt.sentimentScore} / 100
          </div>
        </div>

        <div>
          <div className="text-[11px] text-[#94a3b8] font-sans">
            IHSG Level
          </div>
          <div className="text-sm font-semibold text-[#f8fafc]">
            {pt.ihsgClose.toLocaleString('en-US')}{' '}
            <span
              className={
                isPositiveChange ? 'text-emerald-400' : 'text-rose-400'
              }
            >
              ({isPositiveChange ? '+' : ''}
              {pt.dailyChangePct}%)
            </span>
          </div>
        </div>

        <div>
          <div className="text-[11px] text-[#94a3b8] font-sans">
            IDX Breadth
          </div>
          <div className="text-xs text-[#f8fafc]">
            {pt.breadthRatioPct}% Advancing
          </div>
        </div>

        <div>
          <div className="text-[11px] text-[#94a3b8] font-sans">
            Net Foreign Flow
          </div>
          <div
            className={`text-xs ${
              isPositiveFlow ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {isPositiveFlow ? '+' : ''}
            Rp {pt.foreignFlowIdrB}B
          </div>
        </div>
      </div>

      <p className="text-[11px] text-[#94a3b8] leading-snug pt-1 border-t border-white/[0.06]">
        {pt.catalystNote}
      </p>
    </div>
  );
};

export const IhsgSentimentTrendChart: React.FC<IhsgSentimentTrendChartProps> = ({
  macro,
  assets,
  onAskJarvisOutlook,
}) => {
  const [displayMode, setDisplayMode] = useState<ChartDisplayMode>('composite');

  const sentimentData = useMemo(
    () => buildIhsg7DaySentimentSeries(macro, assets),
    [macro, assets]
  );

  const minIhsg = useMemo(() => {
    const closes = sentimentData.points.map((p) => p.ihsgClose);
    return Math.floor(Math.min(...closes) - 25);
  }, [sentimentData.points]);

  const maxIhsg = useMemo(() => {
    const closes = sentimentData.points.map((p) => p.ihsgClose);
    return Math.ceil(Math.max(...closes) + 25);
  }, [sentimentData.points]);

  const handleRequestJarvisAnalysis = () => {
    if (!onAskJarvisOutlook) return;
    const trajectoryStr = sentimentData.points
      .map(
        (p) =>
          `${p.dayLabel}: IHSG ${p.ihsgClose} (${
            p.dailyChangePct >= 0 ? '+' : ''
          }${p.dailyChangePct}%), Sentiment ${p.sentimentScore}/100 (${
            p.regimeLabel
          }), Foreign Flow ${p.foreignFlowIdrB >= 0 ? '+' : ''}Rp ${
            p.foreignFlowIdrB
          }B`
      )
      .join(' | ');

    const prompt = `J.A.R.V.I.S., analisis tren historis 7 hari terakhir untuk sentimen IHSG (IDX:COMPOSITE) berikut: [${trajectoryStr}]. Saat ini IHSG berada di ${macro.ihsgPrice.toLocaleString(
      'en-US'
    )} dengan skor sentimen ${sentimentData.currentSentiment}/100 (${
      sentimentData.currentRegime
    }) dan akumulasi arus dana asing 7 hari ${
      sentimentData.cumulativeForeignFlowIdrB >= 0 ? '+' : ''
    }Rp ${
      sentimentData.cumulativeForeignFlowIdrB
    } Miliar. Berikan evaluasi trajektori pasar serta strategi alokasi pada saham blue-chip IDX kami.`;
    onAskJarvisOutlook(prompt);
  };

  return (
    <section
      aria-label="IHSG 7-Day Historical Sentiment and Trajectory Trend"
      data-testid="ihsg-sentiment-trend-card"
      className="rounded-xl bg-[#111827] border border-white/[0.08] shadow-[0_4px_20px_-2px_rgba(0,0,0,0.4)] p-6 space-y-5"
    >
      {/* Top Header & Interactive Mode Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/[0.08] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-[#94a3b8] flex-wrap">
            <TrendingUp className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>IDX:COMPOSITE 7-Day Trajectory</span>
            <span aria-hidden="true">·</span>
            <span>Regime: {sentimentData.currentRegime}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              7D Avg Sentiment {sentimentData.averageSentiment7d}/100
            </span>
          </div>
          <h2 className="text-lg font-semibold text-[#f8fafc] tracking-tight">
            IHSG 7-Day Historical Sentiment &amp; Market Trajectory
          </h2>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {/* Segmented Control for Chart View */}
          <div
            role="group"
            aria-label="Select IHSG 7-day chart mode"
            className="flex items-center gap-1 p-1 rounded-lg bg-[#0a0e17] border border-white/[0.08]"
          >
            <button
              type="button"
              onClick={() => setDisplayMode('composite')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                displayMode === 'composite'
                  ? 'bg-blue-600 text-white font-semibold'
                  : 'text-[#94a3b8] hover:text-[#f8fafc]'
              }`}
            >
              Sentiment + IHSG
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode('index_only')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                displayMode === 'index_only'
                  ? 'bg-blue-600 text-white font-semibold'
                  : 'text-[#94a3b8] hover:text-[#f8fafc]'
              }`}
            >
              IHSG Price Trajectory
            </button>
          </div>

          {onAskJarvisOutlook && (
            <button
              type="button"
              onClick={handleRequestJarvisAnalysis}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 shadow-sm"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Ask J.A.R.V.I.S. 7D Outlook</span>
            </button>
          )}
        </div>
      </div>

      {/* 4-Column Trajectory Telemetry Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="p-3.5 rounded-lg bg-[#1a2234]/70 border border-white/[0.06]">
          <div className="text-xs text-[#94a3b8]">Current IHSG Sentiment</div>
          <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-xl font-bold text-[#f8fafc]">
              {sentimentData.currentSentiment}
              <span className="text-xs font-normal text-[#94a3b8]">/100</span>
            </span>
            <span
              className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                sentimentData.sentimentDelta7d >= 0
                  ? 'bg-emerald-500/[0.12] text-emerald-400'
                  : 'bg-rose-500/[0.12] text-rose-400'
              }`}
            >
              {sentimentData.sentimentDelta7d >= 0 ? (
                <ArrowUpRight className="w-3 h-3" />
              ) : (
                <ArrowDownRight className="w-3 h-3" />
              )}
              {sentimentData.sentimentDelta7d >= 0 ? '+' : ''}
              {sentimentData.sentimentDelta7d} pts (7D)
            </span>
          </div>
        </div>

        <div className="p-3.5 rounded-lg bg-[#1a2234]/70 border border-white/[0.06]">
          <div className="text-xs text-[#94a3b8]">7-Day IHSG Trajectory</div>
          <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-xl font-bold text-[#f8fafc]">
              {macro.ihsgPrice.toLocaleString('en-US')}
            </span>
            <span
              className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                sentimentData.ihsgDelta7dPct >= 0
                  ? 'bg-emerald-500/[0.12] text-emerald-400'
                  : 'bg-rose-500/[0.12] text-rose-400'
              }`}
            >
              {sentimentData.ihsgDelta7dPct >= 0 ? '+' : ''}
              {sentimentData.ihsgDelta7dPct}%
            </span>
          </div>
        </div>

        <div className="p-3.5 rounded-lg bg-[#1a2234]/70 border border-white/[0.06]">
          <div className="text-xs text-[#94a3b8]">7-Day Net Institutional Flow</div>
          <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
            <span
              className={`text-xl font-bold ${
                sentimentData.cumulativeForeignFlowIdrB >= 0
                  ? 'text-emerald-400'
                  : 'text-rose-400'
              }`}
            >
              {sentimentData.cumulativeForeignFlowIdrB >= 0 ? '+' : ''}
              Rp {sentimentData.cumulativeForeignFlowIdrB.toLocaleString('en-US')}B
            </span>
          </div>
        </div>

        <div className="p-3.5 rounded-lg bg-[#1a2234]/70 border border-white/[0.06]">
          <div className="text-xs text-[#94a3b8]">Market Sentiment Regime</div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="text-base font-semibold text-[#f8fafc] truncate">
              {sentimentData.currentRegime}
            </span>
            <span className="text-xs font-mono tabular-nums text-[#94a3b8]">
              Avg {sentimentData.averageSentiment7d}
            </span>
          </div>
        </div>
      </div>

      {/* Recharts 7-Day Historical Trend Line Canvas */}
      <div className="h-72 w-full rounded-xl bg-[#0a0e17]/80 border border-white/[0.06] p-4">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={sentimentData.points}
            margin={{ top: 10, right: 16, left: 4, bottom: 4 }}
          >
            <defs>
              <linearGradient
                id="ihsgSentimentFill"
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="5%" stopColor="#10b981" stopOpacity={0.32} />
                <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
              </linearGradient>
              <linearGradient id="ihsgPriceFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.28} />
                <stop offset="95%" stopColor="#3b82f6" stopOpacity={0.02} />
              </linearGradient>
            </defs>

            <CartesianGrid
              stroke="rgba(255,255,255,0.06)"
              strokeDasharray="3 3"
              vertical={false}
            />

            <XAxis
              dataKey="dayLabel"
              stroke="#64748b"
              tick={{ fill: '#94a3b8', fontSize: 11 }}
              axisLine={{ stroke: 'rgba(255,255,255,0.08)' }}
              tickLine={false}
            />

            {displayMode === 'composite' && (
              <YAxis
                yAxisId="sentiment"
                domain={[0, 100]}
                stroke="#64748b"
                tick={{ fill: '#10b981', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                width={38}
                tickFormatter={(v) => `${v}`}
              />
            )}

            <YAxis
              yAxisId="ihsg"
              orientation={displayMode === 'composite' ? 'right' : 'left'}
              domain={[minIhsg, maxIhsg]}
              stroke="#64748b"
              tick={{ fill: '#60a5fa', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              width={56}
              tickFormatter={(v) => Number(v).toLocaleString('en-US')}
            />

            <Tooltip content={<CustomIhsgSentimentTooltip />} />

            {displayMode === 'composite' && (
              <ReferenceLine
                yAxisId="sentiment"
                y={50}
                stroke="rgba(148, 163, 184, 0.35)"
                strokeDasharray="4 4"
                label={{
                  value: 'Neutral (50)',
                  position: 'insideTopLeft',
                  fill: '#94a3b8',
                  fontSize: 10,
                }}
              />
            )}

            {displayMode === 'composite' ? (
              <>
                <Area
                  yAxisId="sentiment"
                  type="monotone"
                  dataKey="sentimentScore"
                  name="Sentiment Score"
                  stroke="#10b981"
                  strokeWidth={2.5}
                  fillOpacity={1}
                  fill="url(#ihsgSentimentFill)"
                  activeDot={{
                    r: 5,
                    fill: '#10b981',
                    stroke: '#0a0e17',
                    strokeWidth: 2,
                  }}
                />
                <Line
                  yAxisId="ihsg"
                  type="monotone"
                  dataKey="ihsgClose"
                  name="IHSG Close"
                  stroke="#3b82f6"
                  strokeWidth={2.25}
                  dot={{ r: 3.5, fill: '#3b82f6', strokeWidth: 0 }}
                  activeDot={{
                    r: 5.5,
                    fill: '#60a5fa',
                    stroke: '#0a0e17',
                    strokeWidth: 2,
                  }}
                />
              </>
            ) : (
              <Area
                yAxisId="ihsg"
                type="monotone"
                dataKey="ihsgClose"
                name="IHSG Close"
                stroke="#3b82f6"
                strokeWidth={2.5}
                fillOpacity={1}
                fill="url(#ihsgPriceFill)"
                dot={{ r: 4, fill: '#3b82f6', strokeWidth: 0 }}
                activeDot={{
                  r: 6,
                  fill: '#60a5fa',
                  stroke: '#0a0e17',
                  strokeWidth: 2,
                }}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Bottom Legend & Daily Session Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#94a3b8]">
        <div className="flex items-center gap-4 flex-wrap">
          {displayMode === 'composite' && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
              <span>Composite Sentiment Index (0–100, Left Axis)</span>
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-400" />
            <span>
              IHSG (IDX:COMPOSITE) Close Level (
              {displayMode === 'composite' ? 'Right Axis' : 'Left Axis'})
            </span>
          </span>
        </div>

        <div className="font-mono text-[11px] text-[#64748b]">
          Hover any session node for IDX breadth, foreign flow &amp; catalyst notes
        </div>
      </div>
    </section>
  );
};
