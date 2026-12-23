import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanVideoTitleAndArtist,
  isAlreadyStudioSong,
  isGarbageVideoTrack,
  isStudioCandidateMatch,
  normalizeMatchKey,
} from './trackNormalizer.ts';
import { isValidDeezerPicture } from './mediaDiscovery.ts';
import type { NormalizedTrack } from './helpers.ts';

const baseStudioTrack: NormalizedTrack = {
  videoId: 'abc123def45',
  title: 'Tití Me Preguntó',
  artist: 'Bad Bunny',
  artistId: 'UC_badbunny',
  album: 'Un Verano Sin Ti',
  albumId: 'MPREb_12345',
  duration: 243,
  durationText: '4:03',
  cover: 'https://lh3.googleusercontent.com/sample=w544-h544-l90-rj',
  coverHD: 'https://lh3.googleusercontent.com/sample=w1200-h1200-l90-rj',
  isExplicit: true,
  isAtv: true,
};

test('isGarbageVideoTrack rejects short/long clips, karaoke, reactions, and live videos unless allowed', () => {
  assert.equal(isGarbageVideoTrack({ title: 'Short teaser', duration: 28 }), true);
  assert.equal(isGarbageVideoTrack({ title: '1 Hour Chill Study Mix', duration: 3600 }), true);
  assert.equal(isGarbageVideoTrack({ title: 'Song Name Karaoke Version', duration: 210 }), true);
  assert.equal(isGarbageVideoTrack({ title: 'Reaction to new hit', duration: 210 }), true);
  assert.equal(isGarbageVideoTrack({ title: 'Blinding Lights (Live at SNL)', duration: 220 }), true);
  assert.equal(isGarbageVideoTrack({ title: 'Blinding Lights (Live at SNL)', duration: 220 }, true), false);
  assert.equal(isGarbageVideoTrack({ title: 'Blinding Lights', duration: 200 }), false);
});

test('cleanVideoTitleAndArtist strips Official Video noise and splits Artist - Title', () => {
  assert.deepEqual(
    cleanVideoTitleAndArtist('Bad Bunny - Tití Me Preguntó (Official Video)', 'Bad BunnyVEVO'),
    { cleanTitle: 'Tití Me Preguntó', cleanArtist: 'Bad Bunny' }
  );
  assert.deepEqual(
    cleanVideoTitleAndArtist('Blinding Lights [Official Music Video] (4K)', 'The Weeknd - Topic'),
    { cleanTitle: 'Blinding Lights', cleanArtist: 'The Weeknd' }
  );
  assert.deepEqual(
    cleanVideoTitleAndArtist('Karol G - Provenza (Video Oficial)', 'Artista desconocido'),
    { cleanTitle: 'Provenza', cleanArtist: 'Karol G' }
  );
});

test('isAlreadyStudioSong accurately distinguishes ATV studio tracks from OMV/UGC videos', () => {
  assert.equal(isAlreadyStudioSong(baseStudioTrack), true);
  assert.equal(isAlreadyStudioSong({ ...baseStudioTrack, isAtv: false }), false);
  assert.equal(isAlreadyStudioSong({ ...baseStudioTrack, album: undefined }), false);
  assert.equal(
    isAlreadyStudioSong({ ...baseStudioTrack, cover: 'https://i.ytimg.com/vi/abc123def45/hqdefault.jpg' }),
    false
  );
  assert.equal(
    isAlreadyStudioSong({ ...baseStudioTrack, title: 'Tití Me Preguntó (Official Video)' }),
    false
  );
});

test('isStudioCandidateMatch and normalizeMatchKey handle accents and feat clauses', () => {
  assert.equal(normalizeMatchKey('Tití Me Preguntó (feat. Someone)'), 'titi me pregunto');
  assert.equal(
    isStudioCandidateMatch('Bad Bunny', 'Titi Me Pregunto', 'Bad Bunny', 'Tití Me Preguntó'),
    true
  );
  assert.equal(
    isStudioCandidateMatch('The Weeknd', 'Blinding Lights', 'Coldplay', 'Yellow'),
    false
  );
});

test('isValidDeezerPicture rejects blank silhouette placeholders', () => {
  assert.equal(
    isValidDeezerPicture('https://cdn-images.dzcdn.net/images/artist/9b8f3c4e2a1d/1000x1000-000000-80-0-0.jpg'),
    true
  );
  assert.equal(
    isValidDeezerPicture('https://cdn-images.dzcdn.net/images/artist//500x500-000000-80-0-0.jpg'),
    false
  );
  assert.equal(isValidDeezerPicture(''), false);
});
