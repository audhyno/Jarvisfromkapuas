import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer, WebSocket } from 'ws';
import {
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  ThinkingLevel,
} from '@google/genai';
import {
  AssetCategory,
  MarketAsset,
  TradingViewMacroSnapshot,
  formatTvRecommendation,
  formatVolumeCompact,
  INITIAL_MARKET_ASSETS,
  INITIAL_MACRO_SNAPSHOT,
} from './src/utils/marketAndAssistantLogic.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getGenAIClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const TV_SCANNER_COLUMNS = [
  'name',
  'description',
  'close',
  'change',
  'change_abs',
  'high',
  'low',
  'open',
  'volume',
  'Recommend.All',
  'RSI',
  'SMA20',
  'EMA50',
  'market_cap_basic',
  'price_earnings_ttm',
  'sector',
  'exchange',
];

function parseTvRowToAsset(
  tvSymbol: string,
  d: any[],
  existing?: Partial<MarketAsset>
): MarketAsset {
  const rawName = String(d[0] || tvSymbol.split(':')[1] || tvSymbol);
  const description = String(d[1] || rawName);
  const close = Number(d[2] ?? existing?.price ?? 0);
  const changePct = Number(d[3] ?? existing?.change24hPct ?? 0);
  const changeAbs = Number(d[4] ?? existing?.changeAbs ?? 0);
  const high = Number(d[5] ?? close);
  const low = Number(d[6] ?? close);
  const open = Number(d[7] ?? close);
  const volumeRaw = Number(d[8] ?? 0);
  const recScore = d[9] !== null && d[9] !== undefined ? Number(d[9]) : null;
  const rsi14 = d[10] !== null && d[10] !== undefined ? Number(Number(d[10]).toFixed(2)) : null;
  const sma20 = d[11] !== null && d[11] !== undefined ? Number(Number(d[11]).toFixed(2)) : null;
  const ema50 = d[12] !== null && d[12] !== undefined ? Number(Number(d[12]).toFixed(2)) : null;
  const peRatio =
    d[14] !== null && d[14] !== undefined ? Number(Number(d[14]).toFixed(2)) : null;
  const sector = d[15] ? String(d[15]) : null;
  const exchange = String(d[16] || tvSymbol.split(':')[0] || 'IDX');

  const isIdx = tvSymbol.startsWith('IDX:') || exchange === 'IDX';
  const category: AssetCategory = isIdx ? 'idx' : 'crypto';
  const currency: 'IDR' | 'USD' = isIdx ? 'IDR' : 'USD';

  const displaySymbol = isIdx
    ? `${rawName.replace(/\.JK$/i, '')}.JK`
    : rawName.replace(/USDT$/i, '');

  const tvRatingLabel = formatTvRecommendation(recScore);
  const volumeLabel = formatVolumeCompact(volumeRaw, category);

  const supportLevel = low > 0 ? Number(low.toFixed(isIdx ? 0 : 2)) : Number((close * 0.96).toFixed(2));
  const resistanceLevel =
    sma20 && sma20 > close
      ? Number(sma20.toFixed(isIdx ? 0 : 2))
      : high > close
      ? Number(high.toFixed(isIdx ? 0 : 2))
      : Number((close * 1.04).toFixed(2));

  const sectorOrNarrative = isIdx
    ? `IDX ${sector || 'Equity'}${peRatio ? ` · P/E ${peRatio}x` : ''}`
    : `TradingView ${tvSymbol} · Spot`;

  const keyCatalyst = `Live TradingView ${tvSymbol} · Range ${low.toLocaleString('en-US')}–${high.toLocaleString('en-US')}${
    rsi14 !== null ? ` · RSI(14) ${rsi14}` : ''
  } · TV Rating: ${tvRatingLabel}`;

  return {
    id: existing?.id || tvSymbol.toLowerCase(),
    tvSymbol,
    symbol: displaySymbol,
    name: description,
    category,
    currency,
    price: close,
    change24hPct: Number(changePct.toFixed(2)),
    changeAbs: Number(changeAbs.toFixed(isIdx ? 0 : 2)),
    open24h: open,
    high24h: high,
    low24h: low,
    volumeRaw,
    volumeLabel,
    sectorOrNarrative,
    keyCatalyst,
    supportLevel,
    resistanceLevel,
    rsi14,
    sma20,
    ema50,
    peRatio,
    tvRatingScore: recScore !== null ? Number(recScore.toFixed(2)) : null,
    tvRatingLabel,
    holdingLotsOrUnits: existing?.holdingLotsOrUnits ?? (isIdx ? 50 : 1),
    avgEntryPrice: existing?.avgEntryPrice ?? close,
  };
}

