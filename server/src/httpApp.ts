import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createAuthRouter } from './auth/router';
import type { V2SessionStore } from './auth/session';

export function createHttpApp(clientId: string, clientSecret: string, sessions: V2SessionStore, clientDist?: string) {
  const app = express();
  app.use(express.json());

  // Only the public application ID is sent to the client; deploy the same build with different credentials.
  app.get('/api/config', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!clientId) return res.status(503).json({ error: 'discord_configuration_unavailable' });
    return res.json({ clientId });
  });
  app.use(createAuthRouter(clientId, clientSecret, sessions));

  if (clientDist) {
    const index = join(clientDist, 'index.html');
    if (!existsSync(index)) throw new Error('Production client build not found');
    app.get('/', (_req, res) => res.set('Cache-Control', 'no-store').sendFile(index));
    app.use('/assets', express.static(join(clientDist, 'assets'), { immutable: true, maxAge: '1y' }));
    app.use(express.static(clientDist, {
      index: false,
      setHeaders: (res, path) => {
        if (path === index) res.setHeader('Cache-Control', 'no-store');
      },
    }));
  }
  return app;
}
