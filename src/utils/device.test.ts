import test from 'node:test';
import assert from 'node:assert/strict';
import { detectDeviceKind } from './device.ts';
import { extractPairTokenFromQrText, formatPairCodeClient, formatTvCountdown } from './tvHelpers.ts';

test('detectDeviceKind identifies Android TV, Xiaomi MiTV, TV Bro, Chromecast and /tv route', () => {
  assert.equal(
    detectDeviceKind({
      pathname: '/tv',
      search: '',
      userAgent: 'Mozilla/5.0 Chrome/120',
      innerWidth: 1280,
      innerHeight: 720,
      maxTouchPoints: 0,
      hoverNone: false,
    }),
    'tv'
  );

  assert.equal(
    detectDeviceKind({
      pathname: '/',
      search: '?cast=1',
      userAgent: 'Mozilla/5.0',
      innerWidth: 1280,
      innerHeight: 720,
      maxTouchPoints: 0,
      hoverNone: false,
    }),
    'tv'
  );

  for (const ua of [
    'Mozilla/5.0 (Linux; Android 11; MiTV-AXSO0) AppleWebKit/537.36 TV Bro/2.0',
    'Mozilla/5.0 (Linux; Android 11; MiBOX4) Leanback',
    'Mozilla/5.0 (X11; Linux armv7l) AppleWebKit/537.36 CrKey/1.56',
  ]) {
    assert.equal(
      detectDeviceKind({
        pathname: '/',
        search: '',
        userAgent: ua,
        innerWidth: 1280,
        innerHeight: 720,
        maxTouchPoints: 0,
        hoverNone: true,
      }),
      'tv'
    );
  }
});

test('detectDeviceKind never confuses desktop PC, iPad or touch laptop with TV', () => {
  // Desktop Chrome on PC where hover:none + maxTouchPoints===0 used to false-positive as TV
  assert.equal(
    detectDeviceKind({
      pathname: '/',
      search: '',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0',
      innerWidth: 1920,
      innerHeight: 1080,
      maxTouchPoints: 0,
      hoverNone: true,
    }),
    'desktop'
  );

  // Escape hatches always override /tv and manual tv override
  assert.equal(
    detectDeviceKind({
      pathname: '/tv',
      search: '?mode=desktop',
      userAgent: 'Mozilla/5.0 (Linux; Android 11; MiTV-AXSO0)',
      innerWidth: 1280,
      innerHeight: 720,
      maxTouchPoints: 0,
      hoverNone: true,
      override: 'tv',
    }),
    'desktop'
  );

  assert.equal(
    detectDeviceKind({
      pathname: '/tv',
      search: '?resetDevice=1',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      innerWidth: 1440,
      innerHeight: 900,
      maxTouchPoints: 0,
      hoverNone: false,
      override: 'tv',
    }),
    'desktop'
  );

  assert.equal(
    detectDeviceKind({
      pathname: '/tv',
      search: '?mode=mobile',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      innerWidth: 1440,
      innerHeight: 900,
      maxTouchPoints: 0,
      hoverNone: false,
      override: 'tv',
    }),
    'mobile'
  );

  // iPad landscape: hover none, wide viewport, maxTouchPoints > 0
  assert.equal(
    detectDeviceKind({
      pathname: '/',
      search: '',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
      innerWidth: 1180,
      innerHeight: 820,
      maxTouchPoints: 5,
      hoverNone: true,
    }),
    'desktop'
  );

  // Mobile iPhone
  assert.equal(
    detectDeviceKind({
      pathname: '/',
      search: '',
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
      innerWidth: 390,
      innerHeight: 844,
      maxTouchPoints: 5,
      hoverNone: true,
    }),
    'mobile'
  );

  // Manual override respected
  assert.equal(
    detectDeviceKind({
      pathname: '/',
      search: '',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      innerWidth: 1440,
      innerHeight: 900,
      maxTouchPoints: 0,
      hoverNone: false,
      override: 'tv',
    }),
    'tv'
  );
});

test('tvHelpers format pairing code, extract QR token, and format countdown', () => {
  assert.equal(formatPairCodeClient('k7m9p4x2'), 'K7M9-P4X2');
  assert.equal(formatPairCodeClient('k7m9-p4x2-extra'), 'K7M9-P4X2');
  assert.equal(
    extractPairTokenFromQrText('https://example.com/?pair=abcDEF1234567890_xyz'),
    'abcDEF1234567890_xyz'
  );
  assert.equal(extractPairTokenFromQrText('javascript:alert(1)'), null);
  assert.equal(formatTvCountdown(292_000), '4:52');
});