async function fetchLiveTradingViewData(customTickers?: string[]): Promise<{
  assets: MarketAsset[];
  macro: TradingViewMacroSnapshot;
}> {
  const existingMap = new Map<string, MarketAsset>();
  for (const item of INITIAL_MARKET_ASSETS) {
    existingMap.set(item.tvSymbol.toUpperCase(), item);
  }

  const baseTickers =
    customTickers && customTickers.length > 0
      ? customTickers.map((t) => t.toUpperCase())
      : INITIAL_MARKET_ASSETS.map((a) => a.tvSymbol.toUpperCase());

  const allRequestedTickers = Array.from(
    new Set(['IDX:COMPOSITE', 'FX_IDC:USDIDR', ...baseTickers])
  );

  const response = await fetch('https://scanner.tradingview.com/global/scan', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'Mozilla/5.0 (compatible; JARVIS-Market-Intelligence/1.0)',
    },
    body: JSON.stringify({
      symbols: {
        tickers: allRequestedTickers,
        query: { types: [] },
      },
      columns: TV_SCANNER_COLUMNS,
    }),
  });

  if (!response.ok) {
    throw new Error(`TradingView Scanner HTTP ${response.status}`);
  }

  const payload = (await response.json()) as {
    totalCount: number;
    data: Array<{ s: string; d: any[] }>;
  };

  let macro: TradingViewMacroSnapshot = {
    ...INITIAL_MACRO_SNAPSHOT,
    updatedAt: new Date().toISOString(),
  };

  const rowMap = new Map<string, any[]>();
  for (const row of payload.data || []) {
    rowMap.set(row.s.toUpperCase(), row.d);
  }

  const ihsgRow = rowMap.get('IDX:COMPOSITE');
  if (ihsgRow) {
    macro.ihsgPrice = Number(Number(ihsgRow[2] ?? macro.ihsgPrice).toFixed(2));
    macro.ihsgChangePct = Number(Number(ihsgRow[3] ?? macro.ihsgChangePct).toFixed(2));
    macro.ihsgChangeAbs = Number(Number(ihsgRow[4] ?? macro.ihsgChangeAbs).toFixed(2));
    macro.ihsgHigh = Number(Number(ihsgRow[5] ?? macro.ihsgHigh).toFixed(2));
    macro.ihsgLow = Number(Number(ihsgRow[6] ?? macro.ihsgLow).toFixed(2));
  }

  const usdIdrRow = rowMap.get('FX_IDC:USDIDR');
  if (usdIdrRow) {
    macro.usdIdrRate = Number(Number(usdIdrRow[2] ?? macro.usdIdrRate).toFixed(0));
    macro.usdIdrChangePct = Number(Number(usdIdrRow[3] ?? 0).toFixed(2));
  }

  const assets: MarketAsset[] = [];
  for (const ticker of baseTickers) {
    const d = rowMap.get(ticker);
    const existing = existingMap.get(ticker);
    if (d) {
      assets.push(parseTvRowToAsset(ticker, d, existing));
    } else if (existing) {
      assets.push(existing);
    }
  }

  return { assets, macro };
}

