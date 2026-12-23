import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import zlib from 'node:zlib';
import { LyricsCircuitBreaker } from './circuitBreaker.ts';
import { RateLimitError } from './http.ts';
import {
  cleanTitlePreserveVersion,
  detectCjk,
  evaluateCandidate,
  extractVersionTags,
  levenshteinSimilarity,
} from './matcher.ts';
import {
  decryptKrcBase64,
  decryptQrcHex,
  parseKrc,
  parseLrc,
  parseLrcx,
  parseQrc,
  parseTtml,
  parseVttOrSrt,
  parseWsy,
  parseYrc,
} from './parsers.ts';
import { ALL_LYRICS_PROVIDERS } from './providers/index.ts';
import type { LyricsContext } from './types.ts';

function encryptKrcForTest(plain: string): string {
  const key = Buffer.from([
    0x40, 0x47, 0x61, 0x77, 0x5e, 0x32, 0x74, 0x47,
    0x51, 0x36, 0x31, 0x2d, 0xce, 0xd2, 0x6e, 0x69,
  ]);
  const deflated = zlib.deflateSync(Buffer.from(plain, 'utf8'));
  const xored = Buffer.allocUnsafe(deflated.length);
  for (let i = 0; i < deflated.length; i += 1) {
    xored[i] = deflated[i] ^ key[i % key.length];
  }
  const out = Buffer.concat([Buffer.from('krc1', 'ascii'), xored]);
  return out.toString('base64');
}

function encryptQrcHexForTest(plain: string): string {
  const key = Buffer.from('!@#)(*$%123ZXC!@!@#)(NHL', 'ascii');
  const deflated = zlib.deflateSync(Buffer.from(plain, 'utf8'));
  const padLen = (8 - (deflated.length % 8)) % 8;
  const padded = padLen > 0 ? Buffer.concat([deflated, Buffer.alloc(padLen, 0)]) : deflated;
  const cipher = crypto.createCipheriv('des-ede3-ecb', key, null);
  cipher.setAutoPadding(false);
  const enc = Buffer.concat([cipher.update(padded), cipher.final()]);
  return enc.toString('hex');
}

describe('lyrics multi-format parsers', () => {
  it('parses QRC XML and decrypts Triple DES + zlib payload', () => {
    const raw =
      '<Lyric_1 LyricContent="[1000,1500]Hel(1000,300)lo (1300,400)world(1700,600)"/>';
    const parsed = parseQrc(raw);
    assert.equal(parsed.hasWordTimings, true);
    assert.equal(parsed.lines.length, 1);
    assert.equal(parsed.lines[0].words?.length, 3);
    assert.equal(parsed.lines[0].words?.[0].text, 'Hel');
    assert.equal(parsed.lines[0].words?.[0].endsWithSpace, false);

    const encHex = encryptQrcHexForTest(raw);
    const decrypted = decryptQrcHex(encHex);
    assert.ok(decrypted?.includes('LyricContent'));
  });

  it('parses YRC word timings and skips JSON metadata rows', () => {
    const raw = '{"t":0,"c":[{"tx":"Artist"}]}\n[2000,1800](2000,400,0)Shine (2400,600,0)bright';
    const parsed = parseYrc(raw);
    assert.equal(parsed.hasWordTimings, true);
    assert.equal(parsed.lines.length, 1);
    assert.equal(parsed.lines[0].text, 'Shine bright');
    assert.equal(parsed.lines[0].words?.[1].startMs, 2400);
  });

  it('decrypts KuGou KRC base64 (XOR + zlib) and parses word offsets', () => {
    const raw = '[5000,2000]<0,400,0>Good <400,500,0>night';
    const b64 = encryptKrcForTest(raw);
    const decrypted = decryptKrcBase64(b64);
    assert.equal(decrypted, raw);

    const parsed = parseKrc(raw);
    assert.equal(parsed.hasWordTimings, true);
    assert.equal(parsed.lines[0].words?.[0].startMs, 5000);
    assert.equal(parsed.lines[0].words?.[1].startMs, 5400);
  });

  it('parses PetitLyrics WSY XML', () => {
    const xml =
      '<wsy><line><word><starttime>1000</starttime><endtime>1400</endtime><wordstring>Night </wordstring></word><word><starttime>1400</starttime><endtime>1900</endtime><wordstring>dancer</wordstring></word></line></wsy>';
    const parsed = parseWsy(xml);
    assert.equal(parsed.hasWordTimings, true);
    assert.equal(parsed.lines[0].text, 'Night dancer');
  });

  it('keeps standard LRC strictly in line mode without fake word timings', () => {
    const lrc = '[00:10.00]First line\n[00:15.50]Second line';
    const lines = parseLrc(lrc);
    assert.equal(lines.length, 2);
    assert.equal(lines[0].lineMode, 'line');
    assert.equal(lines[0].words, undefined);

    const lrcxFallback = parseLrcx(lrc);
    assert.equal(lrcxFallback.hasWordTimings, false);
  });

  it('parses WebVTT captions strictly as line mode', () => {
    const vtt = 'WEBVTT\n\n00:00:04.000 --> 00:00:07.500\nHola mundo\n\n00:00:08.000 --> 00:00:10.000\n[Music]';
    const lines = parseVttOrSrt(vtt);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].text, 'Hola mundo');
    assert.equal(lines[0].lineMode, 'line');
  });

  it('preserves independent x-bg timestamps in TTML', () => {
    const xml =
      '<tt><body><div><p begin="75.386s" end="83.862s" ttm:agent="v1"><span begin="75.386s" end="78.966s">Smile</span><span ttm:role="x-bg"><span begin="81.034s" end="83.862s">(Ooh)</span></span></p></div></body></tt>';
    const parsed = parseTtml(xml);
    assert.equal(parsed.hasWordTimings, true);
    assert.equal(parsed.lines[0].words?.[0].startMs, 75386);
    assert.equal(parsed.lines[0].bgWords?.[0].startMs, 81034);
  });
});

