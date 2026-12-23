import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isH264Level,
  isRectVisibleInViewport,
  pickMax720pLevelIndex,
  selectMotionCandidates,
  shouldSkipMotionForNetwork,
  type MotionArtworkApiResponse,
} from './motionArtworkHelpers';

const sampleData: MotionArtworkApiResponse = {
  ok: true,
  provider: 'boidu',
  squareMp4: 'https://cdn.example.com/sq.mp4',
  squareHls: 'https://cdn.example.com/sq.m3u8',
  verticalMp4: 'https://cdn.example.com/vert.mp4',
  verticalHls: 'https://cdn.example.com/vert.m3u8',
  canvasMp4: 'https://cdn.example.com/canvas.mp4',
  candidates: [
    { provider: 'boidu', format: 'squareMp4', url: 'https://cdn.example.com/sq.mp4', isHls: false },
    { provider: 'boidu', format: 'squareHls', url: 'https://cdn.example.com/sq.m3u8', isHls: true },
    { provider: 'boidu', format: 'verticalMp4', url: 'https://cdn.example.com/vert.mp4', isHls: false },
    { provider: 'boidu', format: 'verticalHls', url: 'https://cdn.example.com/vert.m3u8', isHls: true },
    { provider: 'spotify', format: 'canvasMp4', url: 'https://cdn.example.com/canvas.mp4', isHls: false },
  ],
  latencyMs: 120,
  cached: false,
};

test('selectMotionCandidates enforces strict 1:1 on square containers in auto mode unless allowVerticalInSquare is enabled', () => {
  const strictSquare = selectMotionCandidates(sampleData, {
    aspect: 'square',
    aspectMode: 'auto',
    aspectOrder: ['3:4', '9:16', '1:1'],
    allowVerticalInSquare: false,
    qualityMode: 'max',
  });
  assert.deepEqual(
    strictSquare.map((c) => c.format),
    ['squareMp4', 'squareHls']
  );

  const saverSquare = selectMotionCandidates(sampleData, {
    aspect: 'square',
    aspectMode: 'auto',
    aspectOrder: ['3:4', '9:16', '1:1'],
    allowVerticalInSquare: false,
    qualityMode: 'saver',
  });
  assert.deepEqual(
    saverSquare.map((c) => c.format),
    ['squareHls', 'squareMp4']
  );

  const relaxedSquare = selectMotionCandidates(sampleData, {
    aspect: 'square',
    aspectMode: 'auto',
    aspectOrder: ['3:4', '9:16', '1:1'],
    allowVerticalInSquare: true,
    qualityMode: 'max',
  });
  assert.deepEqual(
    relaxedSquare.map((c) => c.format),
    ['squareMp4', 'squareHls', 'verticalMp4', 'verticalHls', 'canvasMp4']
  );

  const customSquare = selectMotionCandidates(sampleData, {
    aspect: 'square',
    aspectMode: 'auto',
    aspectOrder: ['9:16', '3:4', '1:1'],
    allowVerticalInSquare: true,
    qualityMode: 'max',
  });
  assert.deepEqual(
    customSquare.map((c) => c.format),
    ['canvasMp4', 'verticalMp4', 'verticalHls', 'squareMp4', 'squareHls']
  );
});

