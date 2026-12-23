import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTasteSnapshot,
  detectCountryFromTimezone,
  getTimeContext,
  SIGNAL_WEIGHTS,
  timeDecayMultiplier,
  type TasteEvent,
  type TrackSnapshotRecord,
} from './tasteProfile.ts';
import {
  ensureQueueUids,
  isRadioExpansionAllowed,
  reorderQueueState,
  resolvePlaybackOrigin,
} from '../utils/queueHelpers.ts';
import {
  greetingForBucket,
  normalizeCountry,
  selectDiverseTracks,
} from '../../server/personalizedHome.ts';
import type { Track } from '../types/music.ts';

function mkTrack(id: string, title = `Track ${id}`, artist = `Artist ${id}`): Track {
  return {
    videoId: id,
    title,
    artist,
    duration: 200,
    durationText: '3:20',
    cover: '',
    coverHD: '',
    isExplicit: false,
  };
}

describe('tasteProfile scoring & decay', () => {
  it('assigns exact retention weights (+5/+4/+2/+3/+2/-2)', () => {
    assert.equal(SIGNAL_WEIGHTS.favorite, 5);
    assert.equal(SIGNAL_WEIGHTS.playlist_add, 4);
    assert.equal(SIGNAL_WEIGHTS.complete_play, 2);
    assert.equal(SIGNAL_WEIGHTS.repeat_play, 3);
    assert.equal(SIGNAL_WEIGHTS.search_play, 2);
    assert.equal(SIGNAL_WEIGHTS.early_skip, -2);
  });

  it('decays signal strength properly by age', () => {
    const now = Date.UTC(2026, 5, 20, 12, 0, 0);
    assert.equal(timeDecayMultiplier(now - 2 * 86_400_000, now), 1.0);
    assert.equal(timeDecayMultiplier(now - 15 * 86_400_000, now), 0.55);
    assert.equal(timeDecayMultiplier(now - 45 * 86_400_000, now), 0.25);
  });

  it('detects context buckets and weekend flag', () => {
    assert.equal(getTimeContext(new Date(2026, 5, 17, 8, 30).getTime()).timeBucket, 'morning');
    assert.equal(getTimeContext(new Date(2026, 5, 17, 14, 0).getTime()).timeBucket, 'afternoon');
    assert.equal(getTimeContext(new Date(2026, 5, 17, 20, 0).getTime()).timeBucket, 'evening');
    assert.equal(getTimeContext(new Date(2026, 5, 17, 1, 0).getTime()).timeBucket, 'late_night');
    assert.equal(getTimeContext(new Date(2026, 5, 20, 15, 0).getTime()).isWeekend, true);
  });

  it('maps timezones to country codes accurately', () => {
    assert.equal(detectCountryFromTimezone('America/Lima'), 'PE');
    assert.equal(detectCountryFromTimezone('America/Mexico_City'), 'MX');
    assert.equal(detectCountryFromTimezone('America/Argentina/Buenos_Aires'), 'AR');
    assert.equal(detectCountryFromTimezone('America/Bogota'), 'CO');
    assert.equal(detectCountryFromTimezone('America/Santiago'), 'CL');
    assert.equal(detectCountryFromTimezone('Europe/Madrid'), 'ES');
    assert.equal(detectCountryFromTimezone('Asia/Tokyo'), 'JP');
    assert.equal(detectCountryFromTimezone('Asia/Seoul'), 'KR');
  });

  it('ranks favorites higher than single plays and excludes early-skipped tracks', () => {
    const now = Date.UTC(2026, 5, 20, 15, 0, 0);
    const tFav = mkTrack('vidFav00001', 'Fav Song', 'Fav Artist');
    const tPlay = mkTrack('vidPlay0001', 'Played Song', 'Other Artist');
    const tSkip = mkTrack('vidSkip0001', 'Skipped Song', 'Skip Artist');

    const tracks: Record<string, TrackSnapshotRecord> = {
      vidfav00001: { track: tFav, plays: 1, lastTs: now, skipCount: 0 },
      vidplay0001: { track: tPlay, plays: 1, lastTs: now, skipCount: 0 },
      vidskip0001: { track: tSkip, plays: 0, lastTs: now, skipCount: 1 },
    };

    const events: TasteEvent[] = [
      { kind: 'favorite', trackKey: 'vidfav00001', videoId: tFav.videoId, title: tFav.title, artist: tFav.artist, ts: now - 1000, timeBucket: 'afternoon', isWeekend: true },
      { kind: 'complete_play', trackKey: 'vidplay0001', videoId: tPlay.videoId, title: tPlay.title, artist: tPlay.artist, ts: now - 1000, timeBucket: 'afternoon', isWeekend: true },
      { kind: 'early_skip', trackKey: 'vidskip0001', videoId: tSkip.videoId, title: tSkip.title, artist: tSkip.artist, ts: now - 1000, timeBucket: 'afternoon', isWeekend: true },
    ];

    const snap = computeTasteSnapshot(
      { events, tracks, recentSearches: ['fav'], favorites: [tFav], preferredGenres: [], country: 'PE' },
      now
    );

    assert.equal(snap.topTracks7d[0]?.videoId, tFav.videoId);
    assert.ok(snap.skippedIds.includes(tSkip.videoId));
    assert.ok(!snap.topTracksAll.some((t) => t.videoId === tSkip.videoId));
  });
});

