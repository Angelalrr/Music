import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatDuration,
  formatRemaining,
  shufflePreserveCurrent,
  findActiveLyricIndex,
  buildCollageCovers,
  validateLibraryImport,
  isValidYoutubeVideoId,
  resolveCollectionRoute,
  shouldShowInterludeDots,
} from './musicHelpers';

test('formatDuration handles seconds, minutes, and hours', () => {
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(9), '0:09');
  assert.equal(formatDuration(185), '3:05');
  assert.equal(formatDuration(3661), '1:01:01');
  assert.equal(formatDuration(-5), '0:00');
});

test('formatRemaining returns negative remaining time', () => {
  assert.equal(formatRemaining(45, 180), '-2:15');
  assert.equal(formatRemaining(200, 180), '-0:00');
});

test('shufflePreserveCurrent keeps current track at index 0 and retains all elements', () => {
  const arr = ['a', 'b', 'c', 'd', 'e'];
  const result = shufflePreserveCurrent(arr, 2, () => 0.42);
  assert.equal(result[0], 'c');
  assert.equal(result.length, arr.length);
  assert.deepEqual([...result].sort(), [...arr].sort());
});

test('findActiveLyricIndex selects latest timestamp <= currentTime + lead', () => {
  const lines = [
    { time: 0, text: 'Intro' },
    { time: 10, text: 'Line 1' },
    { time: 20, text: 'Line 2' },
    { time: 30, text: 'Line 3' },
  ];
  assert.equal(findActiveLyricIndex(lines, 5), 0);
  assert.equal(findActiveLyricIndex(lines, 10), 1);
  assert.equal(findActiveLyricIndex(lines, 24.5), 2);
  assert.equal(findActiveLyricIndex(lines, 99), 3);
  assert.equal(findActiveLyricIndex([], 10), -1);
});

test('buildCollageCovers collects up to 4 unique album covers', () => {
  const mk = (id: string, alb: string, cover: string) => ({
    videoId: id,
    title: id,
    artist: 'A',
    albumId: alb,
    duration: 120,
    durationText: '2:00',
    cover,
    coverHD: cover,
    isExplicit: false,
  });
  const covers = buildCollageCovers([
    mk('1', 'alb1', 'c1'),
    mk('2', 'alb1', 'c1'),
    mk('3', 'alb2', 'c2'),
    mk('4', 'alb3', 'c3'),
    mk('5', 'alb4', 'c4'),
    mk('6', 'alb5', 'c5'),
  ]);
  assert.deepEqual(covers, ['c1', 'c2', 'c3', 'c4']);
});

test('validateLibraryImport filters invalid entries cleanly', () => {
  const imported = validateLibraryImport({
    favorites: [
      { videoId: 'abc123', title: 'Song', artist: 'Artist', duration: 100, durationText: '1:40', cover: '', coverHD: '', isExplicit: false },
      { invalid: true },
    ],
    userPlaylists: [
      { id: 'p1', name: 'Mix', description: '', createdAt: 1, tracks: [] },
      { id: 123 },
    ],
  });
  assert.equal(imported?.favorites?.length, 1);
  assert.equal(imported?.userPlaylists?.length, 1);
  assert.equal(validateLibraryImport(null), null);
});

import { getWordVisualState, findActiveLyricIndexMs, groupWordsIntoClusters } from './musicHelpers';

test('getWordVisualState guarantees 0% white before startMs, smooth sweep during word, and 100% after endMs', () => {
  // Pre state: exact 0
  assert.deepEqual(getWordVisualState(900, 1000, 2000), { state: 0 });
  assert.deepEqual(getWordVisualState(1000, 1000, 2000), { state: 0 });

  // Active state right after startMs -> fadeEnd is ~0% (never pre-painted white)
  const nearStart = getWordVisualState(1001, 1000, 2000);
  assert.equal(nearStart.state, 1);
  if (nearStart.state === 1) {
    assert.ok(nearStart.fadeEnd < 0.2);
    assert.ok(nearStart.solidEnd < 0);
  }

  // Active state halfway -> p = 0.5
  const mid = getWordVisualState(1500, 1000, 2000);
  assert.equal(mid.state, 1);
  if (mid.state === 1) {
    assert.equal(mid.p, 0.5);
    assert.equal(mid.solidEnd, 42);
    assert.equal(mid.fadeEnd, 58);
    assert.ok(Math.abs(mid.liftPx - -1.8) < 0.01);
  }

  // Active state right before endMs -> solidEnd approaches 100%
  const nearEnd = getWordVisualState(1999, 1000, 2000);
  assert.equal(nearEnd.state, 1);
  if (nearEnd.state === 1) {
    assert.ok(nearEnd.solidEnd > 99.8);
  }

  // Done state
  assert.deepEqual(getWordVisualState(2000, 1000, 2000), { state: 2 });
  assert.deepEqual(getWordVisualState(2500, 1000, 2000), { state: 2 });
});

test('findActiveLyricIndexMs picks latest line <= nowMs + leadMs', () => {
  const lines = [{ startMs: 0 }, { startMs: 3500 }, { startMs: 9200 }];
  assert.equal(findActiveLyricIndexMs(lines, 1000), 0);
  assert.equal(findActiveLyricIndexMs(lines, 3500), 1);
  assert.equal(findActiveLyricIndexMs(lines, 9150, 80), 2);
  assert.equal(findActiveLyricIndexMs([], 1000), -1);
});

