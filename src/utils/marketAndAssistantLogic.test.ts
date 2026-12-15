import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getIdxTickSize,
  snapToIdxTick,
  calculateIdxPosition,
  filterMarketAssets,
  calculateWatchlistSummary,
  filterAndSortDirectives,
  float32ToInt16Base64,
  int16Base64ToFloat32,
  formatTvRecommendation,
  formatVolumeCompact,
  stripDataUrlPrefix,
  deriveConversationTitle,
  sortConversationThreads,
  isValidFirestoreDocId,
  sanitizeFirestoreDocId,
  clampJarvisVolume,
  computeEffectiveAudioGain,
  buildIhsg7DaySentimentSeries,
  isLiveVoiceTranscriptMessage,
  filterVoiceTranscriptMessages,
  formatVoiceTranscriptHistoryForExport,
  INITIAL_MACRO_SNAPSHOT,
  INITIAL_MARKET_ASSETS,
  INITIAL_DIRECTIVES,
} from './marketAndAssistantLogic';

test('IDX tick size rules match official BEI fraksi harga tiers', () => {
  assert.equal(getIdxTickSize(150), 1);
  assert.equal(getIdxTickSize(350), 2);
  assert.equal(getIdxTickSize(1250), 5);
  assert.equal(getIdxTickSize(3400), 10);
  assert.equal(getIdxTickSize(5175), 25);

  assert.equal(snapToIdxTick(5162), 5150);
  assert.equal(snapToIdxTick(5163), 5175);
});

test('TradingView recommendation score and compact volume formatters work accurately', () => {
  assert.equal(formatTvRecommendation(0.65), 'Strong Buy');
  assert.equal(formatTvRecommendation(0.22), 'Buy');
  assert.equal(formatTvRecommendation(0.0), 'Neutral');
  assert.equal(formatTvRecommendation(-0.25), 'Sell');
  assert.equal(formatTvRecommendation(-0.6), 'Strong Sell');

  assert.equal(formatVolumeCompact(286_928_500, 'idx'), '286.93M sh');
  assert.equal(formatVolumeCompact(5_648_855_300, 'idx'), '5.65B sh');
  assert.equal(formatVolumeCompact(14_960.84, 'crypto'), '15.0K');
});

test('calculateIdxPosition computes accurate 100-share lots at live BBCA price (Rp 5,175)', () => {
  const result = calculateIdxPosition({
    accountCapitalIdr: 100_000_000, // Rp 100M
    riskPercent: 1.5, // Rp 1.5M max risk
    entryPriceIdr: 5175,
    stopLossPriceIdr: 5000, // Rp 175 risk/share -> Rp 17,500 risk/lot
    targetPriceIdr: 5700, // Rp 525 reward/share (3.0 R:R)
  });

  assert.equal(result.valid, true);
  assert.equal(result.maxRiskIdr, 1_500_000);
  assert.equal(result.riskPerShareIdr, 175);
  assert.equal(result.recommendedLots, 85); // floor(1,500,000 / 17,500) = 85 lots
  assert.equal(result.totalShares, 8500);
  assert.equal(result.grossPositionValueIdr, 43_987_500);
  assert.equal(result.rewardToRiskRatio, 3);
  assert.ok(result.netProfitAtTargetIdr > 4_000_000);
});

test('calculateIdxPosition rejects invalid stop-loss and target inputs', () => {
  const invalidStop = calculateIdxPosition({
    accountCapitalIdr: 50_000_000,
    riskPercent: 2,
    entryPriceIdr: 5175,
    stopLossPriceIdr: 5250,
    targetPriceIdr: 5600,
  });
  assert.equal(invalidStop.valid, false);
  assert.ok(invalidStop.error?.includes('strictly below'));
});

test('filterMarketAssets and calculateWatchlistSummary reflect live TradingView BBCA ~5,175 range', () => {
  const idxOnly = filterMarketAssets(INITIAL_MARKET_ASSETS, 'idx', '');
  assert.equal(idxOnly.length, 9);

  const bcaSearch = filterMarketAssets(INITIAL_MARKET_ASSETS, 'all', 'bbca');
  assert.equal(bcaSearch.length, 1);
  assert.equal(bcaSearch[0].symbol, 'BBCA.JK');
  assert.ok(bcaSearch[0].price >= 4500 && bcaSearch[0].price <= 6000);

  const summary = calculateWatchlistSummary(INITIAL_MARKET_ASSETS, 17943);
  assert.ok(summary.totalPortfolioIdr > 100_000_000);
  assert.equal(summary.advancers + summary.decliners, INITIAL_MARKET_ASSETS.length);
});

test('filterAndSortDirectives places uncompleted high-priority items first', () => {
  const sorted = filterAndSortDirectives(INITIAL_DIRECTIVES, 'all');
  assert.equal(sorted[0].completed, false);
  assert.equal(sorted[0].priority, 'high');
  assert.equal(sorted[sorted.length - 1].completed, true);
});

test('PCM audio base64 roundtrip and camera JPEG data URL stripping work accurately', () => {
  const input = new Float32Array([0, 0.5, -0.5, 0.99, -0.99]);
  const b64 = float32ToInt16Base64(input);
  const decoded = int16Base64ToFloat32(b64);
  assert.equal(decoded.length, input.length);
  for (let i = 0; i < input.length; i++) {
    assert.ok(Math.abs(decoded[i] - input[i]) < 0.001);
  }

  assert.equal(
    stripDataUrlPrefix('data:image/jpeg;base64,/9j/4AAQSkZJRg=='),
    '/9j/4AAQSkZJRg=='
  );
  assert.equal(stripDataUrlPrefix('/9j/4AAQSkZJRg=='), '/9j/4AAQSkZJRg==');
});