test('selectMotionCandidates orders vertical mobile candidates by aspectOrder and enforces strict modes', () => {
  const autoVertMax = selectMotionCandidates(sampleData, {
    aspect: 'vertical',
    aspectMode: 'auto',
    aspectOrder: ['3:4', '9:16', '1:1'],
    allowVerticalInSquare: false,
    qualityMode: 'max',
  });
  assert.deepEqual(
    autoVertMax.map((c) => c.format),
    ['verticalMp4', 'verticalHls', 'canvasMp4', 'squareMp4', 'squareHls']
  );

  const autoVertCustom = selectMotionCandidates(sampleData, {
    aspect: 'vertical',
    aspectMode: 'auto',
    aspectOrder: ['1:1', '9:16', '3:4'],
    allowVerticalInSquare: false,
    qualityMode: 'max',
  });
  assert.deepEqual(
    autoVertCustom.map((c) => c.format),
    ['squareMp4', 'squareHls', 'canvasMp4', 'verticalMp4', 'verticalHls']
  );

  const autoVertSaver = selectMotionCandidates(sampleData, {
    aspect: 'vertical',
    aspectMode: 'auto',
    aspectOrder: ['3:4', '9:16', '1:1'],
    allowVerticalInSquare: false,
    qualityMode: 'saver',
  });
  assert.deepEqual(
    autoVertSaver.map((c) => c.format),
    ['verticalHls', 'verticalMp4', 'canvasMp4', 'squareHls', 'squareMp4']
  );

  const strict11 = selectMotionCandidates(sampleData, {
    aspect: 'vertical',
    aspectMode: '1:1',
    aspectOrder: ['3:4', '9:16', '1:1'],
    allowVerticalInSquare: false,
    qualityMode: 'max',
  });
  assert.deepEqual(
    strict11.map((c) => c.format),
    ['squareMp4', 'squareHls']
  );

  const strict34 = selectMotionCandidates(sampleData, {
    aspect: 'square',
    aspectMode: '3:4',
    aspectOrder: ['1:1', '9:16', '3:4'],
    allowVerticalInSquare: false,
    qualityMode: 'max',
  });
  assert.deepEqual(
    strict34.map((c) => c.format),
    ['verticalMp4', 'verticalHls']
  );

  const strict916Missing = selectMotionCandidates(
    { ...sampleData, candidates: sampleData.candidates.filter((c) => c.format !== 'canvasMp4') },
    {
      aspect: 'vertical',
      aspectMode: '9:16',
      aspectOrder: ['3:4', '9:16', '1:1'],
      allowVerticalInSquare: true,
      qualityMode: 'max',
    }
  );
  assert.deepEqual(strict916Missing, []);
});

test('isH264Level and pickMax720pLevelIndex reject HEVC and cap at <= 720p', () => {
  assert.equal(isH264Level({ videoCodec: 'avc1.640028' }), true);
  assert.equal(isH264Level({ videoCodec: 'hvc1.1.6.L120.90' }), false);
  assert.equal(isH264Level({ attrs: { CODECS: 'hev1.1.6.L93.B0' } }), false);
  assert.equal(isH264Level({}), true);

  const levels = [
    { height: 480, videoCodec: 'avc1.4d401f' },
    { height: 720, videoCodec: 'hvc1.1.6.L93.90' }, // rejected HEVC
    { height: 720, videoCodec: 'avc1.64001f' }, // best allowed
    { height: 1080, videoCodec: 'avc1.640028' }, // too high
  ];
  assert.equal(pickMax720pLevelIndex(levels), 2);
});

test('shouldSkipMotionForNetwork honors saveData and slow connections', () => {
  assert.equal(shouldSkipMotionForNetwork({ connection: { saveData: true, effectiveType: '4g' } }), true);
  assert.equal(shouldSkipMotionForNetwork({ connection: { saveData: false, effectiveType: '3g' } }), true);
  assert.equal(shouldSkipMotionForNetwork({ connection: { saveData: false, effectiveType: '2g' } }), true);
  assert.equal(shouldSkipMotionForNetwork({ connection: { saveData: false, effectiveType: '4g' } }), false);
});

test('isRectVisibleInViewport rejects tiny or off-viewport slots', () => {
  assert.equal(isRectVisibleInViewport({ left: 100, top: 100, right: 400, bottom: 400, width: 300, height: 300 }, 1280, 720), true);
  assert.equal(isRectVisibleInViewport({ left: 0, top: 0, right: 12, bottom: 12, width: 12, height: 12 }, 1280, 720), false);
  assert.equal(isRectVisibleInViewport({ left: -400, top: 100, right: -10, bottom: 400, width: 390, height: 300 }, 1280, 720), false);
  assert.equal(isRectVisibleInViewport({ left: 1300, top: 100, right: 1600, bottom: 400, width: 300, height: 300 }, 1280, 720), false);
});
