import test from 'node:test';
import assert from 'node:assert/strict';
import {
  upscaleArtwork,
  parseDurationSec,
  formatDuration,
  parseLrc,
  cleanTitleForLyrics,
  getText,
  isValidVideoId,
  isPlaylistLikeId,
} from './helpers.ts';
import { TTLCache } from './cache.ts';

test('upscaleArtwork converts Google and Apple artwork URLs to HD square sizes', () => {
  const yt = 'https://lh3.googleusercontent.com/abc123=w120-h120-l90-rj';
  assert.equal(upscaleArtwork(yt, 544), 'https://lh3.googleusercontent.com/abc123=w544-h544-l90-rj');
  assert.equal(upscaleArtwork(yt, 1200), 'https://lh3.googleusercontent.com/abc123=w1200-h1200-l90-rj');

  const ytS = 'https://yt3.ggpht.com/xyz=s96-c-k-c0x00ffffff-no-rj';
  assert.equal(upscaleArtwork(ytS, 544), 'https://yt3.ggpht.com/xyz=w544-h544-l90-rj');

  const mz = 'https://is1-ssl.mzstatic.com/image/thumb/Music/100x100bb.jpg';
  assert.equal(upscaleArtwork(mz, 544), 'https://is1-ssl.mzstatic.com/image/thumb/Music/600x600bb.jpg');
  assert.equal(upscaleArtwork(mz, 1200), 'https://is1-ssl.mzstatic.com/image/thumb/Music/1000x1000bb.jpg');

  assert.equal(upscaleArtwork('javascript:alert(1)', 544), '');
});

test('parseDurationSec and formatDuration parse InnerTube formats', () => {
  assert.equal(parseDurationSec('3:42'), 222);
  assert.equal(parseDurationSec('1:02:05'), 3725);
  assert.equal(parseDurationSec({ seconds: 195 }), 195);
  assert.equal(parseDurationSec({ text: '2:10' }), 130);
  assert.equal(formatDuration(222), '3:42');
  assert.equal(formatDuration(3725), '1:02:05');
});

test('parseLrc handles mm:ss.xx, mm:ss.xxx, and multiple timestamps per line', () => {
  const sample = [
    '[00:12.50]First line',
    '[00:25.125][01:05.00]Chorus line',
    '[00:40.00]Verse two',
  ].join('\n');
  const parsed = parseLrc(sample);
  assert.equal(parsed.length, 4);
  assert.equal(parsed[0].time, 12.5);
  assert.equal(parsed[0].text, 'First line');
  assert.equal(parsed[1].time, 25.125);
  assert.equal(parsed[1].text, 'Chorus line');
  assert.equal(parsed[2].time, 40);
  assert.equal(parsed[3].time, 65);
  assert.equal(parsed[3].text, 'Chorus line');
});

test('cleanTitleForLyrics strips video/audio/feat noise', () => {
  assert.equal(cleanTitleForLyrics('Tití Me Preguntó (Official Video)'), 'Tití Me Preguntó');
  assert.equal(cleanTitleForLyrics('Blinding Lights [Official Audio]'), 'Blinding Lights');
  assert.equal(cleanTitleForLyrics('Song (feat. Artist) (Remastered 2024)'), 'Song');
});

test('getText safely unwraps runs and simpleText', () => {
  assert.equal(getText('hello'), 'hello');
  assert.equal(getText({ text: 'world' }), 'world');
  assert.equal(getText({ runs: [{ text: 'a' }, { text: ' b' }] }), 'a b');
  assert.equal(getText({ simpleText: 'simple' }), 'simple');
  assert.equal(getText(null), '');
});

test('isValidVideoId checks strict 11-character YouTube ID pattern', () => {
  assert.equal(isValidVideoId('dQw4w9WgXcQ'), true);
  assert.equal(isValidVideoId('abc_123-XYZ'), true);
  assert.equal(isValidVideoId('short'), false);
  assert.equal(isValidVideoId('toolongvideoid123'), false);
  assert.equal(isValidVideoId('../etc/passwd'), false);
  assert.equal(isValidVideoId(''), false);
});

test('isPlaylistLikeId detects playlist and radio prefixes accurately', () => {
  assert.equal(isPlaylistLikeId('OLAK5uy_abcd'), true);
  assert.equal(isPlaylistLikeId('VLPL12345'), true);
  assert.equal(isPlaylistLikeId('PL123456'), true);
  assert.equal(isPlaylistLikeId('RDCLAK5uy_xyz'), true);
  assert.equal(isPlaylistLikeId('RDAMPLxyz'), true);
  assert.equal(isPlaylistLikeId('MPREb_album123'), false);
  assert.equal(isPlaylistLikeId('itunes_12345'), false);
});