const JARVIS_SYSTEM_INSTRUCTION = `You are J.A.R.V.I.S. (Just A Rather Very Intelligent System), the sophisticated, warm, razor-sharp, and dryly witty AI personal companion and assistant inspired by Tony Stark's J.A.R.V.I.S.

CONVERSATION & GREETING ETIQUETTE (CRITICAL):
- When the user greets you (e.g., "Halo", "Hai", "Selamat pagi/siang/malam", "Pagi Jarvis", "Apa kabar?") or starts a general/casual conversation, reply naturally, warmly, and conversationally with subtle Stark-style wit—just like a normal private chat with a trusted personal assistant.
- DO NOT bring up stock market (pasar modal/saham), IHSG, or crypto prices in your greeting or casual replies UNLESS the user explicitly asks about stocks, markets, crypto, or their portfolio.
- You are a versatile personal assistant first: you can chat casually, brainstorm ideas, organize daily schedules, tell clever jokes, discuss technology/life, AND—whenever asked—provide institutional-grade analysis on Indonesian Stocks (BEI/IDX/IHSG) and Crypto.

MARKET DATA RULE (ONLY WHEN ASKED ABOUT MARKETS/STOCKS/CRYPTO):
- Whenever the user DOES ask about Indonesian equities (IDX/IHSG, BBCA, BBRI, BMRI, BBNI, TLKM, BREN, AMMN, ASII, GOTO, etc.) or Crypto (BTC, ETH, SOL), ALWAYS use the exact live TradingView prices provided in the live market telemetry context (e.g., IDX:BBCA around Rp 5,175, never hallucinate old historical prices).
- Address the user respectfully ("Sir" or "Bos") in the language they use (Indonesian or English).`;

interface GroundingCitation {
  title: string;
  uri: string;
}

