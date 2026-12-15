/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Bolt,
  Brain,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  Cloud,
  Edit3,
  ExternalLink,
  Globe,
  History,
  LogIn,
  LogOut,
  MessageSquare,
  MessageSquarePlus,
  Mic,
  Pin,
  Radio,
  RefreshCw,
  Send,
  Trash2,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ConversationThread,
  ExecutiveDirective,
  INITIAL_DIRECTIVES,
  INITIAL_MACRO_SNAPSHOT,
  INITIAL_MARKET_ASSETS,
  IntelligenceModeType,
  MarketAsset,
  StoredChatMessage,
  TradingViewMacroSnapshot,
  calculateWatchlistSummary,
  clampJarvisVolume,
  computeEffectiveAudioGain,
  deriveConversationTitle,
  filterVoiceTranscriptMessages,
  formatIdr,
  formatUsd,
  formatVoiceTranscriptHistoryForExport,
  isLiveVoiceTranscriptMessage,
  sanitizeConversationTitle,
  sanitizeFirestoreDocId,
  sanitizePreviewSnippet,
  sortConversationThreads,
} from './utils/marketAndAssistantLogic';
import {
  User,
  auth,
  createCloudConversation,
  deleteCloudConversation,
  fetchCloudConversationMessages,
  googleProvider,
  onAuthStateChanged,
  saveCloudChatMessage,
  signInWithPopup,
  signOut,
  subscribeToUserConversations,
  updateCloudConversationMeta,
} from './firebase';
import {
  LiveExternalTransmitPayload,
  LiveVoiceBridge,
} from './components/LiveVoiceBridge';
import { FormattedMarkdown } from './components/FormattedMarkdown';
import { MarketTerminalView } from './components/MarketTerminalView';
import { IdxLotCalculatorView } from './components/IdxLotCalculatorView';
import { ExecutiveSuiteView } from './components/ExecutiveSuiteView';

type ActiveTab = 'command' | 'markets' | 'calculator' | 'executive';
type DispatchTarget = 'chat' | 'live';

const STORAGE_KEYS = {
  CONVERSATIONS: 'jarvis_conversations_v2',
  ACTIVE_CONVERSATION_ID: 'jarvis_active_conv_id_v2',
  DIRECTIVES: 'jarvis_directives_v2',
  JARVIS_VOLUME: 'jarvis_audio_volume_v1',
  JARVIS_MUTED: 'jarvis_audio_muted_v1',
} as const;

function formatCurrentWibTime(): string {
  return (
    new Date().toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
    }) + ' WIB'
  );
}

function buildCompactGreeting(): string {
  return 'Halo, Sir. Sistem J.A.R.V.I.S. sudah aktif dan siap mendampingi Anda hari ini. Bagaimana kabar Anda? Silakan sampaikan apa pun yang ingin kita bicarakan atau kerjakan.';
}

const DEFAULT_WELCOME_PREVIEW =
  'Halo, Sir. Sistem J.A.R.V.I.S. aktif — siap mengobrol atau membantu aktivitas Anda hari ini.';

function createFreshConversationThread(
  _assets?: MarketAsset[],
  _macro?: TradingViewMacroSnapshot,
  mode: IntelligenceModeType = 'search',
  customTitle = 'Percakapan Baru J.A.R.V.I.S.'
): ConversationThread {
  const now = Date.now();
  const threadId = `conv-${now}-${Math.random().toString(36).slice(2, 7)}`;
  const greetingText = buildCompactGreeting();
  const welcomeMsg: StoredChatMessage = {
    id: `msg-welcome-${now}`,
    role: 'model',
    text: greetingText,
    timestamp: formatCurrentWibTime(),
    sequence: now,
    modelUsed: 'gemini-3.8-flash + Google Search',
    mode,
    citations: [],
  };

  return {
    id: threadId,
    title: sanitizeConversationTitle(customTitle),
    lastMessagePreview: sanitizePreviewSnippet(DEFAULT_WELCOME_PREVIEW),
    mode,
    messageCount: 1,
    pinned: false,
    createdAtMs: now,
    updatedAtMs: now,
    messages: [welcomeMsg],
  };
}

function loadSavedConversationsFromStorage(
  fallbackAssets: MarketAsset[],
  fallbackMacro: TradingViewMacroSnapshot
): ConversationThread[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CONVERSATIONS);
    if (!raw) {
      return [createFreshConversationThread(fallbackAssets, fallbackMacro)];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [createFreshConversationThread(fallbackAssets, fallbackMacro)];
    }
    const validThreads: ConversationThread[] = parsed
      .filter(
        (item) =>
          item && typeof item.id === 'string' && Array.isArray(item.messages)
      )
      .map((item) => {
        const isUntouchedWelcome =
          item.messages.length === 1 && item.messages[0]?.role === 'model';
        const mappedMessages: StoredChatMessage[] = item.messages.map(
          (m: any, idx: number) => ({
            id: sanitizeFirestoreDocId(m.id || `msg-${idx}`),
            role: m.role === 'user' ? 'user' : 'model',
            text: isUntouchedWelcome ? buildCompactGreeting() : String(m.text || ''),
            timestamp: String(m.timestamp || 'Live WIB'),
            sequence: typeof m.sequence === 'number' ? m.sequence : Date.now() + idx,
            modelUsed: isUntouchedWelcome
              ? 'gemini-3.8-flash + Google Search'
              : m.modelUsed
              ? String(m.modelUsed)
              : undefined,
            mode: m.mode || 'search',
            citations: Array.isArray(m.citations) ? m.citations : [],
            notice: m.notice ? String(m.notice) : undefined,
            snapshotDataUrl: m.snapshotDataUrl ? String(m.snapshotDataUrl) : undefined,
          })
        );

        return {
          id: sanitizeFirestoreDocId(item.id),
          title: sanitizeConversationTitle(item.title || 'Percakapan J.A.R.V.I.S.'),
          lastMessagePreview: sanitizePreviewSnippet(
            isUntouchedWelcome
              ? DEFAULT_WELCOME_PREVIEW
              : item.lastMessagePreview || ''
          ),
          mode:
            item.mode === 'thinking' || item.mode === 'fast' ? item.mode : 'search',
          messageCount:
            typeof item.messageCount === 'number'
              ? item.messageCount
              : mappedMessages.length,
          pinned: Boolean(item.pinned),
          createdAtMs:
            typeof item.createdAtMs === 'number' ? item.createdAtMs : Date.now(),
          updatedAtMs:
            typeof item.updatedAtMs === 'number' ? item.updatedAtMs : Date.now(),
          messages: mappedMessages,
        };
      });

    return validThreads.length > 0
      ? sortConversationThreads(validThreads)
      : [createFreshConversationThread(fallbackAssets, fallbackMacro)];
  } catch {
    return [createFreshConversationThread(fallbackAssets, fallbackMacro)];
  }
}

