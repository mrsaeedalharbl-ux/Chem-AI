import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createChromAiExpressApp } from './server/appFactory.ts';
import { pool } from './src/db/index.ts';
import { CHROMAI_SOFTWARE_VERSION } from './server/securityCore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const isProd = process.env['NODE_ENV'] === 'production';

  if (isProd && (!process.env['SESSION_SECRET'] || process.env['SESSION_SECRET'].length < 16)) {
    console.warn(
      '[ChromAI Startup Notice] SESSION_SECRET is not set or shorter than 16 characters. Configure SESSION_SECRET in Cloud Run Secret Manager for persistent cryptographic keys across container restarts.'
    );
  }

  const app = createChromAiExpressApp();
  const httpServer = createHttpServer(app);

  // Lightweight Cloud Run / Load Balancer readiness endpoint (never exposes secrets)
  app.get('/healthz', async (_req, res) => {
    let dbHealthy = false;
    try {
      await pool.query('SELECT 1');
      dbHealthy = true;
    } catch {
      dbHealthy = false;
    }
    res.status(200).json({
      status: dbHealthy ? 'ok' : 'degraded',
      service: 'chromai',
      version: CHROMAI_SOFTWARE_VERSION,
      database: dbHealthy ? 'connected' : 'unavailable',
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  // Ensure unmatched /api/* endpoints always return JSON 404 (never index.html)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // --- Vite Dev Middleware or Production Static Assets ---
  // Note: storage/private, backups/, and server/ are strictly outside dist/ and NEVER served statically.
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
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
    const indexHtmlPath = path.resolve(distDir, 'index.html');

    if (!fs.existsSync(indexHtmlPath)) {
      console.error(
        `[ChromAI Production Error] Built frontend bundle not found at ${indexHtmlPath}. Run "npm run build" before starting in production.`
      );
    }

    // Explicitly block source maps or hidden/internal artifacts even if ever placed in dist/
    app.use((req, res, next) => {
      if (req.path.endsWith('.map') || /(^|\/)\./.test(req.path)) {
        res.status(404).end();
        return;
      }
      next();
    });

    app.use(
      express.static(distDir, {
        dotfiles: 'deny',
        etag: true,
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=3600');
          }
        },
      })
    );

    // SPA fallback: serve index.html for all client-side routes so refresh & deep links work cleanly
    app.get('*', (req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.sendFile(indexHtmlPath, (err) => {
        if (err && !res.headersSent) {
          res.status(503).send('ChromAI frontend bundle is unavailable. Please rebuild and redeploy.');
        }
      });
    });
  }

  // Final non-leaking error handler
  app.use(
    (
      err: Error & { status?: number; type?: string },
      req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (res.headersSent) return;
      if (err?.type === 'entity.too.large') {
        res.status(413).json({ error: 'Request payload exceeds the 16 MB server limit.' });
        return;
      }
      if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
        res.status(400).json({ error: 'Malformed JSON request body.' });
        return;
      }
      console.error('[ChromAI Unhandled Server Error]', err?.message || 'Unknown error');
      if (req.path.startsWith('/api/')) {
        res.status(err?.status && err.status >= 400 && err.status < 600 ? err.status : 500).json({
          error: 'An unexpected server error occurred. Please try again.',
        });
        return;
      }
      res.status(500).send('An unexpected error occurred while loading ChromAI.');
    }
  );

  const PORT = Number(process.env['PORT']) || 3000;
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(
      `ChromAI ${CHROMAI_SOFTWARE_VERSION} (${isProd ? 'production' : 'development'}) listening on http://0.0.0.0:${PORT}`
    );
  });

  const gracefulShutdown = (signal: string) => {
    console.log(`[ChromAI] Received ${signal}; closing HTTP server gracefully...`);
    httpServer.close(() => {
      pool.end().catch(() => {}).finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

startServer();
