import test from 'node:test';
import assert from 'node:assert/strict';
import type { Track } from '../types/music';
import {
  buildCollageCovers,
  collectPlaylistArtists,
  formatPlaylistDuration,
  getTrackArtists,
} from './musicHelpers';

function makeTrack(overrides: Partial<Track>): Track {
  return {
    videoId: 'abcdefghijk',
    title: 'Track',
    artist: 'Artist',
    duration: 200,
    durationText: '3:20',
    cover: 'https://img.example.com/1.jpg',
    coverHD: 'https://img.example.com/1-hd.jpg',
    isExplicit: false,
    ...overrides,
  };
}

test('formatPlaylistDuration formats under 60 min with seconds and >= 60 min with hours', () => {
  const shortList = [
    makeTrack({ duration: 120 }),
    makeTrack({ duration: 185 }),
  ];
  assert.equal(formatPlaylistDuration(shortList), '2 canciones · 5 min 5 s');

  const single = [makeTrack({ duration: 45 })];
  assert.equal(formatPlaylistDuration(single), '1 canción · 45 s');

  const longList = Array.from({ length: 28 }, (_, i) =>
    makeTrack({ videoId: `id00000000${i}`.slice(0, 11), duration: 200 })
  );
  assert.equal(formatPlaylistDuration(longList), '28 canciones · 1 h 33 min');
});

test('getTrackArtists preserves structured artists[] and splits legacy artist strings cleanly', () => {
  const structured = makeTrack({
    artist: 'Cris MJ, Kali Uchis, Jhayco',
    artists: [
      { name: 'Cris MJ', browseId: 'UC1' },
      { name: 'Kali Uchis', browseId: 'UC2' },
      { name: 'Jhayco', browseId: 'UC3' },
    ],
  });
  assert.deepEqual(getTrackArtists(structured), [
    { name: 'Cris MJ', browseId: 'UC1' },
    { name: 'Kali Uchis', browseId: 'UC2' },
    { name: 'Jhayco', browseId: 'UC3' },
  ]);

  const legacy = makeTrack({
    artist: 'Bad Bunny & Feid feat. Mora',
    artistId: 'UC_BAD',
    artists: undefined,
  });
  assert.deepEqual(getTrackArtists(legacy), [
    { name: 'Bad Bunny', browseId: 'UC_BAD' },
    { name: 'Feid' },
    { name: 'Mora' },
  ]);
});

test('collectPlaylistArtists deduplicates and sorts by frequency with max cap', () => {
  const tracks = [
    makeTrack({
      artists: [
        { name: 'Bad Bunny', browseId: 'UC_BB' },
        { name: 'Feid', browseId: 'UC_F' },
      ],
    }),
    makeTrack({
      artists: [{ name: 'Bad Bunny' }],
    }),
    makeTrack({
      artists: [{ name: 'Karol G', browseId: 'UC_KG' }],
    }),
  ];
  const out = collectPlaylistArtists(tracks, 12);
  assert.equal(out.length, 3);
  assert.equal(out[0].name, 'Bad Bunny');
  assert.equal(out[0].count, 2);
  assert.equal(out[0].browseId, 'UC_BB');
});

test('buildCollageCovers deduplicates strictly by unique cover URL', () => {
  const tracks = [
    makeTrack({ cover: 'https://img.example.com/a.jpg', albumId: 'A1' }),
    makeTrack({ cover: 'https://img.example.com/a.jpg', albumId: 'A2' }),
    makeTrack({ cover: 'https://img.example.com/b.jpg' }),
    makeTrack({ cover: 'https://img.example.com/c.jpg' }),
    makeTrack({ cover: 'https://img.example.com/d.jpg' }),
    makeTrack({ cover: 'https://img.example.com/e.jpg' }),
  ];
  assert.deepEqual(buildCollageCovers(tracks), [
    'https://img.example.com/a.jpg',
    'https://img.example.com/b.jpg',
    'https://img.example.com/c.jpg',
    'https://img.example.com/d.jpg',
  ]);
});
