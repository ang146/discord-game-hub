import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { V2SessionStore } from '../../server/src/auth/session';
import { createHttpApp } from '../../server/src/httpApp';

test('production serves the client, public runtime configuration and existing API on one origin', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'game-hub-http-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<html>game hub</html>');
  writeFileSync(join(dir, 'assets', 'index-abc.js'), 'console.log("app")');
  const server = createServer(createHttpApp('123456789012345678', 'secret-that-must-not-leak', new V2SessionStore(), dir));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing server port');
  const url = 'http://127.0.0.1:' + address.port;
  try {
    const html = await fetch(url + '/');
    expect(html.status).toBe(200);
    expect(html.headers.get('cache-control')).toBe('no-store');
    expect(await html.text()).toBe('<html>game hub</html>');
    const asset = await fetch(url + '/assets/index-abc.js');
    expect(asset.status).toBe(200);
    expect(asset.headers.get('cache-control')).toContain('immutable');
    expect(await asset.text()).toContain('console.log');
    const config = await fetch(url + '/api/config');
    expect(config.headers.get('cache-control')).toBe('no-store');
    expect(await config.json()).toEqual({ clientId: '123456789012345678' });
    expect(await (await fetch(url + '/health')).json()).toEqual({ ok: true });
    const auth = await fetch(url + '/api/token', { method: 'POST', headers: {'content-type':'application/json'}, body: '{}' });
    expect(auth.status).toBe(400);
    expect(await auth.json()).toEqual({ error: 'missing_code' });
    expect(auth.headers.get('cache-control')).toBe('no-store');
    const malformed = await fetch(url + '/api/token', {
      method: 'POST',
      headers: {'content-type':'application/json'},
      body: '{"code":"synthetic-oauth-secret", invalid',
    });
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toEqual({ error: 'invalid_request' });
    expect((await fetch(url + '/api/does-not-exist')).status).toBe(404);
    expect((await fetch(url + '/assets/missing.js')).status).toBe(404);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    rmSync(dir, { recursive: true, force: true });
  }
});
