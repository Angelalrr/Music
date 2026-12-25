FROM oven/bun:1

WORKDIR /app

# yt-dlp fallback + Deno JS runtime + WARP proxy tools (wireproxy, wgcf)
RUN apt-get update \
 && apt-get install -y --no-install-recommends curl ca-certificates unzip netcat-openbsd \
 && rm -rf /var/lib/apt/lists/* \
 && curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux -o /usr/local/bin/yt-dlp \
 && chmod +x /usr/local/bin/yt-dlp \
 && curl -fsSL https://github.com/denoland/deno/releases/latest/download/deno-x86_64-unknown-linux-gnu.zip -o /tmp/deno.zip \
 && unzip /tmp/deno.zip -d /usr/local/bin \
 && chmod +x /usr/local/bin/deno \
 && curl -fsSL https://github.com/windtf/wireproxy/releases/download/v1.1.3/wireproxy_linux_amd64.tar.gz -o /tmp/wireproxy.tar.gz \
 && tar -xzf /tmp/wireproxy.tar.gz -C /usr/local/bin wireproxy \
 && chmod +x /usr/local/bin/wireproxy \
 && WGCF_URL=$(curl -fsSL https://api.github.com/repos/ViRb3/wgcf/releases/latest | grep -oE 'https://[^"]+wgcf_[0-9.]+_linux_amd64' | head -n 1) \
 && curl -fsSL "$WGCF_URL" -o /usr/local/bin/wgcf \
 && chmod +x /usr/local/bin/wgcf \
 && rm -f /tmp/deno.zip /tmp/wireproxy.tar.gz \
 && yt-dlp --version && deno --version && wireproxy --version && wgcf --help >/dev/null

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .
RUN chmod +x docker-entrypoint.sh && bun run build

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

CMD ["/app/docker-entrypoint.sh", "bun", "run", "server.ts"]
