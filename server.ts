import 'dotenv/config';
import express from 'express';
import { createServer as createHttpServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { createChromAiExpressApp } from './server/appFactory.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = createChromAiExpressApp();
  const httpServer = createHttpServer(app);

  // --- Vite Dev Middleware or Production Static Assets ---
  // Note: storage/private, backups/, and data/ are strictly outside dist/ and NEVER served statically.
  const isProd = process.env['NODE_ENV'] === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server: httpServer },
        watch: process.env['DISABLE_HMR'] === 'true' ? null : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env['PORT']) || 3000;
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`ChromAI V4.0 secure server listening on http://localhost:${PORT}`);
  });
}

startServer();