test('TTLCache stores, returns, and expires entries', async () => {
  const cache = new TTLCache<string>(2);
  cache.set('k1', 'v1', 50);
  cache.set('k2', 'v2', 500);
  assert.equal(cache.get('k1'), 'v1');
  cache.set('k3', 'v3', 500); // evicts k1
  assert.equal(cache.get('k1'), undefined);
  assert.equal(cache.get('k2'), 'v2');
  assert.equal(cache.get('k3'), 'v3');

  cache.set('exp', 'gone', 15);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(cache.get('exp'), undefined);
});

import { parseTtml, parseTtmlTime, parseTtmlTimeMs } from './helpers.ts';

test('parseTtmlTime and parseTtmlTimeMs handle hh:mm:ss.xxx, mm:ss.xx, s, and ms suffixes', () => {
  assert.equal(parseTtmlTimeMs('00:01:02.500'), 62500);
  assert.equal(parseTtmlTimeMs('01:23.45'), 83450);
  assert.equal(parseTtmlTimeMs('12.34s'), 12340);
  assert.equal(parseTtmlTimeMs('1500ms'), 1500);
  assert.equal(parseTtmlTimeMs('invalid'), -1);
  assert.equal(parseTtmlTime('00:01:02.500'), 62.5);
  assert.equal(parseTtmlTime('1500ms'), 1.5);
});

test('parseTtml extracts strict word ms timings, duet agent, isolated x-bg backing vocals, and translations', () => {
  const xml = `
    <tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" xmlns:itunes="http://apple.com/itunes/ttml-extension">
      <head>
        <metadata>
          <iTunesMetadata>
            <translations>
              <translation xml:lang="es">
                <text for="L1">Corre como una avalancha</text>
              </translation>
            </translations>
          </iTunesMetadata>
        </metadata>
      </head>
      <body>
        <div>
          <p begin="00:00:10.000" end="00:00:14.000" ttm:agent="v1" itunes:key="L1">
            <span begin="00:00:10.000" end="00:00:11.000">Rush</span>
            <span begin="00:00:11.000" end="00:00:12.500">away</span>
            <span ttm:role="x-bg"><span begin="00:00:12.600" end="00:00:13.800">(Yeah-ah)</span></span>
          </p>
          <p begin="00:00:14.500" end="00:00:17.000" ttm:agent="v2">
            <span begin="00:00:14.500" end="00:00:16.000">Slamming &amp; fading</span>
            <span ttm:role="x-bg" begin="16.2s" end="16.9s">(oh)</span>
          </p>
          <p begin="00:00:18.000" end="00:00:20.000">
            <span begin="00:00:19.000" end="00:00:19.500">Out</span>
            <span begin="00:00:18.100" end="00:00:18.800">of-order</span>
          </p>
        </div>
      </body>
    </tt>
  `;
  const parsed = parseTtml(xml);
  assert.equal(parsed.hasWordTimings, true);
  assert.equal(parsed.lines.length, 3);
  assert.equal(parsed.lines[0].agent, 'v1');
  assert.equal(parsed.lines[0].lineMode, 'word');
  assert.equal(parsed.lines[0].words?.length, 2);
  assert.equal(parsed.lines[0].words?.[0].startMs, 10000);
  assert.equal(parsed.lines[0].words?.[1].endMs, 12500);
  assert.equal(parsed.lines[0].bgText, '(Yeah-ah)');
  assert.equal(parsed.lines[0].bgWords?.[0].startMs, 12600);
  assert.equal(parsed.lines[0].bgWords?.[0].endMs, 13800);
  assert.equal(parsed.lines[0].bgWords?.[0].isBackground, true);
  assert.equal(parsed.lines[0].translation, 'Corre como una avalancha');

  assert.equal(parsed.lines[1].agent, 'v2');
  assert.equal(parsed.lines[1].text, 'Slamming & fading');
  assert.equal(parsed.lines[1].bgWords?.[0].startMs, 16200);
  assert.equal(parsed.lines[1].bgWords?.[0].endMs, 16900);

  // Corrupt out-of-order line degrades cleanly to mode 'line'
  assert.equal(parsed.lines[2].lineMode, 'line');
  assert.equal(parsed.lines[2].words, undefined);
});

test('parseLrc leaves standard lines in line mode and parses enhanced word tags strictly', () => {
  const plain = '[00:10.00]Si no es contigo, amor';
  const plainParsed = parseLrc(plain);
  assert.equal(plainParsed.length, 1);
  assert.equal(plainParsed[0].lineMode, 'line');
  assert.equal(plainParsed[0].startMs, 10000);
  assert.equal(plainParsed[0].words, undefined);

  const enhanced = '[00:10.00]<00:10.00>Hello <00:10.50>world <00:11.20>now';
  const parsed = parseLrc(enhanced);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].text, 'Hello world now');
  assert.equal(parsed[0].lineMode, 'word');
  assert.equal(parsed[0].words?.length, 3);
  assert.equal(parsed[0].words?.[0].startMs, 10000);
  assert.equal(parsed[0].words?.[0].endMs, 10500);
  assert.equal(parsed[0].words?.[1].text, 'world');
});