describe('matcher, version preservation, scoring, and circuit breaker', () => {
  it('cleans noise while preserving Remix, Acoustic, Live, Sped Up, Slowed', () => {
    assert.equal(
      cleanTitlePreserveVersion('SI NO ES CONTIGO (REMIX) (Official Audio)'),
      'SI NO ES CONTIGO (REMIX)'
    );
    assert.equal(
      cleanTitlePreserveVersion('Song Name (Acoustic) [prod. XYZ]'),
      'Song Name (Acoustic)'
    );
    assert.equal(
      cleanTitlePreserveVersion('Track (Sped Up) (Visualizer)'),
      'Track (Sped Up)'
    );
    assert.deepEqual(extractVersionTags('Track (Slowed + Reverb)'), ['slowed']);
  });

  it('detects CJK characters accurately', () => {
    assert.equal(detectCjk('imase Night Dancer'), false);
    assert.equal(detectCjk('米津玄師 Lemon'), true);
    assert.equal(detectCjk('NIGHT DANCER 踊り子'), true);
  });

  it('computes Levenshtein similarity accurately', () => {
    assert.equal(levenshteinSimilarity('Blinding Lights', 'blinding lights'), 1);
    assert.ok(levenshteinSimilarity('Blinding Lights', 'Blinding Light') > 0.9);
    assert.ok(levenshteinSimilarity('Blinding Lights', 'Completely Different') < 0.4);
  });

  it('awards +25 bonus for word+duet+x-bg over plain word and rejects instrumental', () => {
    const ctx: LyricsContext = {
      artist: 'Lady Gaga',
      title: 'Die With A Smile',
      durationSec: 251,
      cleanArtist: 'Lady Gaga',
      cleanTitle: 'Die With A Smile',
      versionTags: [],
      hasCjk: false,
      key: 'lady gaga|die with a smile|',
    };
    const provider = ALL_LYRICS_PROVIDERS[0];

    const plainWord = evaluateCandidate(
      ctx,
      {
        mode: 'word',
        granularity: 'word',
        matchedTitle: 'Die With A Smile',
        matchedArtist: 'Lady Gaga',
        matchedDurationSec: 251,
        lines: [
          { time: 1, startMs: 1000, text: 'Line 1', lineMode: 'word', words: [{ text: 'Line', startMs: 1000, endMs: 1500, startTime: 1, endTime: 1.5, endsWithSpace: true }] },
          { time: 2, startMs: 2000, text: 'Line 2', lineMode: 'word', words: [{ text: 'Line', startMs: 2000, endMs: 2500, startTime: 2, endTime: 2.5, endsWithSpace: true }] },
          { time: 3, startMs: 3000, text: 'Line 3', lineMode: 'word', words: [{ text: 'Line', startMs: 3000, endMs: 3500, startTime: 3, endTime: 3.5, endsWithSpace: true }] },
        ],
      },
      provider,
      120
    );

    const duetBgWord = evaluateCandidate(
      ctx,
      {
        mode: 'word',
        granularity: 'word',
        matchedTitle: 'Die With A Smile',
        matchedArtist: 'Lady Gaga',
        matchedDurationSec: 251,
        lines: [
          {
            time: 1,
            startMs: 1000,
            text: 'Line 1',
            agent: 'v1',
            lineMode: 'word',
            words: [{ text: 'Line', startMs: 1000, endMs: 1500, startTime: 1, endTime: 1.5, endsWithSpace: true }],
            bgText: '(Ooh)',
            bgWords: [{ text: '(Ooh)', startMs: 1600, endMs: 2000, startTime: 1.6, endTime: 2, isBackground: true }],
          },
          { time: 2, startMs: 2500, text: 'Line 2', agent: 'v2', lineMode: 'word', words: [{ text: 'Line', startMs: 2500, endMs: 3000, startTime: 2.5, endTime: 3, endsWithSpace: true }] },
          { time: 3, startMs: 3500, text: 'Line 3', agent: 'v1', lineMode: 'word', words: [{ text: 'Line', startMs: 3500, endMs: 4000, startTime: 3.5, endTime: 4, endsWithSpace: true }] },
        ],
      },
      provider,
      120
    );

    assert.ok(plainWord && duetBgWord);
    assert.equal(duetBgWord.score - plainWord.score, 25);

    const instrumental = evaluateCandidate(
      ctx,
      {
        mode: 'line',
        granularity: 'line',
        matchedTitle: 'Die With A Smile (Instrumental)',
        matchedArtist: 'Lady Gaga',
        matchedDurationSec: 251,
        lines: [
          { time: 1, startMs: 1000, text: 'a', lineMode: 'line' },
          { time: 2, startMs: 2000, text: 'b', lineMode: 'line' },
          { time: 3, startMs: 3000, text: 'c', lineMode: 'line' },
        ],
      },
      provider,
      80
    );
    assert.equal(instrumental, null);
  });

  it('enforces 429 Retry-After cap and exponential backoff on circuit breaker', () => {
    const cb = new LyricsCircuitBreaker();
    const t0 = 1_000_000;

    cb.recordFailure('test-a', new Error('timeout'), 4000, t0);
    assert.equal(cb.isAvailable('test-a', t0 + 1000), true); // 1st failure does not trip yet

    cb.recordFailure('test-a', new Error('timeout'), 4000, t0);
    assert.equal(cb.isAvailable('test-a', t0 + 10_000), false); // 2nd failure -> 30s backoff
    assert.equal(cb.isAvailable('test-a', t0 + 31_000), true);

    cb.recordFailure('test-429', new RateLimitError(9999), 500, t0);
    assert.equal(cb.getCooldownRemainingSec('test-429', t0), 3600); // capped at 1 hour
  });

  it('registers all 31 base + 3 optional = 34 unique providers', () => {
    const ids = new Set(ALL_LYRICS_PROVIDERS.map((p) => p.id));
    assert.equal(ALL_LYRICS_PROVIDERS.length, 34);
    assert.equal(ids.size, 34);
    const base = ALL_LYRICS_PROVIDERS.filter((p) => !p.optional);
    const optional = ALL_LYRICS_PROVIDERS.filter((p) => p.optional);
    assert.equal(base.length, 31);
    assert.equal(optional.length, 3);
  });
});
