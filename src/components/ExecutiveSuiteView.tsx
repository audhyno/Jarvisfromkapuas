import React, { useState } from 'react';
import { Bolt, CheckCircle2, Circle, Plus, RefreshCw, Trash2 } from 'lucide-react';
import {
  DirectiveCategory,
  DirectivePriority,
  ExecutiveDirective,
  MarketAsset,
  TradingViewMacroSnapshot,
  calculateWatchlistSummary,
  filterAndSortDirectives,
  formatIdr,
} from '../utils/marketAndAssistantLogic';

interface ExecutiveSuiteViewProps {
  directives: ExecutiveDirective[];
  assets: MarketAsset[];
  macro: TradingViewMacroSnapshot;
  onToggleDirective: (id: string) => void;
  onAddDirective: (directive: ExecutiveDirective) => void;
  onDeleteDirective: (id: string) => void;
}

export const ExecutiveSuiteView: React.FC<ExecutiveSuiteViewProps> = ({
  directives,
  assets,
  macro,
  onToggleDirective,
  onAddDirective,
  onDeleteDirective,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<'all' | DirectiveCategory>('all');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<DirectiveCategory>('market');
  const [priority, setPriority] = useState<DirectivePriority>('high');
  const [dueTime, setDueTime] = useState('14:00 WIB');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const bca = assets.find((a) => a.tvSymbol === 'IDX:BBCA');
  const bbri = assets.find((a) => a.tvSymbol === 'IDX:BBRI');
  const bmri = assets.find((a) => a.tvSymbol === 'IDX:BMRI');
  const bren = assets.find((a) => a.tvSymbol === 'IDX:BREN');
  const btc = assets.find((a) => a.tvSymbol === 'BINANCE:BTCUSDT');

  // Low-Latency Briefing State (gemini-3.1-flash-lite + Live TradingView)
  const [briefingText, setBriefingText] = useState<string>(
    `Good day, Sir. Live TradingView Indonesia telemetry indicates IHSG (IDX:COMPOSITE) is at ${macro.ihsgPrice.toLocaleString('en-US')} (${macro.ihsgChangePct >= 0 ? '+' : ''}${macro.ihsgChangePct}%) with USD/IDR at Rp ${macro.usdIdrRate.toLocaleString('en-US')}. IDX:BBCA is trading at Rp ${(bca?.price ?? 5175).toLocaleString('en-US')} (${bca?.change24hPct ?? -1.9}%), while IDX:BBRI (Rp ${(bbri?.price ?? 2900).toLocaleString('en-US')}, +${bbri?.change24hPct ?? 3.2}%), IDX:BMRI (Rp ${(bmri?.price ?? 3850).toLocaleString('en-US')}, +${bmri?.change24hPct ?? 4.05}%), and IDX:BREN (Rp ${(bren?.price ?? 2320).toLocaleString('en-US')}, +${bren?.change24hPct ?? 7.41}%) lead domestic momentum. In digital assets, BINANCE:BTCUSDT is holding near $${(btc?.price ?? 81503.57).toLocaleString('en-US')}.`
  );
  const [briefingLoading, setBriefingLoading] = useState(false);
  const [briefingModel, setBriefingModel] = useState('gemini-3.1-flash-lite + TradingView Live');

  const sortedDirectives = filterAndSortDirectives(directives, categoryFilter);
  const pendingCount = directives.filter((d) => !d.completed).length;

  const handleGenerateFastBriefing = async () => {
    setBriefingLoading(true);
    try {
      const summary = calculateWatchlistSummary(assets, macro.usdIdrRate);
      const watchlistStr = `Total Value: ${formatIdr(summary.totalPortfolioIdr)}, P&L: ${summary.unrealizedPnlPct}%, Top Mover: ${summary.topMoverSymbol} (${summary.topMoverChangePct}%)`;
      const pendingStr = directives
        .filter((d) => !d.completed)
        .map((d) => `${d.title} (${d.dueTime})`)
        .join('; ');

      const response = await fetch('/api/gemini/briefing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          watchlistSummary: watchlistStr,
          pendingDirectives: pendingStr,
        }),
      });
      const data = await response.json();
      if (response.ok && data.briefing) {
        setBriefingText(data.briefing);
        setBriefingModel(data.modelUsed || 'gemini-3.1-flash-lite + TradingView Live');
      }
    } catch {
      // Keep current briefing on transient failure
    } finally {
      setBriefingLoading(false);
    }
  };

  const handleAddDirectiveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setFormError('Directive title is required.');
      return;
    }

    const newDir: ExecutiveDirective = {
      id: `dir-${Date.now()}`,
      title: cleanTitle,
      category,
      priority,
      dueTime: dueTime.trim() || '16:00 WIB',
      completed: false,
      notes: notes.trim() || 'Logged in J.A.R.V.I.S. executive queue.',
    };

    onAddDirective(newDir);
    setTitle('');
    setNotes('');
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="border-b border-slate-800 pb-6 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-400">
            Executive Protocol · Low-Latency Synthesis ({briefingModel}) · Active Queue ({pendingCount} Pending)
          </p>
          <h1 className="text-2xl font-bold text-slate-100 mt-1 tracking-tight">
            Executive Suite &amp; Tactical Directives
          </h1>
        </div>

        <button
          type="button"
          onClick={handleGenerateFastBriefing}
          disabled={briefingLoading}
          className="px-4 py-2 text-xs font-medium text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-2 self-start lg:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${briefingLoading ? 'animate-spin' : ''}`} />
          <span>{briefingLoading ? 'Synthesizing Brief...' : 'Synthesize Instant Brief'}</span>
        </button>
      </div>

      {/* Low-Latency Executive Briefing Banner (gemini-3.1-flash-lite) */}
      <section
        aria-label="J.A.R.V.I.S. Low-Latency Executive Briefing"
        className="p-6 bg-slate-900/80 border border-slate-800 rounded-xl space-y-3"
      >
        <div className="flex items-center justify-between gap-4 text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <Bolt className="w-4 h-4 text-sky-400" />
            <span className="font-semibold text-slate-200">
              Instant Executive &amp; TradingView Dispatch
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{briefingModel}</span>
          </div>
          <span className="font-mono">Jakarta WIB (UTC+7)</span>
        </div>

        <div className="text-sm text-slate-200 leading-relaxed whitespace-pre-line">
          {briefingText}
        </div>
      </section>

      {/* Main Split: Left Add Directive Form (4 cols) + Right Directive Queue (8 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <form
          onSubmit={handleAddDirectiveSubmit}
          aria-label="Log new executive directive"
          className="lg:col-span-4 p-6 bg-slate-900/80 border border-slate-800 rounded-xl space-y-4"
        >
          <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <Plus className="w-4 h-4 text-sky-400" />
            <span>Add Executive Directive</span>
          </h2>

          {formError && (
            <p role="alert" className="text-xs text-red-400">
              {formError}
            </p>
          )}

          <div>
            <label htmlFor="directive-title-input" className="block text-xs text-slate-400 mb-1">
              Directive / Action Item
            </label>
            <input
              id="directive-title-input"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Set limit buy order for IDX:BBCA at Rp 5,100"
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="directive-category-select" className="block text-xs text-slate-400 mb-1">
                Domain
              </label>
              <select
                id="directive-category-select"
                value={category}
                onChange={(e) => setCategory(e.target.value as DirectiveCategory)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100"
              >
                <option value="market">IDX Market</option>
                <option value="crypto">Crypto</option>
                <option value="personal">Executive / Personal</option>
              </select>
            </div>

            <div>
              <label htmlFor="directive-priority-select" className="block text-xs text-slate-400 mb-1">
                Priority
              </label>
              <select
                id="directive-priority-select"
                value={priority}
                onChange={(e) => setPriority(e.target.value as DirectivePriority)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100"
              >
                <option value="high">High Priority</option>
                <option value="medium">Medium Priority</option>
                <option value="normal">Standard</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="directive-time-input" className="block text-xs text-slate-400 mb-1">
              Target Time (WIB)
            </label>
            <input
              id="directive-time-input"
              type="text"
              value={dueTime}
              onChange={(e) => setDueTime(e.target.value)}
              placeholder="15:45 WIB"
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="directive-notes-input" className="block text-xs text-slate-400 mb-1">
              Execution Notes
            </label>
            <textarea
              id="directive-notes-input"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional parameters or context..."
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
            />
          </div>

          <button
            type="submit"
            className="w-full px-4 py-2.5 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors"
          >
            Add Directive to Queue
          </button>
        </form>

        {/* Right 8 Cols: Directive List */}
        <div className="lg:col-span-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div
              role="group"
              aria-label="Filter directives by domain"
              className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg overflow-x-auto max-w-full"
            >
              {(['all', 'market', 'crypto', 'personal'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    categoryFilter === cat
                      ? 'bg-sky-500 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {cat === 'all'
                    ? 'All Directives'
                    : cat === 'market'
                    ? 'IDX Market'
                    : cat === 'crypto'
                    ? 'Crypto'
                    : 'Personal'}
                </button>
              ))}
            </div>

            <span className="text-xs font-mono text-slate-400 whitespace-nowrap">
              {sortedDirectives.length} items shown
            </span>
          </div>

          <div className="border border-slate-800 rounded-xl bg-slate-900/60 divide-y divide-slate-800/80">
            {sortedDirectives.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                No directives in this category, Sir. Your schedule is admirably clear.
              </div>
            ) : (
              sortedDirectives.map((dir) => (
                <div
                  key={dir.id}
                  className="p-4 flex items-start justify-between gap-4 hover:bg-slate-800/30 transition-colors"
                >
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => onToggleDirective(dir.id)}
                      aria-label={`Mark "${dir.title}" as ${
                        dir.completed ? 'incomplete' : 'completed'
                      }`}
                      className="mt-0.5 text-slate-400 hover:text-sky-400 transition-colors shrink-0"
                    >
                      {dir.completed ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                      ) : (
                        <Circle className="w-5 h-5" />
                      )}
                    </button>

                    <div>
                      <div
                        className={`text-sm font-medium ${
                          dir.completed ? 'line-through text-slate-500' : 'text-slate-100'
                        }`}
                      >
                        {dir.title}
                      </div>
                      <p className="text-xs text-slate-400 mt-1">{dir.notes}</p>
                      <div className="flex items-center gap-2 text-xs text-slate-400 mt-1.5 font-mono">
                        <span>{dir.dueTime}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            dir.priority === 'high'
                              ? 'text-amber-400'
                              : dir.priority === 'medium'
                              ? 'text-sky-400'
                              : 'text-slate-400'
                          }
                        >
                          {dir.priority === 'high'
                            ? 'High Priority'
                            : dir.priority === 'medium'
                            ? 'Medium Priority'
                            : 'Standard'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">{dir.category}</span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onDeleteDirective(dir.id)}
                    aria-label={`Delete directive "${dir.title}"`}
                    className="p-1.5 text-slate-500 hover:text-red-400 transition-colors shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