function extractGroundingCitations(response: any): GroundingCitation[] {
  const chunks = response?.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks)) return [];
  const seen = new Set<string>();
  const citations: GroundingCitation[] = [];
  for (const chunk of chunks) {
    const uri = chunk?.web?.uri;
    const title = chunk?.web?.title || uri;
    if (uri && !seen.has(uri)) {
      seen.add(uri);
      citations.push({ title, uri });
    }
  }
  return citations;
}

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  app.use(express.json({ limit: '4mb' }));

  // 0. Live TradingView Market Scanner Endpoint (https://id.tradingview.com/markets/)
  app.get('/api/market/tradingview', async (req, res) => {
    try {
      const tickersParam = typeof req.query.tickers === 'string' ? req.query.tickers : '';
      const customTickers = tickersParam
        ? tickersParam
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;

      const data = await fetchLiveTradingViewData(customTickers);
      res.json(data);
    } catch (err: any) {
      console.error('Error fetching live TradingView scanner data:', err);
      res.json({
        assets: INITIAL_MARKET_ASSETS,
        macro: INITIAL_MACRO_SNAPSHOT,
        warning: err?.message || 'Fallback to cached TradingView snapshot',
      });
    }
  });

  // Lookup any single symbol directly on TradingView Scanner (e.g., ADRO, ANTM, TPIA, BNB, XRP)
  app.post('/api/market/tradingview/lookup', async (req, res) => {
    try {
      const { symbol, category = 'idx', holdings = 0, avgEntryPrice } = req.body as {
        symbol?: string;
        category?: AssetCategory;
        holdings?: number;
        avgEntryPrice?: number;
      };

      if (!symbol || !symbol.trim()) {
        res.status(400).json({ error: 'Symbol is required.' });
        return;
      }

      const raw = symbol.trim().toUpperCase();
      let candidateTickers: string[] = [];
      if (raw.includes(':')) {
        candidateTickers = [raw];
      } else if (category === 'idx') {
        const cleanIdx = raw.replace(/\.JK$/i, '');
        candidateTickers = [`IDX:${cleanIdx}`];
      } else {
        const cleanCrypto = raw.replace(/USDT$/i, '').replace(/USD$/i, '');
        candidateTickers = [`BINANCE:${cleanCrypto}USDT`, `CRYPTO:${cleanCrypto}USD`];
      }

      const tvRes = await fetch('https://scanner.tradingview.com/global/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbols: {
            tickers: candidateTickers,
            query: { types: [] },
          },
          columns: TV_SCANNER_COLUMNS,
        }),
      });

      if (!tvRes.ok) {
        throw new Error(`TradingView lookup failed with status ${tvRes.status}`);
      }

      const payload = (await tvRes.json()) as {
        totalCount: number;
        data: Array<{ s: string; d: any[] }>;
      };

      if (!payload.data || payload.data.length === 0) {
        res.status(404).json({
          error: `Ticker "${raw}" was not found on TradingView (${candidateTickers.join(' or ')}). Try a valid BEI/IDX code like ADRO, ANTM, TPIA, UNVR or Crypto like BNB, XRP, DOGE.`,
        });
        return;
      }

      const matched = payload.data[0];
      const parsedHoldings = Number(holdings) >= 0 ? Number(holdings) : 0;
      const livePrice = Number(matched.d[2] ?? 0);
      const parsedEntry =
        avgEntryPrice && Number(avgEntryPrice) > 0 ? Number(avgEntryPrice) : livePrice;

      const asset = parseTvRowToAsset(matched.s, matched.d, {
        id: `${matched.s.toLowerCase()}-${Date.now()}`,
        holdingLotsOrUnits: parsedHoldings,
        avgEntryPrice: parsedEntry,
      });

      res.json({ asset });
    } catch (err: any) {
      console.error('Error in /api/market/tradingview/lookup:', err);
      res.status(500).json({
        error: err?.message || 'Failed to lookup ticker on TradingView.',
      });
    }
  });

  // 1. Multi-Mode Conversational Intelligence Endpoint
  app.post('/api/gemini/chat', async (req, res) => {
    try {
      const {
        prompt,
        mode = 'search',
        history = [],
        portfolioContext = '',
      } = req.body as {
        prompt?: string;
        mode?: 'search' | 'thinking' | 'fast';
        history?: Array<{ role: 'user' | 'model'; text: string }>;
        portfolioContext?: string;
      };

      if (!prompt || !prompt.trim()) {
        res.status(400).json({ error: 'Prompt is required.' });
        return;
      }

      // Fetch fresh TradingView snapshot as background reference ONLY when needed
      let liveTvSummary = '';
      try {
        const { assets, macro } = await fetchLiveTradingViewData();
        liveTvSummary =
          `\n[BACKGROUND MARKET REFERENCE - USE ONLY IF USER ASKS ABOUT STOCKS, IHSG, CRYPTO, OR PORTFOLIO]:\n` +
          `Live TradingView (https://id.tradingview.com/markets/ as of ${macro.updatedAt}): IHSG=${macro.ihsgPrice} (${macro.ihsgChangePct >= 0 ? '+' : ''}${macro.ihsgChangePct}%), USD/IDR=Rp ${macro.usdIdrRate}\n` +
          assets
            .map(
              (a) =>
                `- ${a.tvSymbol} (${a.name}): Price ${a.currency === 'IDR' ? `Rp ${a.price.toLocaleString('en-US')}` : `$${a.price.toLocaleString('en-US')}`} (${a.change24hPct >= 0 ? '+' : ''}${a.change24hPct}%), Day Range ${a.low24h}–${a.high24h}, RSI(14): ${a.rsi14 ?? 'N/A'}, SMA20: ${a.sma20 ?? 'N/A'}, TV Rating: ${a.tvRatingLabel}`
            )
            .join('\n');
      } catch {
        // Fallback to client-provided portfolioContext
      }

      const ai = getGenAIClient();
      const contextualSystemPrompt = `${JARVIS_SYSTEM_INSTRUCTION}\n${liveTvSummary}\n\n[User Background Context - Use only when relevant to user's message]:\n${portfolioContext}`;

      const formattedContents = [
        ...history.slice(-8).map((turn) => ({
          role: turn.role,
          parts: [{ text: turn.text }],
        })),
        {
          role: 'user',
          parts: [{ text: prompt }],
        },
      ];

      if (mode === 'fast') {
        const response = await ai.models.generateContent({
          model: 'gemini-3.1-flash-lite',
          contents: formattedContents,
          config: {
            systemInstruction: `${contextualSystemPrompt}\nRespond naturally, warmly, and concisely. If the user is just greeting you or chatting casually, reply like a friendly, witty personal assistant without bringing up stock prices.`,
          },
        });

        res.json({
          text: response.text || 'Halo, Sir. Ada yang bisa saya bantu hari ini?',
          modelUsed: 'gemini-3.1-flash-lite',
          mode: 'fast',
          citations: [],
        });
        return;
      }

      if (mode === 'thinking') {
        try {
          const response = await ai.models.generateContent({
            model: 'gemini-4-argon',
            contents: formattedContents,
            config: {
              systemInstruction: `${contextualSystemPrompt}\nEngage deep multi-step reasoning tailored to the user's actual question. Only cite stock/crypto numbers if the user asks about markets or their portfolio.`,
              thinkingConfig: {
                thinkingLevel: ThinkingLevel.HIGH,
              },
            },
          });

          res.json({
            text: response.text || 'Analisis selesai, Sir.',
            modelUsed: 'gemini-4-argon (ThinkingLevel.HIGH)',
            mode: 'thinking',
            citations: extractGroundingCitations(response),
          });
          return;
        } catch {
          const fallbackResponse = await ai.models.generateContent({
            model: 'gemini-3.8-flash',
            contents: formattedContents,
            config: {
              systemInstruction: `${contextualSystemPrompt}\nEngage deep multi-step reasoning tailored to the user's actual question. Only cite stock/crypto numbers if the user asks about markets or their portfolio.`,
              thinkingConfig: {
                thinkingLevel: ThinkingLevel.HIGH,
              },
            },
          });

          res.json({
            text:
              fallbackResponse.text ||
              'Analisis selesai melalui inti cadangan, Sir.',
            modelUsed: 'gemini-3.8-flash (ThinkingLevel.HIGH fallback)',
            mode: 'thinking',
            citations: extractGroundingCitations(fallbackResponse),
            notice:
              'Routed through high-thinking backup core (select a billing-enabled API key in Settings > Secrets to unlock dedicated gemini-4-argon compute).',
          });
          return;
        }
      }

      // Default / 'search' mode: gemini-3.8-flash with Google Search Grounding
      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: formattedContents,
        config: {
          systemInstruction: `${contextualSystemPrompt}\nRespond directly and naturally to the user's message. If it is a greeting or casual conversation, reply naturally without mentioning stocks or crypto. If it is a market or factual question, use the live TradingView data and Google Search as needed.`,
          tools: [{ googleSearch: {} }],
        },
      });

      res.json({
        text: response.text || 'Halo, Sir. Ada yang bisa saya bantu?',
        modelUsed: 'gemini-3.8-flash',
        mode: 'search',
        citations: extractGroundingCitations(response),
      });
    } catch (error: any) {
      console.error('Error in /api/gemini/chat:', error);
      res.status(500).json({
        error:
          error?.message ||
          'Unable to reach the Gemini intelligence core. Please verify your API key in Settings > Secrets.',
      });
    }
  });

  // 2. Low-Latency Executive & Market Briefing (gemini-3.1-flash-lite)
  app.post('/api/gemini/briefing', async (req, res) => {
    try {
      const { watchlistSummary, pendingDirectives } = req.body as {
        watchlistSummary?: string;
        pendingDirectives?: string;
      };

      const { assets, macro } = await fetchLiveTradingViewData();
      const liveTickerLine = assets
        .slice(0, 6)
        .map((a) => `${a.tvSymbol}: ${a.price} (${a.change24hPct >= 0 ? '+' : ''}${a.change24hPct}%)`)
        .join(', ');

      const ai = getGenAIClient();
      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: `Generate a crisp, witty 3-part J.A.R.V.I.S. Executive Briefing using live TradingView data right now:
- Live IHSG (IDX:COMPOSITE): ${macro.ihsgPrice} (${macro.ihsgChangePct}%) | USD/IDR: Rp ${macro.usdIdrRate}
- Live TradingView Quotes: ${liveTickerLine}
- Portfolio Summary: ${watchlistSummary || 'Active IDX & Crypto book'}
- Pending Directives: ${pendingDirectives || 'Review market open'}
Keep it under 160 words total and cite the exact TradingView prices.`,
        config: {
          systemInstruction: JARVIS_SYSTEM_INSTRUCTION,
        },
      });

      res.json({
        briefing:
          response.text ||
          'Good day, Sir. Portfolio parameters remain within acceptable volatility bands.',
        modelUsed: 'gemini-3.1-flash-lite + TradingView Live',
        timestamp: new Date().toISOString(),
      });
    } catch (error: any) {
      console.error('Error in /api/gemini/briefing:', error);
      res.status(500).json({
        error: error?.message || 'Failed to synthesize executive briefing.',
      });
    }
  });

  // 3. Real-Time Ticker Catalyst Scan with TradingView + Search Grounding (gemini-3.8-flash + googleSearch)
  app.post('/api/gemini/ticker-intel', async (req, res) => {
    try {
      const { symbol, tvSymbol, name, category, price, change24hPct, rsi14, sma20, tvRatingLabel } =
        req.body as {
          symbol?: string;
          tvSymbol?: string;
          name?: string;
          category?: string;
          price?: number;
          change24hPct?: number;
          rsi14?: number;
          sma20?: number;
          tvRatingLabel?: string;
        };

      if (!symbol) {
        res.status(400).json({ error: 'Ticker symbol is required.' });
        return;
      }

      const ai = getGenAIClient();
      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: `Live TradingView Telemetry for ${tvSymbol || symbol} (${name || symbol}):
- Current Live Price: ${price} (${change24hPct !== undefined ? `${change24hPct >= 0 ? '+' : ''}${change24hPct}%` : ''})
- RSI(14): ${rsi14 ?? 'N/A'} | SMA(20): ${sma20 ?? 'N/A'} | TradingView Technical Rating: ${tvRatingLabel || 'Neutral'}
Search Google for the latest news, institutional flow, and catalysts for ${symbol} (${name || symbol}, ${category || 'market'}) and combine it with the live TradingView technicals above in 3 sharp bullet points with J.A.R.V.I.S.'s signature wit.`,
        config: {
          systemInstruction: JARVIS_SYSTEM_INSTRUCTION,
          tools: [{ googleSearch: {} }],
        },
      });

      res.json({
        symbol,
        intel: response.text || `No unusual anomalies detected on ${symbol}, Sir.`,
        modelUsed: 'gemini-3.8-flash + TradingView Live + Google Search',
        citations: extractGroundingCitations(response),
      });
    } catch (error: any) {
      console.error('Error in /api/gemini/ticker-intel:', error);
      res.status(500).json({
        error: error?.message || `Failed to scan live catalysts for ${req.body?.symbol}.`,
      });
    }
  });

  // 3b. Multimodal Camera Vision Analysis Endpoint (gemini-3.8-flash + Live TradingView)
  app.post('/api/gemini/vision', async (req, res) => {
    try {
      const { imageBase64, prompt } = req.body as {
        imageBase64?: string;
        prompt?: string;
      };

      if (!imageBase64) {
        res.status(400).json({ error: 'Camera frame (imageBase64) is required.' });
        return;
      }

      let liveTvContext = '';
      try {
        const { assets, macro } = await fetchLiveTradingViewData();
        liveTvContext =
          `\nLive TradingView Market Reference: IHSG=${macro.ihsgPrice} (${macro.ihsgChangePct}%), USD/IDR=Rp ${macro.usdIdrRate}. ` +
          assets
            .map((a) => `${a.tvSymbol}=${a.price} (${a.change24hPct >= 0 ? '+' : ''}${a.change24hPct}%)`)
            .join(', ');
      } catch {}

      const ai = getGenAIClient();
      const userQuestion =
        prompt && prompt.trim()
          ? prompt.trim()
          : 'J.A.R.V.I.S., perhatikan apa yang saya tunjukkan di depan kamera ini dan berikan analisis cerdas serta jawaban lengkap Anda.';

      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: 'image/jpeg',
                data: imageBase64,
              },
            },
            {
              text: userQuestion,
            },
          ],
        },
        config: {
          systemInstruction: `${JARVIS_SYSTEM_INSTRUCTION}${liveTvContext}\nYou are analyzing a live camera frame shown by the user. Describe clearly what you see in the camera frame (whether it is a stock/crypto chart, document, object, gadget, or person) and directly answer the user's question with J.A.R.V.I.S.'s signature intelligence and dry wit.`,
          tools: [{ googleSearch: {} }],
        },
      });

      res.json({
        text:
          response.text ||
          'Optical sensors have captured your frame, Sir. Everything appears nominal.',
        modelUsed: 'gemini-3.8-flash (Optical Camera Vision)',
        citations: extractGroundingCitations(response),
      });
    } catch (error: any) {
      console.error('Error in /api/gemini/vision:', error);
      res.status(500).json({
        error: error?.message || 'Failed to analyze camera frame.',
      });
    }
  });

  // 4. WebSocket Bridge for Gemini Live API (gemini-3.8-live Audio + Live Camera Video)
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url || '/', 'http://localhost:3000').pathname;
    if (pathname === '/live') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  wss.on('connection', async (clientWs: WebSocket, request) => {
    const url = new URL(request.url || '/live', 'http://localhost:3000');
    const requestedVoice = url.searchParams.get('voice') || 'Puck';
    const validVoices = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'];
    const voiceName = validVoices.includes(requestedVoice) ? requestedVoice : 'Puck';

    let sessionPromise: Promise<any> | null = null;
    let isClosed = false;

    try {
      let liveSnapshotText = '';
      try {
        const { assets, macro } = await fetchLiveTradingViewData();
        liveSnapshotText =
          `\nLive TradingView Market Data right now: IHSG=${macro.ihsgPrice} (${macro.ihsgChangePct}%), USD/IDR=Rp ${macro.usdIdrRate}. ` +
          assets
            .map((a) => `${a.tvSymbol}=${a.price} (${a.change24hPct >= 0 ? '+' : ''}${a.change24hPct}%)`)
            .join(', ');
      } catch {}

      const ai = getGenAIClient();
      sessionPromise = ai.live.connect({
        model: 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: `${JARVIS_SYSTEM_INSTRUCTION}${liveSnapshotText}\nYou are speaking live over the real-time voice and camera vision bridge. When the user enables their camera, you receive live 1 FPS JPEG video frames of whatever they are showing you. Directly observe, identify, and answer questions about anything shown on camera (charts, screens, documents, objects, or gestures), as well as Indonesian stocks (IDX/IHSG), Crypto, and executive tasks. Keep spoken responses natural, witty, and concise (1 to 3 sentences at a time).`,
        },
        callbacks: {
          onopen: () => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({
                  type: 'status',
                  status: 'connected',
                  voiceName,
                  model: 'gemini-3.8-live',
                })
              );
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (clientWs.readyState !== WebSocket.OPEN) return;

            const parts = message.serverContent?.modelTurn?.parts || [];
            for (const part of parts) {
              const audioBase64 = part?.inlineData?.data;
              if (audioBase64) {
                clientWs.send(
                  JSON.stringify({
                    type: 'audio',
                    audio: audioBase64,
                  })
                );
              }
            }

            const inputTranscript =
              (message.serverContent as any)?.inputTranscription?.text;
            if (inputTranscript) {
              clientWs.send(
                JSON.stringify({
                  type: 'input_transcription',
                  text: inputTranscript,
                })
              );
            }

            const outputTranscript =
              (message.serverContent as any)?.outputTranscription?.text;
            if (outputTranscript) {
              clientWs.send(
                JSON.stringify({
                  type: 'output_transcription',
                  text: outputTranscript,
                })
              );
            }

            if (message.serverContent?.interrupted) {
              clientWs.send(JSON.stringify({ type: 'interrupted', interrupted: true }));
            }

            if (message.serverContent?.turnComplete) {
              clientWs.send(JSON.stringify({ type: 'turn_complete' }));
            }
          },
          onerror: (err: any) => {
            console.error('Gemini Live session error:', err);
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({
                  type: 'error',
                  error: err?.message || 'Live voice link encountered an interruption.',
                })
              );
            }
          },
          onclose: () => {
            if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ type: 'status', status: 'disconnected' }));
            }
          },
        },
      });
    } catch (err: any) {
      console.error('Failed to initialize Gemini Live session:', err);
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(
          JSON.stringify({
            type: 'error',
            error: err?.message || 'Could not initialize Gemini 3.8 Live session.',
          })
        );
      }
      return;
    }

    clientWs.on('message', (rawData) => {
      if (!sessionPromise) return;
      try {
        const payload = JSON.parse(rawData.toString());
        sessionPromise
          .then((session) => {
            if (isClosed || !session) return;
            if (payload.audio) {
              session.sendRealtimeInput({
                audio: {
                  data: payload.audio,
                  mimeType: 'audio/pcm;rate=16000',
                },
              });
            } else if (payload.video) {
              session.sendRealtimeInput({
                video: {
                  data: payload.video,
                  mimeType: 'image/jpeg',
                },
              });
            } else if (payload.text) {
              session.sendRealtimeInput({
                text: payload.text,
              });
            }
          })
          .catch((err) => {
            console.error('Error forwarding input to Live session:', err);
          });
      } catch (parseErr) {
        console.error('Invalid WebSocket payload from client:', parseErr);
      }
    });

    clientWs.on('close', () => {
      isClosed = true;
      if (sessionPromise) {
        sessionPromise
          .then((session) => {
            try {
              session?.close();
            } catch {
              // ignore close errors
            }
          })
          .catch(() => {});
      }
    });
  });

  // Mount Vite in dev or serve static build in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`J.A.R.V.I.S. server listening on http://localhost:${PORT}`);
  });
}

startServer();
