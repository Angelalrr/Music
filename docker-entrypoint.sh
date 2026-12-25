#!/bin/sh
# Starts a free Cloudflare WARP userspace proxy (wireproxy + wgcf) so YouTube
# requests leave from Cloudflare's network instead of the host datacenter IP.
# If PROXY_URL is provided by the platform, the built-in proxy is skipped.
set -u

WARP_DIR=/app/warp
WARP_PORT=8080

start_warp() {
  if [ -n "${PROXY_URL:-}" ]; then
    echo "[warp] PROXY_URL provided by environment; skipping built-in WARP"
    return 0
  fi

  if [ "${DISABLE_WARP:-0}" = "1" ]; then
    echo "[warp] DISABLE_WARP=1; using host connection directly"
    return 0
  fi

  mkdir -p "$WARP_DIR"

  if [ ! -f "$WARP_DIR/wireproxy.conf" ]; then
    if (
      cd "$WARP_DIR" &&
        timeout 30 wgcf register --accept-tos >/dev/null 2>&1 &&
        timeout 20 wgcf generate >/dev/null 2>&1
    ); then
      if [ -f "$WARP_DIR/wgcf-profile.conf" ]; then
        {
          cat "$WARP_DIR/wgcf-profile.conf"
          printf '\n[http]\nBindAddress = 127.0.0.1:%s\n' "$WARP_PORT"
        } >"$WARP_DIR/wireproxy.conf"
        echo "[warp] registered WARP device and wrote wireproxy.conf"
      fi
    else
      echo "[warp] wgcf registration failed"
    fi
  fi

  if [ -f "$WARP_DIR/wireproxy.conf" ]; then
    wireproxy -c "$WARP_DIR/wireproxy.conf" >/tmp/wireproxy.log 2>&1 &
    i=0
    while [ "$i" -lt 30 ]; do
      if nc -z 127.0.0.1 "$WARP_PORT" 2>/dev/null; then
        proxy="http://127.0.0.1:$WARP_PORT"
        # Verify the tunnel really forwards traffic before enabling it.
        if TEST_PROXY="$proxy" bun -e 'fetch("https://www.youtube.com/robots.txt", { proxy: process.env.TEST_PROXY, signal: AbortSignal.timeout(10000) }).then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))'; then
          export PROXY_URL="$proxy"
          echo "[warp] wireproxy ready at $PROXY_URL"
          return 0
        fi
        echo "[warp] proxy check failed; continuing without proxy"
        cat /tmp/wireproxy.log 2>/dev/null || true
        return 0
      fi
      i=$((i + 1))
      sleep 0.5
    done
    echo "[warp] wireproxy did not open port $WARP_PORT; continuing without proxy"
    cat /tmp/wireproxy.log 2>/dev/null || true
  else
    echo "[warp] no wireproxy.conf; continuing without proxy"
  fi
  return 0
}

start_warp
exec "$@"