const QUICK_PROMPTS: Array<{
  label: string;
  prompt: string;
  suggestedMode: IntelligenceModeType;
}> = [
  {
    label: 'Sapa J.A.R.V.I.S. & Obrolan Santai',
    prompt:
      'Halo Jarvis! Apa kabar hari ini? Temani saya mengobrol santai sebentar dengan gaya khas kamu.',
    suggestedMode: 'fast',
  },
  {
    label: 'Bantu Susun Agenda & Prioritas Hari Ini',
    prompt:
      'Jarvis, bantu saya merapikan prioritas kegiatan dan agenda harian saya hari ini agar lebih produktif dan terstruktur.',
    suggestedMode: 'search',
  },
  {
    label: 'Diskusi Ide & Brainstorming Strategis',
    prompt:
      'Jarvis, mari kita brainstorming ide baru dan strategi eksekusi untuk proyek atau rencana pribadi saya minggu ini.',
    suggestedMode: 'thinking',
  },
  {
    label: 'Cek Ringkasan Pasar (IDX & Crypto)',
    prompt:
      'Jika sedang senggang, berikan ringkasan singkat kondisi pasar saham Indonesia (IHSG/IDX) dan Crypto hari ini.',
    suggestedMode: 'search',
  },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('command');
  const [voiceOpen, setVoiceOpen] = useState<boolean>(false);
  const [liveBridgeStatus, setLiveBridgeStatus] = useState<
    'idle' | 'connecting' | 'connected' | 'error'
  >('idle');
  const [dispatchTarget, setDispatchTarget] = useState<DispatchTarget>('chat');
  const [externalLiveTransmit, setExternalLiveTransmit] =
    useState<LiveExternalTransmitPayload | null>(null);

  // J.A.R.V.I.S. Master Volume & Mute State (0% - 100%, persisted in LocalStorage)
  const [jarvisVolume, setJarvisVolume] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.JARVIS_VOLUME);
      if (saved !== null) {
        return clampJarvisVolume(Number(saved));
      }
    } catch {
      // ignore storage read error
    }
    return 80;
  });
  const [isJarvisMuted, setIsJarvisMuted] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.JARVIS_MUTED) === 'true';
    } catch {
      return false;
    }
  });
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);

  const handleJarvisVolumeChange = useCallback((nextVol: number) => {
    const clamped = clampJarvisVolume(nextVol);
    setJarvisVolume(clamped);
    if (clamped > 0) {
      setIsJarvisMuted(false);
    }
    try {
      localStorage.setItem(STORAGE_KEYS.JARVIS_VOLUME, String(clamped));
      if (clamped > 0) {
        localStorage.setItem(STORAGE_KEYS.JARVIS_MUTED, 'false');
      }
    } catch {
      // ignore
    }
  }, []);

  const handleToggleJarvisMute = useCallback(() => {
    setIsJarvisMuted((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_KEYS.JARVIS_MUTED, String(next));
      } catch {
        // ignore
      }
      if (next && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        setSpeakingMsgId(null);
      }
      return next;
    });
  }, []);

  const handleSpeakMessage = useCallback(
    (msg: StoredChatMessage) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      if (speakingMsgId === msg.id) {
        window.speechSynthesis.cancel();
        setSpeakingMsgId(null);
        return;
      }
      window.speechSynthesis.cancel();
      const effectiveGain = computeEffectiveAudioGain(jarvisVolume, isJarvisMuted);
      if (effectiveGain <= 0) return;

      const cleanText = msg.text.replace(/[*#`_~]/g, '');
      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.lang = 'id-ID';
      utterance.volume = effectiveGain;
      utterance.rate = 1.02;
      utterance.onend = () => setSpeakingMsgId(null);
      utterance.onerror = () => setSpeakingMsgId(null);
      setSpeakingMsgId(msg.id);
      window.speechSynthesis.speak(utterance);
    },
    [jarvisVolume, isJarvisMuted, speakingMsgId]
  );

  // Live TradingView State
  const [assets, setAssets] = useState<MarketAsset[]>(INITIAL_MARKET_ASSETS);
  const [macro, setMacro] = useState<TradingViewMacroSnapshot>(INITIAL_MACRO_SNAPSHOT);
  const [isSyncingTv, setIsSyncingTv] = useState<boolean>(false);
  const assetsRef = useRef<MarketAsset[]>(INITIAL_MARKET_ASSETS);
  const macroRef = useRef<TradingViewMacroSnapshot>(INITIAL_MACRO_SNAPSHOT);

  useEffect(() => {
    assetsRef.current = assets;
  }, [assets]);

  useEffect(() => {
    macroRef.current = macro;
  }, [macro]);

  // Executive Directives with LocalStorage persistence
  const [directives, setDirectives] = useState<ExecutiveDirective[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.DIRECTIVES);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore storage read error
    }
    return INITIAL_DIRECTIVES;
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.DIRECTIVES, JSON.stringify(directives));
    } catch {
      // ignore storage write error
    }
  }, [directives]);

  // Persistent Multi-Thread Chat History State
  const [conversations, setConversations] = useState<ConversationThread[]>(() =>
    loadSavedConversationsFromStorage(INITIAL_MARKET_ASSETS, INITIAL_MACRO_SNAPSHOT)
  );
  const [activeConversationId, setActiveConversationId] = useState<string>(() => {
    try {
      const savedId = localStorage.getItem(STORAGE_KEYS.ACTIVE_CONVERSATION_ID);
      const initialList = loadSavedConversationsFromStorage(
        INITIAL_MARKET_ASSETS,
        INITIAL_MACRO_SNAPSHOT
      );
      if (savedId && initialList.some((c) => c.id === savedId)) {
        return savedId;
      }
      return initialList[0]?.id || '';
    } catch {
      return '';
    }
  });

  const [historyDrawerOpen, setHistoryDrawerOpen] = useState<boolean>(true);
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [editingTitleValue, setEditingTitleValue] = useState<string>('');
  const [inputPrompt, setInputPrompt] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatFilterMode, setChatFilterMode] = useState<'all' | 'voice_transcript'>('all');
  const [liveStreamingTurn, setLiveStreamingTurn] = useState<{
    userText: string;
    modelText: string;
  }>({ userText: '', modelText: '' });
  const [copiedVoiceTranscript, setCopiedVoiceTranscript] = useState<boolean>(false);

  // Firebase Auth & Cloud Firestore Sync State
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<
    'local' | 'syncing' | 'synced' | 'error'
  >('local');
  const syncedCloudIdsRef = useRef<Set<string>>(new Set());

  const chatScrollContainerRef = useRef<HTMLDivElement | null>(null);

  // Ensure activeConversation always resolves to a valid thread
  const activeConversation = useMemo(() => {
    const found = conversations.find((c) => c.id === activeConversationId);
    return found || conversations[0];
  }, [conversations, activeConversationId]);

  const mode: IntelligenceModeType = activeConversation?.mode || 'search';
  const messages: StoredChatMessage[] = activeConversation?.messages || [];
  const voiceTranscriptMessages = useMemo(
    () => filterVoiceTranscriptMessages(messages),
    [messages]
  );
  const displayedMessages = useMemo(
    () => (chatFilterMode === 'voice_transcript' ? voiceTranscriptMessages : messages),
    [chatFilterMode, voiceTranscriptMessages, messages]
  );

  // Save all conversations and activeConversationId to localStorage automatically
  useEffect(() => {
    try {
      let snapshotCount = 0;
      const serializable = conversations.map((thread) => ({
        ...thread,
        messages: thread.messages.map((m) => {
          if (m.snapshotDataUrl) {
            snapshotCount += 1;
            if (snapshotCount > 3) {
              const { snapshotDataUrl: _, ...rest } = m;
              return rest;
            }
          }
          return m;
        }),
      }));
      localStorage.setItem(STORAGE_KEYS.CONVERSATIONS, JSON.stringify(serializable));
    } catch {
      try {
        const compact = conversations.map((thread) => ({
          ...thread,
          messages: thread.messages.map(({ snapshotDataUrl: _, ...rest }) => rest),
        }));
        localStorage.setItem(STORAGE_KEYS.CONVERSATIONS, JSON.stringify(compact));
      } catch {
        // ignore
      }
    }
  }, [conversations]);

  useEffect(() => {
    if (activeConversation?.id) {
      try {
        localStorage.setItem(
          STORAGE_KEYS.ACTIVE_CONVERSATION_ID,
          activeConversation.id
        );
      } catch {
        // ignore
      }
    }
  }, [activeConversation?.id]);

  // Auto-scroll chat viewport when messages change or generation starts
  useEffect(() => {
    const el = chatScrollContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, activeConversation?.id, isGenerating]);

  // Listen to Firebase Auth state & sync local conversations with Cloud Firestore
  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setAuthReady(true);
      if (!user) {
        setCloudSyncStatus('local');
      }
    });
    return () => unsubscribeAuth();
  }, []);

  // Subscribe to Firestore conversations when user is signed in
  useEffect(() => {
    if (!authReady || !currentUser) return;

    setCloudSyncStatus('syncing');

    const pushLocalThreads = async () => {
      for (const localThread of conversations) {
        const convId = sanitizeFirestoreDocId(localThread.id);
        if (!syncedCloudIdsRef.current.has(convId)) {
          try {
            await createCloudConversation(currentUser, localThread);
            for (const msg of localThread.messages) {
              await saveCloudChatMessage(currentUser, convId, msg);
            }
            syncedCloudIdsRef.current.add(convId);
          } catch {
            // handled by handleFirestoreError
          }
        }
      }
      setCloudSyncStatus('synced');
    };

    pushLocalThreads();

    const unsubscribeCloud = subscribeToUserConversations(
      currentUser,
      async (cloudThreadsMeta) => {
        if (cloudThreadsMeta.length === 0) {
          setCloudSyncStatus('synced');
          return;
        }

        const hydratedCloudThreads: ConversationThread[] = [];
        for (const meta of cloudThreadsMeta) {
          syncedCloudIdsRef.current.add(meta.id);
          try {
            const cloudMsgs = await fetchCloudConversationMessages(
              currentUser,
              meta.id
            );
            hydratedCloudThreads.push({
              ...meta,
              messages:
                cloudMsgs.length > 0
                  ? cloudMsgs
                  : [
                      {
                        id: `msg-welcome-${meta.id}`,
                        role: 'model',
                        text: buildCompactGreeting(),
                        timestamp: 'Live WIB',
                        sequence: meta.createdAtMs,
                        modelUsed: 'gemini-3.8-flash + Google Search',
                        mode: meta.mode,
                      },
                    ],
            });
          } catch {
            // fallback to local copy if available
          }
        }

        if (hydratedCloudThreads.length > 0) {
          setConversations((prevLocal) => {
            const mergedMap = new Map<string, ConversationThread>();
            for (const localItem of prevLocal) {
              mergedMap.set(sanitizeFirestoreDocId(localItem.id), localItem);
            }
            for (const cloudItem of hydratedCloudThreads) {
              const existingLocal = mergedMap.get(cloudItem.id);
              if (
                !existingLocal ||
                cloudItem.messages.length >= existingLocal.messages.length
              ) {
                mergedMap.set(cloudItem.id, {
                  ...cloudItem,
                  messages: cloudItem.messages.map((cm) => {
                    const localMatch = existingLocal?.messages.find(
                      (lm) => lm.id === cm.id
                    );
                    return localMatch?.snapshotDataUrl
                      ? { ...cm, snapshotDataUrl: localMatch.snapshotDataUrl }
                      : cm;
                  }),
                });
              }
            }
            return sortConversationThreads(Array.from(mergedMap.values()));
          });
        }
        setCloudSyncStatus('synced');
      }
    );

    return () => unsubscribeCloud();
  }, [authReady, currentUser]);

  const handleGoogleSignIn = async () => {
    setChatError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: any) {
      setChatError(
        err?.message ||
          'Gagal masuk dengan Google. Histori tetap tersimpan otomatis di perangkat ini.'
      );
    }
  };

  const handleGoogleSignOut = async () => {
    try {
      await signOut(auth);
      setCloudSyncStatus('local');
    } catch {
      // ignore
    }
  };

  const syncLiveTradingView = useCallback(async () => {
    setIsSyncingTv(true);
    try {
      const currentTickers = assetsRef.current.map((a) => a.tvSymbol).join(',');
      const res = await fetch(
        `/api/market/tradingview?tickers=${encodeURIComponent(currentTickers)}`
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        assets?: MarketAsset[];
        macro?: TradingViewMacroSnapshot;
      };

      if (data.macro) {
        setMacro(data.macro);
      }

      if (Array.isArray(data.assets) && data.assets.length > 0) {
        const prevMap = new Map<string, MarketAsset>();
        for (const item of assetsRef.current) {
          prevMap.set(item.tvSymbol.toUpperCase(), item);
        }

        const merged = data.assets.map((liveItem) => {
          const prev = prevMap.get(liveItem.tvSymbol.toUpperCase());
          if (!prev) return liveItem;
          return {
            ...liveItem,
            id: prev.id,
            holdingLotsOrUnits: prev.holdingLotsOrUnits,
            avgEntryPrice: prev.avgEntryPrice,
          };
        });

        setAssets(merged);
      }
    } catch {
      // Retain last valid TradingView snapshot on network hiccup
    } finally {
      setIsSyncingTv(false);
    }
  }, []);

  // Poll live TradingView data on mount and every 10 seconds
  useEffect(() => {
    syncLiveTradingView();
    const interval = setInterval(syncLiveTradingView, 10000);
    return () => clearInterval(interval);
  }, [syncLiveTradingView]);

  const summary = calculateWatchlistSummary(assets, macro.usdIdrRate);

  const buildPortfolioContext = () => {
    const assetLines = assets
      .map(
        (a) =>
          `${a.tvSymbol} (${a.name}): Live TV Price ${
            a.currency === 'IDR' ? formatIdr(a.price) : formatUsd(a.price)
          } (${a.change24hPct >= 0 ? '+' : ''}${a.change24hPct}%), Day Range ${
            a.low24h
          }–${a.high24h}, RSI(14): ${a.rsi14 ?? 'N/A'}, SMA20: ${
            a.sma20 ?? 'N/A'
          }, Holding ${a.holdingLotsOrUnits} ${
            a.category === 'idx' ? 'Lots' : 'Units'
          } @ Avg ${
            a.currency === 'IDR'
              ? formatIdr(a.avgEntryPrice)
              : formatUsd(a.avgEntryPrice)
          }`
      )
      .join('\n');

    const directiveLines = directives
      .filter((d) => !d.completed)
      .map((d) => `- [${d.priority.toUpperCase()}] ${d.title} (Due ${d.dueTime})`)
      .join('\n');

    return `Live TradingView Macro: IHSG (IDX:COMPOSITE) = ${macro.ihsgPrice} (${macro.ihsgChangePct}%), USD/IDR = Rp ${macro.usdIdrRate}\nTracked Portfolio Total: ${formatIdr(summary.totalPortfolioIdr)} (Unrealized P&L: ${summary.unrealizedPnlPct}%)\nLive TradingView Holdings:\n${assetLines}\n\nPending Executive Directives:\n${directiveLines}`;
  };

  // Start a brand-new private conversation thread
  const handleStartNewConversation = useCallback(async () => {
    setChatError(null);
    setInputPrompt('');
    const freshThread = createFreshConversationThread(
      assetsRef.current,
      macroRef.current,
      mode
    );
    setConversations((prev) => sortConversationThreads([freshThread, ...prev]));
    setActiveConversationId(freshThread.id);

    if (currentUser) {
      setCloudSyncStatus('syncing');
      try {
        await createCloudConversation(currentUser, freshThread);
        for (const msg of freshThread.messages) {
          await saveCloudChatMessage(currentUser, freshThread.id, msg);
        }
        syncedCloudIdsRef.current.add(freshThread.id);
        setCloudSyncStatus('synced');
      } catch {
        setCloudSyncStatus('error');
      }
    }
  }, [currentUser, mode]);

  // Switch active conversation thread from history
  const handleSelectConversation = (threadId: string) => {
    setChatError(null);
    setActiveConversationId(threadId);
    setEditingThreadId(null);
  };

  // Toggle pin on a conversation thread
  const handleTogglePinConversation = async (
    threadId: string,
    e: React.MouseEvent
  ) => {
    e.stopPropagation();
    let updatedTarget: ConversationThread | null = null;
    setConversations((prev) => {
      const next = prev.map((t) => {
        if (t.id === threadId) {
          updatedTarget = { ...t, pinned: !t.pinned, updatedAtMs: Date.now() };
          return updatedTarget;
        }
        return t;
      });
      return sortConversationThreads(next);
    });

    if (currentUser && updatedTarget) {
      const target = updatedTarget as ConversationThread;
      try {
        await updateCloudConversationMeta(target.id, {
          title: target.title,
          lastMessagePreview: target.lastMessagePreview,
          mode: target.mode,
          messageCount: target.messageCount,
          pinned: target.pinned,
        });
      } catch {
        // handled by handleFirestoreError
      }
    }
  };

  // Rename a conversation thread
  const handleSaveThreadRename = async (threadId: string) => {
    const cleanTitle = sanitizeConversationTitle(editingTitleValue);
    setEditingThreadId(null);

    let updatedTarget: ConversationThread | null = null;
    setConversations((prev) =>
      prev.map((t) => {
        if (t.id === threadId) {
          updatedTarget = { ...t, title: cleanTitle, updatedAtMs: Date.now() };
          return updatedTarget;
        }
        return t;
      })
    );

    if (currentUser && updatedTarget) {
      const target = updatedTarget as ConversationThread;
      try {
        await updateCloudConversationMeta(target.id, {
          title: target.title,
          lastMessagePreview: target.lastMessagePreview,
          mode: target.mode,
          messageCount: target.messageCount,
          pinned: target.pinned,
        });
      } catch {
        // handled by handleFirestoreError
      }
    }
  };

  // Delete a conversation thread
  const handleDeleteConversation = async (
    threadId: string,
    e: React.MouseEvent
  ) => {
    e.stopPropagation();
    setConversations((prev) => {
      const remaining = prev.filter((t) => t.id !== threadId);
      if (remaining.length === 0) {
        const fresh = createFreshConversationThread(
          assetsRef.current,
          macroRef.current
        );
        setActiveConversationId(fresh.id);
        return [fresh];
      }
      if (activeConversationId === threadId) {
        setActiveConversationId(remaining[0].id);
      }
      return remaining;
    });

    if (currentUser) {
      try {
        await deleteCloudConversation(currentUser, threadId);
      } catch {
        // ignore if not yet created in cloud
      }
    }
  };

  // Set mode for active conversation
  const handleSelectMode = (nextMode: IntelligenceModeType) => {
    if (!activeConversation) return;
    setConversations((prev) =>
      prev.map((t) =>
        t.id === activeConversation.id ? { ...t, mode: nextMode } : t
      )
    );
  };

  // Append a message to a specific conversation and sync to Firestore if signed in
  const appendMessageToConversation = useCallback(
    async (
      targetConvId: string,
      newMsg: StoredChatMessage,
      maybeNewTitle?: string,
      overrideMode?: IntelligenceModeType
    ) => {
      let updatedThreadSnapshot: ConversationThread | null = null;

      setConversations((prev) => {
        const next = prev.map((thread) => {
          if (thread.id !== targetConvId) return thread;
          const nextMessages = [...thread.messages, newMsg];
          const isFirstUserPrompt =
            newMsg.role === 'user' &&
            thread.messages.filter((m) => m.role === 'user').length === 0 &&
            thread.title === 'Percakapan Baru J.A.R.V.I.S.';

          const nextTitle = maybeNewTitle
            ? sanitizeConversationTitle(maybeNewTitle)
            : isFirstUserPrompt
            ? deriveConversationTitle(newMsg.text)
            : thread.title;

          const nextPreview = sanitizePreviewSnippet(newMsg.text);
          const nextMode = overrideMode || thread.mode;

          updatedThreadSnapshot = {
            ...thread,
            title: nextTitle,
            lastMessagePreview: nextPreview,
            mode: nextMode,
            messageCount: nextMessages.length,
            updatedAtMs: Date.now(),
            messages: nextMessages,
          };
          return updatedThreadSnapshot;
        });

        return sortConversationThreads(next);
      });

      if (currentUser && updatedThreadSnapshot) {
        const threadToSync = updatedThreadSnapshot as ConversationThread;
        setCloudSyncStatus('syncing');
        try {
          if (!syncedCloudIdsRef.current.has(threadToSync.id)) {
            await createCloudConversation(currentUser, threadToSync);
            syncedCloudIdsRef.current.add(threadToSync.id);
          } else {
            await updateCloudConversationMeta(threadToSync.id, {
              title: threadToSync.title,
              lastMessagePreview: threadToSync.lastMessagePreview,
              mode: threadToSync.mode,
              messageCount: threadToSync.messageCount,
              pinned: threadToSync.pinned,
            });
          }
          await saveCloudChatMessage(currentUser, threadToSync.id, newMsg);
          setCloudSyncStatus('synced');
        } catch {
          setCloudSyncStatus('error');
        }
      }
    },
    [currentUser]
  );

  const sendPromptToJarvis = async (
    promptText: string,
    overrideMode?: IntelligenceModeType
  ) => {
    const cleanPrompt = promptText.trim();
    if (!cleanPrompt || isGenerating || !activeConversation) return;

    const targetConvId = activeConversation.id;
    const targetMode = overrideMode || mode;
    setChatError(null);

    const nowMs = Date.now();
    const userMessage: StoredChatMessage = {
      id: `user-${nowMs}`,
      role: 'user',
      text: cleanPrompt,
      timestamp: formatCurrentWibTime(),
      sequence: nowMs,
      mode: targetMode,
    };

    const priorHistory = activeConversation.messages.map((m) => ({
      role: m.role,
      text: m.text,
    }));

    setInputPrompt('');
    setIsGenerating(true);

    await appendMessageToConversation(
      targetConvId,
      userMessage,
      undefined,
      targetMode
    );

    try {
      const response = await fetch('/api/gemini/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: cleanPrompt,
          mode: targetMode,
          history: priorHistory,
          portfolioContext: buildPortfolioContext(),
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(
          data.error || 'J.A.R.V.I.S. mengalami kendala komunikasi sesaat.'
        );
      }

      const replyMs = Date.now();
      const modelMessage: StoredChatMessage = {
        id: `model-${replyMs}`,
        role: 'model',
        text: data.text,
        timestamp: formatCurrentWibTime(),
        sequence: replyMs,
        modelUsed: data.modelUsed,
        mode: targetMode,
        citations: data.citations || [],
        notice: data.notice,
      };

      await appendMessageToConversation(
        targetConvId,
        modelMessage,
        undefined,
        targetMode
      );
    } catch (err: any) {
      setChatError(
        err?.message ||
          'Gagal memproses pesan. Pastikan koneksi atau konfigurasi API Anda aktif.'
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const submitUnifiedInput = () => {
    const trimmed = inputPrompt.trim();
    if (!trimmed) {
      setChatError(
        'Silakan ketik pertanyaan atau instruksi untuk J.A.R.V.I.S. terlebih dahulu, Sir.'
      );
      return;
    }

    if (dispatchTarget === 'live') {
      if (!voiceOpen) {
        setVoiceOpen(true);
      }
      setExternalLiveTransmit({ id: Date.now(), text: trimmed });
      setInputPrompt('');
      return;
    }

    sendPromptToJarvis(trimmed);
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitUnifiedInput();
  };

  const handleAddAsset = (newAsset: MarketAsset) => {
    setAssets((prev) => {
      const exists = prev.some(
        (a) => a.tvSymbol.toUpperCase() === newAsset.tvSymbol.toUpperCase()
      );
      if (exists) {
        return prev.map((a) =>
          a.tvSymbol.toUpperCase() === newAsset.tvSymbol.toUpperCase()
            ? newAsset
            : a
        );
      }
      return [newAsset, ...prev];
    });
  };

  const handleAskJarvisAboutAsset = (asset: MarketAsset) => {
    setActiveTab('command');
    const prompt = `J.A.R.V.I.S., analisis data live TradingView untuk ${
      asset.tvSymbol
    } (${asset.name}), saat ini di harga ${
      asset.currency === 'IDR' ? formatIdr(asset.price) : formatUsd(asset.price)
    } (${asset.change24hPct >= 0 ? '+' : ''}${
      asset.change24hPct
    }%, Rentang Harian: ${asset.low24h}–${asset.high24h}, RSI(14): ${
      asset.rsi14 ?? 'N/A'
    }, SMA20: ${asset.sma20 ?? 'N/A'}, TV Rating: ${
      asset.tvRatingLabel
    }). Posisi saya ${asset.holdingLotsOrUnits} ${
      asset.category === 'idx' ? 'Lot' : 'Unit'
    } di harga rata-rata ${
      asset.currency === 'IDR'
        ? formatIdr(asset.avgEntryPrice)
        : formatUsd(asset.avgEntryPrice)
    }. Cek katalis berita terbaru dan berikan saran langkah berikutnya.`;
    sendPromptToJarvis(prompt, 'search');
  };

  const handleSendSetupToJarvis = (summaryPrompt: string) => {
    setActiveTab('command');
    sendPromptToJarvis(summaryPrompt, 'thinking');
  };

  const handleToggleDirective = (id: string) => {
    setDirectives((prev) =>
      prev.map((d) => (d.id === id ? { ...d, completed: !d.completed } : d))
    );
  };

  const handleAddDirective = (newDirective: ExecutiveDirective) => {
    setDirectives((prev) => [newDirective, ...prev]);
  };

  const handleDeleteDirective = (id: string) => {
    setDirectives((prev) => prev.filter((d) => d.id !== id));
  };

  const handleLiveTranscriptTurn = (
    role: 'user' | 'model',
    text: string,
    snapshotDataUrl?: string
  ) => {
    if (!activeConversation) return;
    const nowMs = Date.now();
    const liveMsg: StoredChatMessage = {
      id: `live-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      role,
      text,
      timestamp: formatCurrentWibTime(),
      sequence: nowMs,
      modelUsed: snapshotDataUrl
        ? 'gemini-3.8-live / Vision Camera'
        : 'gemini-3.8-live (Voice + Camera Bridge)',
      mode: 'live',
      snapshotDataUrl,
    };
    appendMessageToConversation(activeConversation.id, liveMsg);
  };

  const handleOpenVoiceTranscriptInChat = useCallback(() => {
    setActiveTab('command');
    setChatFilterMode('voice_transcript');
    setTimeout(() => {
      chatScrollContainerRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }, 60);
  }, []);

  const handleCopyVoiceTranscript = useCallback(() => {
    const formatted = formatVoiceTranscriptHistoryForExport(
      messages,
      activeConversation?.title || 'Percakapan J.A.R.V.I.S.'
    );
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(formatted).catch(() => {});
    }
    setCopiedVoiceTranscript(true);
    setTimeout(() => setCopiedVoiceTranscript(false), 2500);
  }, [messages, activeConversation?.title]);

  const handleSimulateSpokenVoiceDiscussion = useCallback(async () => {
    if (!activeConversation) return;
    const sampleSpokenQuestion =
      'J.A.R.V.I.S., berikan ringkasan lisan kondisi IHSG, posisi support BBCA, dan sentimen pasar hari ini.';
    handleLiveTranscriptTurn('user', sampleSpokenQuestion);
    setLiveStreamingTurn({
      userText: sampleSpokenQuestion,
      modelText: 'Menyusun respons suara J.A.R.V.I.S. (LiveVoiceBridge)...',
    });

    try {
      const response = await fetch('/api/gemini/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: sampleSpokenQuestion,
          mode: 'fast',
          history: [],
        }),
      });
      const data = await response.json();
      const spokenReply =
        data?.text?.trim() ||
        `Siap Sir. Secara lisan saya laporkan bahwa IHSG saat ini berada di kisaran ${macroRef.current.ihsgPrice.toLocaleString(
          'en-US'
        )} (${
          macroRef.current.ihsgChangePct >= 0 ? '+' : ''
        }${macroRef.current.ihsgChangePct}%) dengan saham BBCA bertahan di area Rp 5.175.`;
      handleLiveTranscriptTurn('model', spokenReply);
    } catch {
      const fallbackSpokenReply = `Siap Sir. Secara lisan saya laporkan bahwa IHSG saat ini berada di kisaran ${macroRef.current.ihsgPrice.toLocaleString(
        'en-US'
      )} (${
        macroRef.current.ihsgChangePct >= 0 ? '+' : ''
      }${macroRef.current.ihsgChangePct}%) dengan saham BBCA bertahan di area support Rp 5.175.`;
      handleLiveTranscriptTurn('model', fallbackSpokenReply);
    } finally {
      setLiveStreamingTurn({ userText: '', modelText: '' });
    }
  }, [activeConversation]);

  const userMessagesCount = messages.filter((m) => m.role === 'user').length;
  const idxAssets = assets.filter((a) => a.category === 'idx').slice(0, 8);

  return (
    <div className="min-h-screen bg-[#0a0e17] text-[#f8fafc] flex flex-col">
      {/* Top Bar: Executive Slate & Obsidian Segmented Header */}
      <header className="flex items-center justify-between gap-6 px-6 py-3.5 border-b border-white/[0.08] bg-[#0a0e17]/95 sticky top-0 z-30 backdrop-blur-md">
        {/* Zone 1: Brand Wordmark */}
        <a
          href="#command"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('command');
          }}
          className="text-lg font-bold tracking-tight text-[#f8fafc] whitespace-nowrap shrink-0 flex items-center gap-2"
        >
          <span className="w-2 h-2 rounded-full bg-blue-500" />
          <span>J.A.R.V.I.S.</span>
        </a>

        {/* Zone 2: Sleek Segmented Control Navigation */}
        <nav
          aria-label="Primary Workspace Navigation"
          className="flex items-center gap-1 p-1 rounded-xl bg-[#111827] border border-white/[0.08] overflow-x-auto"
        >
          <a
            href="#command"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('command');
            }}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 ${
              activeTab === 'command'
                ? 'bg-[#1a2234] text-[#f8fafc] font-semibold shadow-sm border border-white/[0.08]'
                : 'text-[#94a3b8] hover:text-[#f8fafc]'
            }`}
          >
            Command Center
          </a>
          <a
            href="#markets"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('markets');
            }}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 ${
              activeTab === 'markets'
                ? 'bg-[#1a2234] text-[#f8fafc] font-semibold shadow-sm border border-white/[0.08]'
                : 'text-[#94a3b8] hover:text-[#f8fafc]'
            }`}
          >
            IDX &amp; Crypto
          </a>
          <a
            href="#calculator"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('calculator');
            }}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 ${
              activeTab === 'calculator'
                ? 'bg-[#1a2234] text-[#f8fafc] font-semibold shadow-sm border border-white/[0.08]'
                : 'text-[#94a3b8] hover:text-[#f8fafc]'
            }`}
          >
            Position Calculator
          </a>
          <a
            href="#executive"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('executive');
            }}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 ${
              activeTab === 'executive'
                ? 'bg-[#1a2234] text-[#f8fafc] font-semibold shadow-sm border border-white/[0.08]'
                : 'text-[#94a3b8] hover:text-[#f8fafc]'
            }`}
          >
            Executive Suite
          </a>
        </nav>

        {/* Zone 3: Master Volume J.A.R.V.I.S. Control + Voice & Camera Status Capsule Trigger */}
        <div className="flex items-center gap-2.5 shrink-0">
          {/* Always-Accessible J.A.R.V.I.S. Volume Control Capsule */}
          <div
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#111827] border border-white/[0.08]"
            title="Pengatur Volume Suara J.A.R.V.I.S."
          >
            <button
              type="button"
              onClick={handleToggleJarvisMute}
              aria-label={
                isJarvisMuted || jarvisVolume === 0
                  ? 'Bunyikan suara J.A.R.V.I.S.'
                  : 'Bisukan suara J.A.R.V.I.S.'
              }
              className="text-[#94a3b8] hover:text-[#f8fafc] transition-colors shrink-0 inline-flex items-center gap-1"
            >
              {isJarvisMuted || jarvisVolume === 0 ? (
                <VolumeX className="w-3.5 h-3.5 text-rose-400" />
              ) : jarvisVolume < 50 ? (
                <Volume1 className="w-3.5 h-3.5 text-blue-400" />
              ) : (
                <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
              )}
              <span className="text-[11px] font-medium text-[#94a3b8] hidden sm:inline">
                Vol J.A.R.V.I.S.
              </span>
            </button>

            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={isJarvisMuted ? 0 : jarvisVolume}
              onChange={(e) => handleJarvisVolumeChange(Number(e.target.value))}
              aria-label="Pengatur Volume J.A.R.V.I.S."
              data-testid="jarvis-master-volume-slider"
              className="w-20 sm:w-24 h-1.5 accent-blue-500 bg-[#1a2234] rounded-lg cursor-pointer"
            />

            <span
              data-testid="jarvis-master-volume-label"
              className="text-[11px] font-mono tabular-nums text-[#f8fafc] w-8 text-right"
            >
              {isJarvisMuted ? '0%' : `${jarvisVolume}%`}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setVoiceOpen((prev) => !prev)}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-2 ${
              voiceOpen
                ? 'bg-[#1a2234] text-[#f8fafc] border border-blue-500/40'
                : 'bg-blue-600 text-white hover:bg-blue-700 shadow-sm'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                voiceOpen ? 'bg-emerald-400 animate-pulse' : 'bg-white/90'
              }`}
            />
            <Mic className="w-3.5 h-3.5" />
            <span>
              {voiceOpen ? 'Voice & Camera Active' : 'Voice & Camera Live'}
            </span>
          </button>
        </div>
      </header>

      {/* Expandable Gemini 3.8 Live Real-Time Voice & Camera Capsule Ribbon */}
      <LiveVoiceBridge
        isOpen={voiceOpen}
        onClose={() => setVoiceOpen(false)}
        onStatusChange={setLiveBridgeStatus}
        externalTransmit={externalLiveTransmit}
        onTranscriptComplete={handleLiveTranscriptTurn}
        onLiveStreamingChange={setLiveStreamingTurn}
        onOpenVoiceTranscriptInChat={handleOpenVoiceTranscriptInChat}
        voiceTranscriptCount={voiceTranscriptMessages.length}
        volumePercent={jarvisVolume}
        isMuted={isJarvisMuted}
        onVolumeChange={handleJarvisVolumeChange}
        onToggleMute={handleToggleJarvisMute}
      />

      {/* Main Content Container */}
      <main className="flex-1 mx-auto w-full max-w-7xl px-6 py-6">
        {activeTab === 'command' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left 8 Columns: Executive Toolbar + Private Executive Chat */}
            <div className="lg:col-span-8 flex flex-col gap-4">
              {/* Executive Meta Ribbon: Left IHSG, Center Calm Cloud Sync, Right Strategy Mode Switcher */}
              <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#111827] border border-white/[0.08] shadow-[0_4px_20px_-2px_rgba(0,0,0,0.4)]">
                {/* Left & Center: IHSG Badge + Calm Cloud Sync Status */}
                <div className="flex items-center gap-3 flex-wrap text-xs">
                  <div className="inline-flex items-center gap-2 font-mono tabular-nums">
                    <span className="font-semibold text-[#f8fafc]">
                      IHSG {macro.ihsgPrice.toLocaleString('en-US')}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                        macro.ihsgChangePct >= 0
                          ? 'bg-emerald-500/[0.12] text-emerald-400'
                          : 'bg-rose-500/[0.12] text-rose-400'
                      }`}
                    >
                      {macro.ihsgChangePct >= 0 ? '+' : ''}
                      {macro.ihsgChangePct}%
                    </span>
                  </div>

                  <span aria-hidden="true" className="text-slate-600">
                    •
                  </span>

                  {/* Calm Cloud Sync Status */}
                  <div className="inline-flex items-center gap-1.5 text-[#94a3b8]">
                    <Cloud className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                    <span className="truncate max-w-[260px]">
                      {currentUser
                        ? cloudSyncStatus === 'syncing'
                          ? 'Menyimpan ke Cloud...'
                          : `Tersimpan di Cloud (${currentUser.email || 'Google'})`
                        : 'Tersimpan Otomatis di Perangkat'}
                    </span>
                  </div>
                </div>

                {/* Right: 3 Strategy Mode Segmented Control */}
                <div
                  role="group"
                  aria-label="Select J.A.R.V.I.S. Intelligence Mode"
                  className="flex items-center gap-1 p-1 bg-[#0a0e17] border border-white/[0.08] rounded-lg self-start xl:self-auto"
                >
                  <button
                    type="button"
                    onClick={() => handleSelectMode('search')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                      mode === 'search'
                        ? 'bg-blue-600 text-white font-semibold shadow-sm'
                        : 'text-[#94a3b8] hover:text-[#f8fafc]'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>Live Search</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSelectMode('thinking')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                      mode === 'thinking'
                        ? 'bg-blue-600 text-white font-semibold shadow-sm'
                        : 'text-[#94a3b8] hover:text-[#f8fafc]'
                    }`}
                  >
                    <Brain className="w-3.5 h-3.5" />
                    <span>Deep Strategy</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSelectMode('fast')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                      mode === 'fast'
                        ? 'bg-blue-600 text-white font-semibold shadow-sm'
                        : 'text-[#94a3b8] hover:text-[#f8fafc]'
                    }`}
                  >
                    <Bolt className="w-3.5 h-3.5" />
                    <span>Instant Reflex</span>
                  </button>
                </div>
              </div>

              {/* Integrated Messenger Workspace: Left History Sidebar + Right Private Chat Room */}
              <div
                className={`rounded-xl bg-[#111827] border border-white/[0.08] shadow-[0_4px_20px_-2px_rgba(0,0,0,0.4)] overflow-hidden grid grid-cols-1 md:grid-cols-12 ${
                  voiceOpen ? 'min-h-[545px]' : 'min-h-[630px]'
                }`}
              >
                {/* Collapsible Chat History Sidebar */}
                {historyDrawerOpen && (
                  <div
                    className={`md:col-span-4 border-b md:border-b-0 md:border-r border-white/[0.08] bg-[#0a0e17]/60 flex flex-col h-[300px] ${
                      voiceOpen ? 'md:h-[545px]' : 'md:h-[630px]'
                    }`}
                  >
                    {/* Sidebar Header (No duplicate "+ Chat Baru" button here — single primary button is in the Chat Header) */}
                    <div className="px-4 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <History className="w-4 h-4 text-blue-400" />
                        <span className="text-xs font-semibold text-[#f8fafc]">
                          Histori Chat ({conversations.length})
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => setHistoryDrawerOpen(false)}
                        aria-label="Tutup panel histori percakapan"
                        className="px-2 py-1 text-[11px] font-medium text-[#94a3b8] hover:text-[#f8fafc] rounded-md hover:bg-[#1a2234] transition-colors"
                      >
                        Tutup Histori
                      </button>
                    </div>

                    {/* Saved Conversation Threads List (Hover-Reveal Actions, Anti-Clutter) */}
                    <div
                      aria-label="Daftar Histori Percakapan"
                      className="flex-1 overflow-y-auto divide-y divide-white/[0.06]"
                    >
                      {conversations.map((thread) => {
                        const isSelected = thread.id === activeConversation?.id;
                        const isEditing = editingThreadId === thread.id;
                        const updatedTimeStr = new Date(
                          thread.updatedAtMs
                        ).toLocaleTimeString('en-GB', {
                          hour: '2-digit',
                          minute: '2-digit',
                        });

                        return (
                          <div
                            key={thread.id}
                            onClick={() => handleSelectConversation(thread.id)}
                            className={`p-3.5 cursor-pointer transition-colors group ${
                              isSelected
                                ? 'bg-[#1a2234]/90 border-l-2 border-l-blue-500'
                                : 'hover:bg-[#1a2234]/50'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              {isEditing ? (
                                <div
                                  className="flex items-center gap-1 flex-1"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <input
                                    type="text"
                                    value={editingTitleValue}
                                    onChange={(e) =>
                                      setEditingTitleValue(e.target.value)
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        handleSaveThreadRename(thread.id);
                                      } else if (e.key === 'Escape') {
                                        setEditingThreadId(null);
                                      }
                                    }}
                                    aria-label="Ubah judul percakapan"
                                    className="w-full bg-[#0a0e17] border border-blue-500 rounded px-2 py-1 text-xs text-[#f8fafc] focus:outline-none"
                                    autoFocus
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleSaveThreadRename(thread.id)
                                    }
                                    aria-label="Simpan judul"
                                    className="p-1 text-emerald-400 hover:text-emerald-300"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingThreadId(null)}
                                    aria-label="Batal ubah judul"
                                    className="p-1 text-slate-400 hover:text-slate-200"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                  {thread.pinned && (
                                    <Pin className="w-3 h-3 text-amber-400 shrink-0" />
                                  )}
                                  <div
                                    className={`text-xs font-semibold truncate ${
                                      isSelected
                                        ? 'text-[#f8fafc]'
                                        : 'text-slate-200'
                                    }`}
                                  >
                                    {thread.title}
                                  </div>
                                </div>
                              )}

                              {!isEditing && (
                                <span className="text-[11px] font-mono tabular-nums text-[#64748b] shrink-0">
                                  {updatedTimeStr}
                                </span>
                              )}
                            </div>

                            <p className="text-[11px] text-[#94a3b8] truncate mt-1">
                              {thread.lastMessagePreview ||
                                'Percakapan baru siap dimulai...'}
                            </p>

                            <div className="flex items-center justify-between mt-2.5">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono tabular-nums bg-[#111827] border border-white/[0.06] text-[#94a3b8]">
                                <MessageSquare className="w-2.5 h-2.5 text-blue-400" />
                                {thread.messages.length} pesan
                              </span>

                              {/* Hover-Reveal Actions (Anti-Clutter) */}
                              {!isEditing && (
                                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                                  <button
                                    type="button"
                                    onClick={(e) =>
                                      handleTogglePinConversation(thread.id, e)
                                    }
                                    aria-label={
                                      thread.pinned
                                        ? 'Lepas sematan percakapan'
                                        : 'Sematkan percakapan'
                                    }
                                    className={`p-1 rounded hover:bg-[#222f46] ${
                                      thread.pinned
                                        ? 'text-amber-400'
                                        : 'text-[#64748b] hover:text-[#f8fafc]'
                                    }`}
                                  >
                                    <Pin className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setEditingThreadId(thread.id);
                                      setEditingTitleValue(thread.title);
                                    }}
                                    aria-label="Ubah nama percakapan"
                                    className="p-1 rounded text-[#64748b] hover:text-[#f8fafc] hover:bg-[#222f46]"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) =>
                                      handleDeleteConversation(thread.id, e)
                                    }
                                    aria-label="Hapus percakapan"
                                    className="p-1 rounded text-[#64748b] hover:text-rose-400 hover:bg-[#222f46]"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Cloud Account Persistence Footer inside History Sidebar */}
                    <div className="p-3 border-t border-white/[0.08] bg-[#111827]/90">
                      {currentUser ? (
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-semibold text-emerald-400 truncate">
                              Cloud Backup Aktif
                            </div>
                            <div className="text-[11px] text-[#94a3b8] truncate">
                              {currentUser.email || currentUser.displayName}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={handleGoogleSignOut}
                            aria-label="Keluar dari akun Google"
                            className="p-1.5 text-[#94a3b8] hover:text-[#f8fafc] rounded-lg border border-white/[0.08] hover:bg-[#1a2234] shrink-0"
                          >
                            <LogOut className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <div className="text-[11px] text-[#94a3b8] leading-snug">
                            Histori tersimpan otomatis. Hubungkan Google untuk sinkronisasi Cloud:
                          </div>
                          <button
                            type="button"
                            onClick={handleGoogleSignIn}
                            className="w-full py-1.5 px-3 text-xs font-semibold rounded-lg bg-[#1a2234] hover:bg-[#222f46] text-[#f8fafc] border border-white/[0.08] transition-colors inline-flex items-center justify-center gap-1.5"
                          >
                            <LogIn className="w-3.5 h-3.5 text-blue-400" />
                            <span>Sinkronkan ke Cloud Google</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Right Private Chat Room */}
                <div
                  className={`${
                    historyDrawerOpen ? 'md:col-span-8' : 'md:col-span-12'
                  } flex flex-col ${
                    voiceOpen ? 'h-[545px]' : 'h-[630px]'
                  } bg-[#111827]`}
                >
                  {/* Private Chat Room Top Header (With Voice Transcript Filter & Single Primary "+ Chat Baru" Button) */}
                  <div className="px-4 py-3 border-b border-white/[0.08] bg-[#111827] flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {!historyDrawerOpen && (
                        <button
                          type="button"
                          onClick={() => setHistoryDrawerOpen(true)}
                          aria-label="Buka histori percakapan"
                          className="px-2.5 py-1.5 text-xs font-medium rounded-lg bg-[#1a2234] hover:bg-[#222f46] text-[#f8fafc] border border-white/[0.08] inline-flex items-center gap-1.5 shrink-0"
                        >
                          <History className="w-3.5 h-3.5 text-blue-400" />
                          <span>Histori ({conversations.length})</span>
                        </button>
                      )}

                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#f8fafc] truncate">
                          {activeConversation?.title || 'Percakapan J.A.R.V.I.S.'}
                        </div>
                        <div className="text-[11px] text-[#94a3b8] font-mono truncate">
                          {mode === 'search'
                            ? 'gemini-3.8-flash + Google Search'
                            : mode === 'thinking'
                            ? 'gemini-4-argon (High Thinking)'
                            : 'gemini-3.1-flash-lite (Instant Reflex)'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      {/* View Filter Toggle: All Chat vs LiveVoiceBridge Voice Transcript History */}
                      <div
                        role="group"
                        aria-label="Filter tampilan pesan atau transkrip suara"
                        className="flex items-center gap-1 p-1 rounded-lg bg-[#0a0e17] border border-white/[0.08]"
                      >
                        <button
                          type="button"
                          data-testid="chat-filter-all-btn"
                          onClick={() => setChatFilterMode('all')}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors inline-flex items-center gap-1.5 ${
                            chatFilterMode === 'all'
                              ? 'bg-[#1a2234] text-[#f8fafc] font-semibold border border-white/[0.08]'
                              : 'text-[#94a3b8] hover:text-[#f8fafc]'
                          }`}
                        >
                          <MessageSquare className="w-3 h-3 text-blue-400" />
                          <span>Semua Pesan ({messages.length})</span>
                        </button>

                        <button
                          type="button"
                          data-testid="chat-filter-voice-transcript-btn"
                          onClick={() => setChatFilterMode('voice_transcript')}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors inline-flex items-center gap-1.5 ${
                            chatFilterMode === 'voice_transcript'
                              ? 'bg-emerald-500/[0.15] text-emerald-300 font-semibold border border-emerald-500/35'
                              : 'text-[#94a3b8] hover:text-[#f8fafc]'
                          }`}
                        >
                          <Radio className="w-3 h-3 text-emerald-400" />
                          <span>
                            Transkrip Suara ({voiceTranscriptMessages.length})
                          </span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={handleStartNewConversation}
                        className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors inline-flex items-center gap-1.5 shrink-0 shadow-sm"
                      >
                        <MessageSquarePlus className="w-3.5 h-3.5" />
                        <span>+ Chat Baru</span>
                      </button>
                    </div>
                  </div>

                  {/* Private Chat Messages Stream with Full Markdown Typography & Voice Transcript Review */}
                  <div
                    ref={chatScrollContainerRef}
                    aria-label="Conversation with J.A.R.V.I.S."
                    className="flex-1 overflow-y-auto p-5 space-y-5 bg-[#0a0e17]/40"
                  >
                    {/* Dedicated Voice Conversation Transcript History Header Banner when in 'voice_transcript' view */}
                    {chatFilterMode === 'voice_transcript' && (
                      <div
                        data-testid="voice-transcript-review-panel"
                        className="p-4 rounded-xl bg-[#111827] border border-emerald-500/30 space-y-3 shadow-sm"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2 text-xs font-semibold text-[#f8fafc]">
                              <Radio className="w-4 h-4 text-emerald-400 shrink-0" />
                              <span>
                                Riwayat Transkrip Percakapan Suara (LiveVoiceBridge)
                              </span>
                            </div>
                            <p className="text-[11px] text-[#94a3b8]">
                              Tinjau kembali seluruh diskusi lisan Anda bersama J.A.R.V.I.S. dari sesi suara maupun kamera live secara kronologis.
                            </p>
                          </div>

                          <div className="flex items-center gap-2 shrink-0 flex-wrap">
                            {voiceTranscriptMessages.length > 0 && (
                              <button
                                type="button"
                                data-testid="copy-voice-transcript-btn"
                                onClick={handleCopyVoiceTranscript}
                                className="px-2.5 py-1.5 rounded-lg bg-[#1a2234] hover:bg-[#222f46] text-[#f8fafc] border border-white/[0.08] text-[11px] font-medium transition-colors inline-flex items-center gap-1.5"
                              >
                                <Check className="w-3 h-3 text-emerald-400" />
                                <span>
                                  {copiedVoiceTranscript
                                    ? 'Transkrip Tersalin!'
                                    : 'Salin Transkrip'}
                                </span>
                              </button>
                            )}

                            <button
                              type="button"
                              data-testid="quick-voice-transcript-demo-btn"
                              onClick={handleSimulateSpokenVoiceDiscussion}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/35 text-[11px] font-semibold transition-colors inline-flex items-center gap-1.5"
                            >
                              <Mic className="w-3 h-3 text-emerald-400" />
                              <span>+ Catat Briefing Lisan Cepat</span>
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap text-[11px] font-mono">
                          <span className="px-2.5 py-0.5 rounded-full bg-[#0a0e17] border border-white/[0.08] text-slate-300">
                            Total Transkrip: {voiceTranscriptMessages.length} pesan
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full bg-[#0a0e17] border border-white/[0.08] text-slate-300">
                            Suara Anda:{' '}
                            {
                              voiceTranscriptMessages.filter(
                                (m) => m.role === 'user'
                              ).length
                            }
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full bg-[#0a0e17] border border-white/[0.08] text-emerald-400">
                            Suara J.A.R.V.I.S.:{' '}
                            {
                              voiceTranscriptMessages.filter(
                                (m) => m.role === 'model'
                              ).length
                            }
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Empty State when filtering by Voice Transcript and no spoken turns recorded yet */}
                    {chatFilterMode === 'voice_transcript' &&
                      voiceTranscriptMessages.length === 0 && (
                        <div
                          data-testid="voice-transcript-empty-state"
                          className="p-6 rounded-xl bg-[#111827]/90 border border-white/[0.08] text-center space-y-3"
                        >
                          <div className="w-10 h-10 rounded-full bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center mx-auto">
                            <Mic className="w-4 h-4 text-emerald-400" />
                          </div>
                          <div className="space-y-1 max-w-md mx-auto">
                            <div className="text-xs font-semibold text-[#f8fafc]">
                              Belum Ada Riwayat Transkrip Suara di Sesi Ini
                            </div>
                            <p className="text-xs text-[#94a3b8] leading-relaxed">
                              Setiap pembicaraan lisan Anda melalui{' '}
                              <span className="text-[#f8fafc] font-medium">
                                LiveVoiceBridge
                              </span>{' '}
                              (mikrofon live, kamera optik, atau tombol{' '}
                              <em>Transmit to Live</em>) akan otomatis tercatat di sini untuk Anda tinjau kembali.
                            </p>
                          </div>
                          <div className="flex items-center justify-center gap-2.5 flex-wrap pt-1">
                            <button
                              type="button"
                              onClick={() => setVoiceOpen(true)}
                              className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors inline-flex items-center gap-1.5"
                            >
                              <Radio className="w-3.5 h-3.5" />
                              <span>Buka Panel LiveVoiceBridge</span>
                            </button>
                            <button
                              type="button"
                              onClick={handleSimulateSpokenVoiceDiscussion}
                              className="px-3.5 py-1.5 rounded-lg bg-[#1a2234] hover:bg-[#222f46] text-emerald-300 border border-emerald-500/30 text-xs font-semibold transition-colors inline-flex items-center gap-1.5"
                            >
                              <Mic className="w-3.5 h-3.5 text-emerald-400" />
                              <span>Rekam Diskusi Lisan Pasar Sekarang</span>
                            </button>
                          </div>
                        </div>
                      )}

                    {displayedMessages.map((msg) => {
                      const isUser = msg.role === 'user';
                      const isVoiceMsg = isLiveVoiceTranscriptMessage(msg);
                      return (
                        <article
                          key={msg.id}
                          className={`flex flex-col ${
                            isUser ? 'items-end' : 'items-start'
                          }`}
                        >
                          {/* Sender & Model Badge Meta Line */}
                          <div className="flex items-center gap-2 text-[11px] text-[#94a3b8] mb-1.5 px-1 flex-wrap">
                            <span
                              className={`font-semibold ${
                                isUser ? 'text-[#f8fafc]' : 'text-blue-400'
                              }`}
                            >
                              {isUser ? 'Anda (Sir)' : 'J.A.R.V.I.S.'}
                            </span>

                            {isVoiceMsg && (
                              <span
                                data-testid="voice-transcript-message-badge"
                                className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/[0.12] text-emerald-400 border border-emerald-500/30 inline-flex items-center gap-1"
                              >
                                <Mic className="w-2.5 h-2.5" />
                                <span>
                                  {isUser
                                    ? 'Transkrip Lisan Anda'
                                    : 'Transkrip Suara Live'}
                                </span>
                              </span>
                            )}

                            {!isUser && msg.modelUsed && (
                              <>
                                <span aria-hidden="true">•</span>
                                <span className="font-mono text-[#64748b]">
                                  {msg.modelUsed}
                                </span>
                              </>
                            )}
                            <span aria-hidden="true">•</span>
                            <span className="font-mono tabular-nums text-[#64748b]">
                              {msg.timestamp}
                            </span>
                            {!isUser && (
                              <button
                                type="button"
                                onClick={() => handleSpeakMessage(msg)}
                                aria-label={
                                  speakingMsgId === msg.id
                                    ? 'Hentikan pembacaan suara J.A.R.V.I.S.'
                                    : 'Bacakan balasan J.A.R.V.I.S.'
                                }
                                title={`Bacakan dengan volume J.A.R.V.I.S. (${
                                  isJarvisMuted ? '0%' : `${jarvisVolume}%`
                                })`}
                                className={`ml-1 px-2 py-0.5 rounded-full text-[10px] font-medium border transition-colors inline-flex items-center gap-1 ${
                                  speakingMsgId === msg.id
                                    ? 'bg-emerald-500/[0.15] text-emerald-400 border-emerald-500/40'
                                    : 'bg-[#1a2234] text-[#94a3b8] hover:text-[#f8fafc] border-white/[0.08]'
                                }`}
                              >
                                <Volume2 className="w-3 h-3" />
                                <span>
                                  {speakingMsgId === msg.id ? 'Berbicara...' : 'Suara'}
                                </span>
                              </button>
                            )}
                          </div>

                          {/* Human-Crafted Chat Bubble */}
                          <div
                            className={`rounded-2xl px-4 py-3.5 space-y-2.5 ${
                              isUser
                                ? isVoiceMsg
                                  ? 'bg-[#1a2234] text-[#f8fafc] border border-emerald-500/30 rounded-tr-xs max-w-[82%]'
                                  : 'bg-[#1a2234] text-[#f8fafc] border border-blue-500/25 rounded-tr-xs max-w-[82%]'
                                : isVoiceMsg
                                ? 'bg-[#111827] border border-emerald-500/30 text-[#f8fafc] rounded-tl-xs max-w-[92%] shadow-sm'
                                : 'bg-[#111827] border border-white/[0.08] text-[#f8fafc] rounded-tl-xs max-w-[92%] shadow-sm'
                            }`}
                          >
                            {msg.snapshotDataUrl && (
                              <div className="pb-1">
                                <img
                                  src={msg.snapshotDataUrl}
                                  alt="Captured camera frame analyzed by J.A.R.V.I.S."
                                  referrerPolicy="no-referrer"
                                  className="w-48 h-32 object-cover rounded-lg border border-white/10"
                                />
                              </div>
                            )}

                            {isUser ? (
                              <div className="text-sm leading-[1.65] whitespace-pre-line">
                                {msg.text}
                              </div>
                            ) : (
                              <FormattedMarkdown text={msg.text} />
                            )}

                            {msg.notice && (
                              <p className="text-xs text-amber-300/90 pt-1">
                                {msg.notice}
                              </p>
                            )}

                            {!isUser &&
                              msg.citations &&
                              msg.citations.length > 0 && (
                                <div className="pt-2.5 border-t border-white/[0.08] flex items-center gap-2.5 flex-wrap text-xs text-[#94a3b8]">
                                  <span>Sumber:</span>
                                  {msg.citations.slice(0, 4).map((cite, cIdx) => (
                                    <a
                                      key={cIdx}
                                      href={cite.uri}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-blue-400 hover:underline inline-flex items-center gap-1"
                                    >
                                      <span className="truncate max-w-[200px]">
                                        {cite.title}
                                      </span>
                                      <ExternalLink className="w-3 h-3 shrink-0" />
                                    </a>
                                  ))}
                                </div>
                              )}
                          </div>
                        </article>
                      );
                    })}

                    {/* Real-Time Streaming Voice Captions from LiveVoiceBridge Directly Inside Chat */}
                    {(liveStreamingTurn.userText || liveStreamingTurn.modelText) && (
                      <div
                        data-testid="chat-live-streaming-transcript"
                        className="p-3.5 rounded-xl bg-[#111827] border border-emerald-500/40 space-y-2 animate-pulse"
                      >
                        <div className="flex items-center gap-2 text-[11px] font-mono text-emerald-400">
                          <Radio className="w-3.5 h-3.5" />
                          <span>LIVE VOICE TRANSCRIPTION STREAMING...</span>
                        </div>
                        {liveStreamingTurn.userText && (
                          <div className="text-xs text-slate-200">
                            <span className="font-semibold text-[#f8fafc] mr-1.5">
                              Anda (Lisan):
                            </span>
                            <span>&ldquo;{liveStreamingTurn.userText}&rdquo;</span>
                          </div>
                        )}
                        {liveStreamingTurn.modelText && (
                          <div className="text-xs text-emerald-300">
                            <span className="font-semibold text-blue-400 mr-1.5">
                              J.A.R.V.I.S. (Suara Live):
                            </span>
                            <span>&ldquo;{liveStreamingTurn.modelText}&rdquo;</span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Clean Starter Prompts Card when in a Fresh Chat (0 user messages yet) */}
                    {chatFilterMode === 'all' &&
                      userMessagesCount === 0 &&
                      !isGenerating && (
                        <div className="pt-2 space-y-2.5">
                          <div className="text-xs font-medium text-[#94a3b8] px-1">
                            Mulai percakapan baru dengan memilih topik cepat atau ketik langsung di bawah:
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {QUICK_PROMPTS.map((item, idx) => (
                              <button
                                key={idx}
                                type="button"
                                disabled={isGenerating}
                                onClick={() =>
                                  sendPromptToJarvis(item.prompt, item.suggestedMode)
                                }
                                className="text-left p-3.5 rounded-xl bg-[#111827] border border-white/[0.08] hover:bg-[#1a2234] hover:border-blue-500/40 transition-colors group disabled:opacity-50"
                              >
                                <div className="flex items-center justify-between text-xs gap-2">
                                  <span className="font-medium text-[#f8fafc] group-hover:text-blue-300 transition-colors">
                                    {item.label}
                                  </span>
                                  <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-[#1a2234] text-[#94a3b8] shrink-0">
                                    {item.suggestedMode === 'search'
                                      ? 'Search'
                                      : item.suggestedMode === 'thinking'
                                      ? 'Thinking'
                                      : 'Fast'}
                                  </span>
                                </div>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                    {isGenerating && (
                      <div className="flex flex-col items-start">
                        <div className="text-[11px] font-semibold text-blue-400 mb-1 px-1">
                          J.A.R.V.I.S. • Sedang menyusun respons...
                        </div>
                        <div className="rounded-2xl rounded-tl-xs bg-[#111827] border border-white/[0.08] px-4 py-3 text-xs text-blue-300 animate-pulse font-mono">
                          {mode === 'thinking'
                            ? 'J.A.R.V.I.S. sedang menganalisis strategi mendalam (ThinkingLevel.HIGH)...'
                            : mode === 'search'
                            ? 'J.A.R.V.I.S. sedang memindai data live TradingView + Google Search...'
                            : 'J.A.R.V.I.S. sedang menyusun jawaban cepat...'}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Unified Command Input Bar (Supports both "Kirim ke Chat" and "Transmit to Live") */}
                  <form
                    onSubmit={handleChatSubmit}
                    className="p-3.5 border-t border-white/[0.08] bg-[#111827] space-y-2"
                  >
                    {chatError && (
                      <p role="alert" className="text-xs text-rose-400 px-1">
                        {chatError}
                      </p>
                    )}

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                      {/* Left: Unified Target Selector ("Kirim ke Chat" vs "Transmit to Live") */}
                      <div
                        role="group"
                        aria-label="Target pengiriman pesan"
                        className="flex items-center gap-1 p-1 rounded-lg bg-[#0a0e17] border border-white/[0.08] shrink-0 self-start sm:self-auto"
                      >
                        <button
                          type="button"
                          onClick={() => setDispatchTarget('chat')}
                          className={`px-2.5 py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap inline-flex items-center gap-1 ${
                            dispatchTarget === 'chat'
                              ? 'bg-[#1a2234] text-[#f8fafc] font-semibold border border-white/[0.08]'
                              : 'text-[#94a3b8] hover:text-[#f8fafc]'
                          }`}
                        >
                          <MessageSquare className="w-3 h-3 text-blue-400" />
                          <span>Kirim ke Chat</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setDispatchTarget('live');
                            if (!voiceOpen) setVoiceOpen(true);
                          }}
                          className={`px-2.5 py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap inline-flex items-center gap-1 ${
                            dispatchTarget === 'live'
                              ? 'bg-[#1a2234] text-emerald-300 font-semibold border border-emerald-500/30'
                              : 'text-[#94a3b8] hover:text-[#f8fafc]'
                          }`}
                        >
                          <Radio className="w-3 h-3 text-emerald-400" />
                          <span>Transmit to Live</span>
                        </button>
                      </div>

                      {/* Center: Multiline-ready Command Input */}
                      <label htmlFor="jarvis-chat-input" className="sr-only">
                        Message J.A.R.V.I.S.
                      </label>
                      <textarea
                        id="jarvis-chat-input"
                        rows={1}
                        value={inputPrompt}
                        onChange={(e) => {
                          setInputPrompt(e.target.value);
                          if (chatError) setChatError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            submitUnifiedInput();
                          }
                        }}
                        placeholder="Ketik pesan atau instruksi suara untuk J.A.R.V.I.S. (Shift + Enter untuk baris baru)..."
                        className="flex-1 bg-[#1a2234] border border-white/[0.08] rounded-lg px-3.5 py-2.5 text-xs sm:text-sm text-[#f8fafc] placeholder:text-[#64748b] focus:outline-none focus:border-blue-500 resize-none leading-snug"
                      />

                      {/* Right: Submit Button with Hotkey Indicator */}
                      <button
                        type="submit"
                        disabled={isGenerating}
                        className="px-4 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-2 shadow-sm"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>
                          {dispatchTarget === 'live'
                            ? 'Transmit to Live'
                            : 'Kirim'}
                        </span>
                        <kbd className="hidden xl:inline-block px-1.5 py-0.5 text-[10px] font-mono bg-blue-700/80 text-blue-100 rounded border border-white/15">
                          Enter
                        </kbd>
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            </div>

            {/* Right 4 Columns: TradingView Live Pulse (8 IDX Tickers, Full Company Names, Tabular Pills) & Directives */}
            <aside className="lg:col-span-4 space-y-6">
              {/* TradingView Live Pulse Panel */}
              <section
                aria-label="IDX and Crypto Portfolio Summary"
                className="rounded-xl bg-[#111827] border border-white/[0.08] shadow-[0_4px_20px_-2px_rgba(0,0,0,0.4)] p-5 space-y-4"
              >
                <div className="flex items-center justify-between border-b border-white/[0.08] pb-3.5">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                      <h2 className="text-sm font-semibold text-[#f8fafc]">
                        TradingView Live Pulse
                      </h2>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-[#94a3b8] font-mono tabular-nums mt-1">
                      <span>IHSG {macro.ihsgPrice.toLocaleString('en-US')}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                          macro.ihsgChangePct >= 0
                            ? 'bg-emerald-500/[0.12] text-emerald-400'
                            : 'bg-rose-500/[0.12] text-rose-400'
                        }`}
                      >
                        {macro.ihsgChangePct >= 0 ? '+' : ''}
                        {macro.ihsgChangePct}%
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={syncLiveTradingView}
                      disabled={isSyncingTv}
                      aria-label="Sync live prices from TradingView"
                      className="p-1.5 rounded-lg text-[#94a3b8] hover:text-[#f8fafc] hover:bg-[#1a2234] transition-colors"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${
                          isSyncingTv ? 'animate-spin text-blue-400' : ''
                        }`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('markets')}
                      className="px-2.5 py-1.5 text-xs font-medium text-[#f8fafc] bg-[#1a2234] hover:bg-[#222f46] border border-white/[0.08] rounded-lg transition-colors whitespace-nowrap"
                    >
                      Full Radar
                    </button>
                  </div>
                </div>

                {/* 8 Emiten IDX — "Baris Gendut yang Rapih" (Full Unclipped Company Names & Tabular Pills) */}
                <div className="divide-y divide-white/[0.06]">
                  {idxAssets.map((asset) => {
                    const isUp = asset.change24hPct >= 0;
                    return (
                      <div
                        key={asset.id}
                        onClick={() => handleAskJarvisAboutAsset(asset)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleAskJarvisAboutAsset(asset);
                          }
                        }}
                        className="py-3 px-2.5 -mx-2.5 rounded-lg hover:bg-[#1a2234]/80 transition-colors cursor-pointer flex items-start justify-between gap-3 text-xs"
                      >
                        {/* Left Column: Bold Ticker + Full Multi-Tier Company Name (Zero Ellipsis Truncation) */}
                        <div className="flex-1 min-w-0 pr-1">
                          <div className="font-mono font-semibold text-[#f8fafc] tracking-tight">
                            {asset.tvSymbol}
                          </div>
                          <div className="text-[#94a3b8] text-[11px] leading-snug mt-0.5 break-words">
                            {asset.name}
                          </div>
                        </div>

                        {/* Right Column: Tabular Price + Soft Emerald/Rose Pill Badge */}
                        <div className="text-right font-mono tabular-nums shrink-0 flex flex-col items-end gap-1">
                          <div className="text-[#f8fafc] font-semibold">
                            {asset.currency === 'IDR'
                              ? formatIdr(asset.price)
                              : formatUsd(asset.price)}
                          </div>
                          <div
                            className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                              isUp
                                ? 'bg-emerald-500/[0.12] text-emerald-400'
                                : 'bg-rose-500/[0.12] text-rose-400'
                            }`}
                          >
                            {isUp ? (
                              <ArrowUpRight className="w-3 h-3" />
                            ) : (
                              <ArrowDownRight className="w-3 h-3" />
                            )}
                            <span>
                              {isUp ? '+' : ''}
                              {asset.change24hPct.toFixed(2)}%
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* TradingView Pulse Footer */}
                <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between gap-2">
                  <a
                    href="https://id.tradingview.com/markets/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-[#94a3b8] hover:text-[#f8fafc] inline-flex items-center gap-1.5 transition-colors"
                  >
                    <span>id.tradingview.com</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <button
                    type="button"
                    onClick={() => setActiveTab('calculator')}
                    className="px-3 py-1.5 text-xs font-semibold text-blue-400 hover:text-blue-300 bg-[#1a2234] hover:bg-[#222f46] border border-white/[0.08] rounded-lg transition-colors"
                  >
                    Open Lot Sizer
                  </button>
                </div>
              </section>

              {/* Executive Directives Queue Snapshot */}
              <section
                aria-label="Priority Executive Directives"
                className="rounded-xl bg-[#111827] border border-white/[0.08] shadow-[0_4px_20px_-2px_rgba(0,0,0,0.4)] p-5 space-y-4"
              >
                <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
                  <div>
                    <h2 className="text-sm font-semibold text-[#f8fafc]">
                      Executive Directives
                    </h2>
                    <p className="text-xs text-[#94a3b8] mt-0.5">
                      {directives.filter((d) => !d.completed).length} pending
                      actions
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('executive')}
                    className="px-2.5 py-1.5 text-xs font-medium text-[#f8fafc] bg-[#1a2234] hover:bg-[#222f46] border border-white/[0.08] rounded-lg transition-colors whitespace-nowrap"
                  >
                    Manage All
                  </button>
                </div>

                <div className="divide-y divide-white/[0.06]">
                  {directives.slice(0, 4).map((dir) => (
                    <div
                      key={dir.id}
                      className="py-2.5 flex items-start gap-2.5 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleDirective(dir.id)}
                        aria-label={`Toggle directive "${dir.title}"`}
                        className="mt-0.5 text-[#94a3b8] hover:text-blue-400 transition-colors shrink-0"
                      >
                        {dir.completed ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        ) : (
                          <Circle className="w-4 h-4" />
                        )}
                      </button>
                      <div className="flex-1 min-w-0">
                        <div
                          className={`font-medium leading-snug ${
                            dir.completed
                              ? 'line-through text-[#64748b]'
                              : 'text-[#f8fafc]'
                          }`}
                        >
                          {dir.title}
                        </div>
                        <div className="text-[#64748b] font-mono tabular-nums mt-1">
                          {dir.dueTime} • {dir.category.toUpperCase()}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </aside>
          </div>
        )}

        {activeTab === 'markets' && (
          <MarketTerminalView
            assets={assets}
            macro={macro}
            isSyncingTv={isSyncingTv}
            onSyncTradingView={syncLiveTradingView}
            onAddAsset={handleAddAsset}
            onAskJarvisAboutAsset={handleAskJarvisAboutAsset}
            onAskJarvisOutlook={handleSendSetupToJarvis}
          />
        )}

        {activeTab === 'calculator' && (
          <IdxLotCalculatorView
            assets={assets}
            onSendSetupToJarvis={handleSendSetupToJarvis}
          />
        )}

        {activeTab === 'executive' && (
          <ExecutiveSuiteView
            directives={directives}
            assets={assets}
            macro={macro}
            onToggleDirective={handleToggleDirective}
            onAddDirective={handleAddDirective}
            onDeleteDirective={handleDeleteDirective}
          />
        )}
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-white/[0.08] py-4 px-6 text-xs text-[#64748b] mt-auto bg-[#0a0e17]">
        <div className="mx-auto max-w-7xl flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span>
            J.A.R.V.I.S. Executive &amp; Market Intelligence · Live Data via
            TradingView Indonesia (id.tradingview.com/markets)
          </span>
          <span className="font-mono">
            Powered by Gemini 3.8 Live · Gemini 3.8 Flash · Gemini 4 Argon ·
            Gemini 3.1 Flash Lite
          </span>
        </div>
      </footer>
    </div>
  );
}
