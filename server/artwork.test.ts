import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PROVIDER_ORDER,
  MotionCircuitBreaker,
  isAlbumMatch,
  isAllowedMediaUrl,
  normalizeMatchText,
  parseProviderOrder,
} from './artwork.ts';

test('normalizeMatchText strips accents, remix/noise parens, feat, and punctuation', () => {
  assert.equal(normalizeMatchText('Mañana Será Bonito (Explicit)'), 'manana sera bonito');
  assert.equal(normalizeMatchText('Blinding Lights [Official Audio]'), 'blinding lights');
  assert.equal(normalizeMatchText('Tití Me Preguntó (feat. Someone) - Single'), 'titi me pregunto');
});

test('isAlbumMatch accepts exact/accent variants and rejects Deluxe/Remix/Live/Karaoke mismatches', () => {
  assert.equal(isAlbumMatch('Bad Bunny', 'Un Verano Sin Ti', 'Bad Bunny', 'Un Verano Sin Ti'), true);
  assert.equal(isAlbumMatch('KAROL G', 'Manana Sera Bonito', 'KAROL G', 'Mañana Será Bonito'), true);
  assert.equal(isAlbumMatch('The Weeknd', 'After Hours', 'The Weeknd', 'After Hours (Deluxe)'), false);
  assert.equal(isAlbumMatch('The Weeknd', 'After Hours', 'The Weeknd', 'After Hours (Remix)'), false);
  assert.equal(isAlbumMatch('The Weeknd', 'After Hours', 'The Weeknd', 'After Hours (Live)'), false);
  assert.equal(isAlbumMatch('The Weeknd', 'After Hours', 'The Weeknd', 'After Hours Karaoke'), false);
  assert.equal(isAlbumMatch('Bad Bunny', 'After Hours', 'The Weeknd', 'After Hours'), false);
});

test('parseProviderOrder validates, deduplicates, and falls back to recommended order', () => {
  assert.deepEqual(parseProviderOrder('m8tec,spotify,apple,boidu'), ['m8tec', 'spotify', 'apple', 'boidu']);
  assert.deepEqual(parseProviderOrder('spotify, invalid, spotify, apple'), ['spotify', 'apple']);
  assert.deepEqual(parseProviderOrder(''), DEFAULT_PROVIDER_ORDER);
  assert.deepEqual(parseProviderOrder(undefined), DEFAULT_PROVIDER_ORDER);
});

test('isAllowedMediaUrl accepts public http/https URLs and blocks loopback/private/non-http schemes', () => {
  assert.equal(
    isAllowedMediaUrl('https://mvod.itunes.apple.com/itunes-assets/test.m3u8'),
    'https://mvod.itunes.apple.com/itunes-assets/test.m3u8'
  );
  assert.equal(isAllowedMediaUrl('http://localhost:3000/test.mp4'), null);
  assert.equal(isAllowedMediaUrl('http://127.0.0.1/test.mp4'), null);
  assert.equal(isAllowedMediaUrl('http://192.168.1.10/test.mp4'), null);
  assert.equal(isAllowedMediaUrl('http://10.0.0.1/test.mp4'), null);
  assert.equal(isAllowedMediaUrl('http://172.16.0.1/test.mp4'), null);
  assert.equal(isAllowedMediaUrl('javascript:alert(1)'), null);
  assert.equal(isAllowedMediaUrl('data:video/mp4;base64,AAAA'), null);
});

test('MotionCircuitBreaker opens immediately on 429 honoring Retry-After and after 2 consecutive failures', () => {
  const cb = new MotionCircuitBreaker();
  const t0 = 1_000_000;

  assert.equal(cb.isOpen('boidu', t0), false);
  cb.recordFailure('boidu', 429, '30', t0);
  assert.equal(cb.isOpen('boidu', t0 + 10_000), true);
  assert.equal(cb.isOpen('boidu', t0 + 30_001), false);

  // Two consecutive 5xx/timeouts trigger 3-minute cooldown
  cb.recordFailure('m8tec', 503, null, t0);
  assert.equal(cb.isOpen('m8tec', t0 + 1000), false);
  cb.recordFailure('m8tec', 504, null, t0 + 1000);
  assert.equal(cb.isOpen('m8tec', t0 + 60_000), true);
  assert.equal(cb.isOpen('m8tec', t0 + 1000 + 3 * 60 * 1000 + 1), false);

  // Success resets failure counter
  cb.recordFailure('spotify', 500, null, t0);
  cb.recordSuccess('spotify');
  cb.recordFailure('spotify', 500, null, t0 + 500);
  assert.equal(cb.isOpen('spotify', t0 + 1000), false);
});