test('groupWordsIntoClusters keeps multi-syllable words glued without splitting', () => {
  const clusters = groupWordsIntoClusters([
    { text: 'say', endsWithSpace: true },
    { text: 'good', endsWithSpace: false },
    { text: 'bye', endsWithSpace: false },
  ]);
  assert.equal(clusters.length, 2);
  assert.equal(clusters[0].items.length, 1);
  assert.equal(clusters[0].hasTrailingSpace, true);
  assert.equal(clusters[1].items.length, 2);
  assert.equal(clusters[1].hasTrailingSpace, false);
});

test('isValidYoutubeVideoId requires exactly 11 safe characters', () => {
  assert.equal(isValidYoutubeVideoId('fJ9rUzIMcZQ'), true);
  assert.equal(isValidYoutubeVideoId('short12'), false);
  assert.equal(isValidYoutubeVideoId(''), false);
  assert.equal(isValidYoutubeVideoId(null), false);
});

test('resolveCollectionRoute routes prefixes correctly and forwards album metadata', () => {
  assert.deepEqual(
    resolveCollectionRoute('MPREb_xyz123', 'album', { title: 'Test', artist: 'Singer' }),
    { name: 'album', id: 'MPREb_xyz123', title: 'Test', artist: 'Singer' }
  );
  assert.deepEqual(resolveCollectionRoute('OLAK5uy_abc', 'album'), {
    name: 'remote-playlist',
    id: 'OLAK5uy_abc',
  });
  assert.deepEqual(resolveCollectionRoute('VLPL999', 'album'), {
    name: 'remote-playlist',
    id: 'VLPL999',
  });
  assert.deepEqual(resolveCollectionRoute('PL12345', 'playlist'), {
    name: 'remote-playlist',
    id: 'PL12345',
  });
  assert.deepEqual(resolveCollectionRoute('RDCLAK5uy_foo', 'album'), {
    name: 'remote-playlist',
    id: 'RDCLAK5uy_foo',
  });
  assert.deepEqual(resolveCollectionRoute('UC_artist99', 'album'), {
    name: 'artist',
    id: 'UC_artist99',
  });
});

test('shouldShowInterludeDots triggers only on gaps >= 6 seconds', () => {
  assert.equal(shouldShowInterludeDots(0, 5.9, 6), false);
  assert.equal(shouldShowInterludeDots(0, 6, 6), true);
  assert.equal(shouldShowInterludeDots(20, 32, 6), true);
});

import { splitParentheticalBgVocal, splitTrailingParentheticalWords } from './musicHelpers';

test('splitParentheticalBgVocal handles trailing and standalone ad-libs safely', () => {
  assert.deepEqual(splitParentheticalBgVocal('Sin ti (oh-oh)'), {
    mainText: 'Sin ti',
    bgText: '(oh-oh)',
  });
  assert.deepEqual(splitParentheticalBgVocal('(Yeah-ah)'), {
    mainText: '',
    bgText: '(Yeah-ah)',
  });
  assert.deepEqual(splitParentheticalBgVocal('Track (feat. Guest)'), {
    mainText: 'Track (feat. Guest)',
  });
});

test('splitTrailingParentheticalWords preserves real word timestamps cleanly', () => {
  const words = [
    { text: 'Call', startMs: 1000, endMs: 1400, endsWithSpace: true },
    { text: 'me', startMs: 1400, endMs: 1700, endsWithSpace: true },
    { text: '(yeah,', startMs: 1800, endMs: 2200, endsWithSpace: true },
    { text: 'ah)', startMs: 2200, endMs: 2600, endsWithSpace: false },
  ];
  const res = splitTrailingParentheticalWords(words);
  assert.equal(res.mainWords.length, 2);
  assert.equal(res.bgWords.length, 2);
  assert.equal(res.bgWords[0].startMs, 1800);
  assert.equal(res.bgWords[1].endMs, 2600);
});

import {
  getLyricsFocusIndex,
  computeFadeVolume,
  formatSleepCountdown,
  filterRadioDuplicates,
} from './musicHelpers';

test('getLyricsFocusIndex clamps intro index to 0 so first line stays unblurred', () => {
  assert.equal(getLyricsFocusIndex(-1), 0);
  assert.equal(getLyricsFocusIndex(0), 0);
  assert.equal(getLyricsFocusIndex(3), 3);
});

test('computeFadeVolume smoothly interpolates and clamps endpoints', () => {
  assert.equal(computeFadeVolume(0, 80, 0, 1000), 0);
  assert.equal(computeFadeVolume(0, 80, 500, 1000), 40);
  assert.equal(computeFadeVolume(0, 80, 1000, 1000), 80);
  assert.equal(computeFadeVolume(0, 80, 1500, 1000), 80);
  // Smoothstep cubic easing at t=0.25 => 0.15625 => round(80 * (1 - 0.15625)) = 68
  assert.equal(computeFadeVolume(80, 0, 250, 1000), 68);
});

test('formatSleepCountdown formats mm:ss, h:mm:ss, and clamps 0', () => {
  assert.equal(formatSleepCountdown(899000), '14:59');
  assert.equal(formatSleepCountdown(3605000), '1:00:05');
  assert.equal(formatSleepCountdown(0), '00:00');
  assert.equal(formatSleepCountdown(-5000), '00:00');
});

test('filterRadioDuplicates excludes existing queue items and recent played history', () => {
  const mk = (videoId: string) => ({
    videoId,
    title: videoId,
    artist: 'Artist',
    duration: 180,
    durationText: '3:00',
    cover: '',
    coverHD: '',
    isExplicit: false,
  });
  const candidates = [mk('a'), mk('b'), mk('c'), mk('d')];
  const filtered = filterRadioDuplicates(candidates, new Set(['a']), ['b']);
  assert.deepEqual(filtered.map((t) => t.videoId), ['c', 'd']);
});
