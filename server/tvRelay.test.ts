import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { WebSocket } from 'ws';
import {
  createTvRelayEngine,
  formatPairCode,
  generatePairCodeRaw,
  isValidTvCommand,
  safeEqualStr,
} from './tvRelay.ts';

test('generatePairCodeRaw produces 8 unambiguous chars formatted XXXX-XXXX', () => {
  const raw = generatePairCodeRaw();
  assert.equal(raw.length, 8);
  assert.match(raw, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);
  assert.match(formatPairCode(raw), /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  assert.equal(safeEqualStr(raw, raw), true);
  assert.equal(safeEqualStr(raw, 'ZZZZZZZZ'), false);
  assert.equal(isValidTvCommand('CMD_PLAY'), true);
  assert.equal(isValidTvCommand('CMD_HACK'), false);
});

test('tvRelay enforces room creation, QR pairing, code rate limit, TV approval, and WS auth', async () => {
  const app = express();
  app.use(express.json());
  const relay = createTvRelayEngine();
  app.use('/api/tv', relay.router);
  const server = http.createServer(app);
  relay.attachWebSocket(server);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseHttp = `http://127.0.0.1:${addr.port}`;
  const baseWs = `ws://127.0.0.1:${addr.port}/ws`;

  try {
    // 1. Create room as TV host
    const createRes = await fetch(`${baseHttp}/api/tv/room`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initiator: 'tv', roomName: 'TV Sala' }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as {
      ok: boolean;
      roomId: string;
      hostSecret: string;
      qrToken: string;
      pairCode: string;
    };
    assert.equal(created.ok, true);
    assert.match(created.pairCode, /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    assert.ok(created.qrToken.length >= 24);
    assert.ok(created.hostSecret.length >= 24);

    // 2. Reject invalid QR token, accept valid QR token
    const badQr = await fetch(`${baseHttp}/api/tv/pair-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ qrToken: 'fake-token-12345678901234567890' }),
    });
    assert.equal(badQr.status, 404);

    const goodQr = await fetch(`${baseHttp}/api/tv/pair-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ qrToken: created.qrToken, deviceName: 'iPhone Test' }),
    });
    assert.equal(goodQr.status, 200);
    const qrData = (await goodQr.json()) as { deviceToken: string; roomId: string };
    assert.equal(qrData.roomId, created.roomId);
    assert.ok(qrData.deviceToken.length >= 24);

    // 3. Reject unauthenticated WebSocket command
    const unauthCloseCode = await new Promise<number>((resolve) => {
      const ws = new WebSocket(baseWs);
      ws.on('open', () => ws.send(JSON.stringify({ type: 'CMD_PLAY' })));
      ws.on('close', (code) => resolve(code));
    });
    assert.equal(unauthCloseCode, 4001);

    // 4. Reject forged deviceToken WebSocket auth
    const forgedCloseCode = await new Promise<number>((resolve) => {
      const ws = new WebSocket(baseWs);
      ws.on('open', () =>
        ws.send(
          JSON.stringify({
            type: 'auth',
            role: 'controller',
            roomId: created.roomId,
            deviceToken: 'forged-token-000000000000000000000',
          })
        )
      );
      ws.on('close', (code) => resolve(code));
    });
    assert.equal(forgedCloseCode, 4003);

    // 5. Authenticated TV + Controller relay CMD_PLAY -> TV and TV_STATE -> Controller
    const tvWs = new WebSocket(baseWs);
    const ctrlWs = new WebSocket(baseWs);

    const tvGotCmd = new Promise<string>((resolve) => {
      tvWs.on('message', (raw) => {
        const msg = JSON.parse(String(raw)) as { type: string; requestId?: string };
        if (msg.type === 'CMD_PLAY') resolve(msg.type);
        if (msg.type === 'tv:pair_request' && msg.requestId) {
          tvWs.send(JSON.stringify({ type: 'tv:pair_decision', requestId: msg.requestId, accepted: true }));
        }
      });
    });

    await new Promise<void>((resolve) => {
      const sendTvAuth = () =>
        tvWs.send(
          JSON.stringify({
            type: 'auth',
            role: 'tv',
            roomId: created.roomId,
            hostSecret: created.hostSecret,
          })
        );
      if (tvWs.readyState === WebSocket.OPEN) sendTvAuth();
      else tvWs.once('open', sendTvAuth);
      tvWs.once('message', () => resolve());
    });

    await new Promise<void>((resolve) => {
      const sendCtrlAuth = () =>
        ctrlWs.send(
          JSON.stringify({
            type: 'auth',
            role: 'controller',
            roomId: created.roomId,
            deviceToken: qrData.deviceToken,
          })
        );
      if (ctrlWs.readyState === WebSocket.OPEN) sendCtrlAuth();
      else ctrlWs.once('open', sendCtrlAuth);
      ctrlWs.once('message', () => resolve());
    });

    ctrlWs.send(JSON.stringify({ type: 'CMD_PLAY' }));
    assert.equal(await tvGotCmd, 'CMD_PLAY');

    // 6. Manual 8-char code requires TV approval & pollToken, then rotates (single-use)
    const pairReq = await fetch(`${baseHttp}/api/tv/pair-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.9.8.7' },
      body: JSON.stringify({ code: created.pairCode, deviceName: 'Android Sala' }),
    });
    assert.equal(pairReq.status, 202);
    const reqData = (await pairReq.json()) as {
      requestId: string;
      pollToken: string;
      status: string;
    };
    assert.equal(reqData.status, 'pending');

    // Wrong pollToken cannot steal deviceToken
    const stealAttempt = await fetch(
      `${baseHttp}/api/tv/pair-status?requestId=${encodeURIComponent(reqData.requestId)}&pollToken=wrong-token-123`
    );
    assert.equal(stealAttempt.status, 404);

    // Wait briefly for TV WS auto-accept decision & poll valid token
    await new Promise((r) => setTimeout(r, 80));
    const statusOk = await fetch(
      `${baseHttp}/api/tv/pair-status?requestId=${encodeURIComponent(reqData.requestId)}&pollToken=${encodeURIComponent(reqData.pollToken)}`
    );
    const statusData = (await statusOk.json()) as { status: string; deviceToken?: string };
    assert.equal(statusData.status, 'approved');
    assert.ok(statusData.deviceToken && statusData.deviceToken.length >= 24);

    // Old manual code is now invalidated (single-use)
    const reuseRes = await fetch(`${baseHttp}/api/tv/pair-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.9.8.8' },
      body: JSON.stringify({ code: created.pairCode, deviceName: 'Replay' }),
    });
    assert.equal(reuseRes.status, 404);

    // 7. Rate limit: 5 failed attempts from same IP -> 6th returns HTTP 429
    for (let i = 0; i < 5; i += 1) {
      const fail = await fetch(`${baseHttp}/api/tv/pair-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.55' },
        body: JSON.stringify({ code: 'AAAA-AAAA', deviceName: 'Attacker' }),
      });
      assert.equal(fail.status, 404);
    }
    const blocked = await fetch(`${baseHttp}/api/tv/pair-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.55' },
      body: JSON.stringify({ code: 'AAAA-AAAA', deviceName: 'Attacker' }),
    });
    assert.equal(blocked.status, 429);

    tvWs.close();
    ctrlWs.close();
  } finally {
    relay.close();
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