test('Conversation history helpers derive titles, sort pinned threads, and validate Firestore doc IDs', () => {
  assert.equal(deriveConversationTitle(''), 'Percakapan Baru J.A.R.V.I.S.');
  assert.equal(deriveConversationTitle('Analisa BBCA Rp 5,175'), 'Analisa BBCA Rp 5,175');

  assert.equal(isValidFirestoreDocId('conv-123_abc'), true);
  assert.equal(isValidFirestoreDocId('invalid/id with spaces'), false);
  assert.equal(sanitizeFirestoreDocId('chat #1 / test!'), 'chat-1-test');

  const sorted = sortConversationThreads([
    {
      id: 'c1',
      title: 'Older Unpinned',
      lastMessagePreview: 'a',
      mode: 'search',
      messageCount: 2,
      pinned: false,
      createdAtMs: 1000,
      updatedAtMs: 1000,
      messages: [],
    },
    {
      id: 'c2',
      title: 'Pinned Thread',
      lastMessagePreview: 'b',
      mode: 'thinking',
      messageCount: 4,
      pinned: true,
      createdAtMs: 500,
      updatedAtMs: 800,
      messages: [],
    },
    {
      id: 'c3',
      title: 'Newer Unpinned',
      lastMessagePreview: 'c',
      mode: 'fast',
      messageCount: 1,
      pinned: false,
      createdAtMs: 2000,
      updatedAtMs: 2000,
      messages: [],
    },
  ]);

  assert.equal(sorted[0].id, 'c2');
  assert.equal(sorted[1].id, 'c3');
  assert.equal(sorted[2].id, 'c1');
});

test('J.A.R.V.I.S. volume control clamps percentages and computes linear audio gain', () => {
  assert.equal(clampJarvisVolume(85), 85);
  assert.equal(clampJarvisVolume(-20), 0);
  assert.equal(clampJarvisVolume(140), 100);
  assert.equal(clampJarvisVolume(NaN), 80);

  assert.equal(computeEffectiveAudioGain(75, false), 0.75);
  assert.equal(computeEffectiveAudioGain(75, true), 0);
  assert.equal(computeEffectiveAudioGain(0, false), 0);
  assert.equal(computeEffectiveAudioGain(100, false), 1);
});

test('buildIhsg7DaySentimentSeries generates 7 chronological daily trajectory points anchored to live IHSG', () => {
  const fixedDate = new Date('2026-10-24T08:00:00Z');
  const series = buildIhsg7DaySentimentSeries(
    INITIAL_MACRO_SNAPSHOT,
    INITIAL_MARKET_ASSETS,
    fixedDate
  );

  assert.equal(series.points.length, 7);
  assert.equal(series.points[6].dayLabel, 'Hari Ini');
  assert.equal(series.points[6].ihsgClose, INITIAL_MACRO_SNAPSHOT.ihsgPrice);
  assert.ok(series.currentSentiment >= 15 && series.currentSentiment <= 95);
  assert.equal(series.currentSentiment, series.points[6].sentimentScore);
});

test('filterVoiceTranscriptMessages and formatVoiceTranscriptHistoryForExport isolate and format LiveVoiceBridge turns', () => {
  const sampleMessages = [
    {
      id: 'welcome-1',
      role: 'model' as const,
      text: 'Selamat datang kembali, Sir.',
      timestamp: '09:00:00 WIB',
      sequence: 1,
      mode: 'search' as const,
    },
    {
      id: 'live-100',
      role: 'user' as const,
      text: 'J.A.R.V.I.S., bagaimana kondisi likuiditas saham BBCA dan BBRI pagi ini?',
      timestamp: '09:05:10 WIB',
      sequence: 2,
      mode: 'live' as const,
      modelUsed: 'gemini-3.8-live (Voice + Camera Bridge)',
    },
    {
      id: 'live-101',
      role: 'model' as const,
      text: 'Baik Sir, BBCA berada di area support Rp 5.175 dengan akumulasi institusi bersih.',
      timestamp: '09:05:14 WIB',
      sequence: 3,
      mode: 'live' as const,
      modelUsed: 'gemini-3.8-live (Voice + Camera Bridge)',
    },
  ];

  assert.equal(isLiveVoiceTranscriptMessage(sampleMessages[0]), false);
  assert.equal(isLiveVoiceTranscriptMessage(sampleMessages[1]), true);

  const filtered = filterVoiceTranscriptMessages(sampleMessages);
  assert.equal(filtered.length, 2);
  assert.equal(filtered[0].id, 'live-100');
  assert.equal(filtered[1].id, 'live-101');

  const formatted = formatVoiceTranscriptHistoryForExport(
    sampleMessages,
    'Evaluasi Perbankan IDX'
  );
  assert.ok(formatted.includes('Evaluasi Perbankan IDX'));
  assert.ok(formatted.includes('ANDA (LISAN)'));
  assert.ok(formatted.includes('J.A.R.V.I.S. (SUARA LIVE)'));
  assert.ok(formatted.includes('BBCA berada di area support Rp 5.175'));
});




