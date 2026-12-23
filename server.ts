import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApiRouter } from './server/routes.ts';
import { createTvRelayEngine } from './server/tvRelay.ts';
import { warmUpInnertube } from './server/innertube.ts';
import { warmUpCategories } from './server/mediaDiscovery.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT ?? 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.use(cors());
  app.use(express.json({ limit: '512kb' }));

  // TV relay REST routes & WebSocket engine
  const tvRelay = createTvRelayEngine();
  app.use('/api/tv', tvRelay.router);

  // Mount API routes
  app.use('/api', createApiRouter());

  // Warm up youtubei.js singleton & categories catalog asynchronously
  warmUpInnertube();
  warmUpCategories();

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const server = http.createServer(app);
  tvRelay.attachWebSocket(server);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[music] server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[music] fatal server startup error:', err);
  process.exit(1);
});