describe('queueHelpers contextual radio & UID reordering', () => {
  it('allows radio expansion for ALL origins EXCEPT album', () => {
    assert.equal(isRadioExpansionAllowed('home'), true);
    assert.equal(isRadioExpansionAllowed('search'), true);
    assert.equal(isRadioExpansionAllowed('playlist'), true);
    assert.equal(isRadioExpansionAllowed('mix'), true);
    assert.equal(isRadioExpansionAllowed('artist'), true);
    assert.equal(isRadioExpansionAllowed('library'), true);
    assert.equal(isRadioExpansionAllowed('recent'), true);
    assert.equal(isRadioExpansionAllowed('album'), false);
    assert.equal(resolvePlaybackOrigin(false), 'playlist');
    assert.equal(resolvePlaybackOrigin(true), 'search');
    assert.equal(resolvePlaybackOrigin('album'), 'album');
  });

  it('reorders queue by unique queueUid and keeps current track pointer accurate', () => {
    const raw = [
      mkTrack('aaaaaaaaaaa', 'One'),
      mkTrack('bbbbbbbbbbb', 'Two'),
      mkTrack('ccccccccccc', 'Three'),
      mkTrack('ddddddddddd', 'Four'),
      mkTrack('eeeeeeeeeee', 'Five'),
    ];
    const q = ensureQueueUids(raw);
    const active = q[0];
    // Move item #5 (index 4) to position #2 (index 1)
    const reordered = [q[0], q[4], q[1], q[2], q[3]];
    const res = reorderQueueState(reordered, active, 0);

    assert.equal(res.currentIndex, 0);
    assert.equal(res.queue[res.currentIndex + 1]?.videoId, 'eeeeeeeeeee');
  });
});

describe('server/personalizedHome helpers', () => {
  it('caps tracks per artist and filters skippedIds', () => {
    const items = [
      mkTrack('11111111111', 'Song 1', 'SameArtist'),
      mkTrack('22222222222', 'Song 2', 'SameArtist'),
      mkTrack('33333333333', 'Song 3', 'SameArtist'),
      mkTrack('44444444444', 'Song 4', 'SkippedArtist'),
      mkTrack('55555555555', 'Song 5', 'OtherArtist'),
    ];
    const picked = selectDiverseTracks(items, 5, {
      skippedIds: new Set(['44444444444']),
      maxPerArtist: 2,
    });

    assert.equal(picked.length, 3);
    assert.ok(!picked.some((t) => t.videoId === '33333333333'));
    assert.ok(!picked.some((t) => t.videoId === '44444444444'));
  });

  it('normalizes supported countries and greetings', () => {
    assert.equal(normalizeCountry('pe'), 'PE');
    assert.equal(normalizeCountry('INVALID'), null);
    assert.equal(greetingForBucket('morning'), 'Buenos días');
    assert.equal(greetingForBucket('afternoon'), 'Buenas tardes');
    assert.equal(greetingForBucket('evening'), 'Buenas noches');
  });
});