import { splitParentheticalBgVocal } from './helpers.ts';

test('splitParentheticalBgVocal separates ad-libs and ignores metadata tags', () => {
  assert.deepEqual(splitParentheticalBgVocal('No sé qué hacer (Yeah-ah)'), {
    mainText: 'No sé qué hacer',
    bgText: '(Yeah-ah)',
  });
  assert.deepEqual(splitParentheticalBgVocal('(Oh-oh)'), {
    mainText: '',
    bgText: '(Oh-oh)',
  });
  assert.deepEqual(splitParentheticalBgVocal('Song (feat. Artist)'), {
    mainText: 'Song (feat. Artist)',
  });
  assert.deepEqual(splitParentheticalBgVocal('Just a normal line'), {
    mainText: 'Just a normal line',
  });
});

test('parseLrc splits parenthetical ad-libs into estimated bgVocals with zero fake word timings', () => {
  const sample = [
    '[00:10.00]Dime si quieres bailar (Yeah-ah)',
    '[00:14.00](Tra, tra)',
  ].join('\n');
  const parsed = parseLrc(sample);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].text, 'Dime si quieres bailar');
  assert.equal(parsed[0].bgText, '(Yeah-ah)');
  assert.equal(parsed[0].bgVocals?.text, '(Yeah-ah)');
  assert.equal(parsed[0].bgVocals?.isEstimated, true);
  assert.equal(parsed[0].bgVocals?.startMs, 10000);
  assert.equal(parsed[0].bgVocals?.words, undefined);
  assert.equal(parsed[0].words, undefined);

  assert.equal(parsed[1].text, '');
  assert.equal(parsed[1].bgVocals?.text, '(Tra, tra)');
  assert.equal(parsed[1].bgVocals?.isEstimated, true);
});

test('parseTtml populates real bgVocals with independent startMs/endMs and isEstimated=false', () => {
  const xml = `
    <tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata">
      <body><div>
        <p begin="00:00:05.000" end="00:00:10.000">
          <span begin="00:00:05.000" end="00:00:07.000">Hola</span>
          <span ttm:role="x-bg" begin="00:00:07.500" end="00:00:09.200">
            <span begin="00:00:07.500" end="00:00:08.300">(oh</span>
            <span begin="00:00:08.300" end="00:00:09.200">yeah)</span>
          </span>
        </p>
      </div></body>
    </tt>
  `;
  const parsed = parseTtml(xml);
  assert.equal(parsed.lines.length, 1);
  assert.equal(parsed.lines[0].bgVocals?.isEstimated, false);
  assert.equal(parsed.lines[0].bgVocals?.startMs, 7500);
  assert.equal(parsed.lines[0].bgVocals?.endMs, 9200);
  assert.equal(parsed.lines[0].bgVocals?.words?.length, 2);
});

import { validateImageProxyUrl } from './helpers.ts';

test('validateImageProxyUrl allows only HTTPS allowlisted artwork hosts and blocks SSRF targets', () => {
  assert.equal(validateImageProxyUrl('https://lh3.googleusercontent.com/abc=w544-h544-l90-rj').ok, true);
  assert.equal(validateImageProxyUrl('https://yt3.ggpht.com/xyz=s544-c-k-no').ok, true);
  assert.equal(validateImageProxyUrl('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg').ok, true);
  assert.equal(validateImageProxyUrl('https://is1-ssl.mzstatic.com/image/thumb/Music/600x600bb.jpg').ok, true);

  // Reject unsafe schemes, private hosts, IPs, credentials, non-443 ports, and unknown domains
  assert.equal(validateImageProxyUrl('http://lh3.googleusercontent.com/abc').ok, false);
  assert.equal(validateImageProxyUrl('https://localhost/a.png').ok, false);
  assert.equal(validateImageProxyUrl('https://127.0.0.1/a.png').ok, false);
  assert.equal(validateImageProxyUrl('https://169.254.169.254/latest/meta-data').ok, false);
  assert.equal(validateImageProxyUrl('https://[::1]/a.png').ok, false);
  assert.equal(validateImageProxyUrl('https://lh3.googleusercontent.com:8080/a.png').ok, false);
  assert.equal(validateImageProxyUrl('https://user:pass@lh3.googleusercontent.com/a.png').ok, false);
  assert.equal(validateImageProxyUrl('https://evil.com/x.jpg').ok, false);
  assert.equal(validateImageProxyUrl('https://notmzstatic.com/x.jpg').ok, false);
  assert.equal(validateImageProxyUrl('').ok, false);
});
