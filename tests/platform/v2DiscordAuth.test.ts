import { createV2Platform } from "../../server/src/platform/attachV2Platform";
import express from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Server, Socket } from 'socket.io';
import { describe, expect, test, vi } from 'vitest';
import { createAuthRouter } from '../../server/src/auth/router';
import {
  registerV2SocketSessionAuthentication,
  resolveV2SocketContext,
  V2SessionStore,
  V2_SOCKET_SESSION_LIFETIME_MS,
} from '../../server/src/auth/session';
import type { LobbySnapshot } from '../../server/src/platform/application';
import {
  registerV2SocketHandlers,
  V2_SOCKET_EVENTS,
  type TransportResponse,
  type V2SocketEventName,
} from '../../server/src/platform/transport/socket';

const DISCORD_USER_ID = '111111111111111111';
const AVATAR_HASH = 'a_0123456789abcdef0123456789abcdef';
const AVATAR_PATH = `/api/avatars/${DISCORD_USER_ID}/${AVATAR_HASH}.png`;
const GUILD_ID = '222222222222222222';
const DISCORD_ACCESS_TOKEN = 'discord-access-token-for-sdk';

type FakeSocketAuthMiddleware = (
  socket: Socket,
  next: (error?: Error) => void,
) => void;

class FakeSocketServer {
  middleware: FakeSocketAuthMiddleware | undefined;

  use(middleware: FakeSocketAuthMiddleware): this {
    this.middleware = middleware;
    return this;
  }

  authenticate(socket: FakeSocket, token?: string): void {
    if (!this.middleware) throw new Error('Socket authentication middleware missing');
    socket.handshake.auth = token ? { v2SessionToken: token } : {};
    let error: Error | undefined;
    this.middleware(socket as unknown as Socket, (nextError) => {
      error = nextError;
    });
    if (error) throw error;
  }
}

class FakeSocket {
  readonly id = 'v2-auth-test-socket';
  readonly data: Record<string, unknown> = {};
  readonly handshake = { auth: {} as Record<string, unknown>, headers: {} };
  readonly listeners = new Map<string, (...args: unknown[]) => void>();

  on(event: string, listener: (...args: unknown[]) => void): this {
    this.listeners.set(event, listener);
    return this;
  }

  request<T>(event: V2SocketEventName, payload: unknown): TransportResponse<T> {
    const listener = this.listeners.get(event);
    if (!listener) throw new Error(`No listener registered for ${event}`);
    let response: TransportResponse<T> | undefined;
    listener(payload, (ack: TransportResponse<T>) => { response = ack; });
    if (!response) throw new Error(`No acknowledgement from ${event}`);
    return response;
  }
}

function discordFetch(options: Readonly<{ guilds: readonly string[] }>) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    if (url.endsWith('/oauth2/token')) {
      return jsonResponse({ access_token: DISCORD_ACCESS_TOKEN });
    }
    if (url.endsWith('/users/@me')) {
      return jsonResponse({
        id: DISCORD_USER_ID,
        username: 'verified-discord-user',
        global_name: 'Verified User',
        avatar: AVATAR_HASH,
      });
    }
    if (url.startsWith('https://discord.com/api/users/@me/guilds')) {
      expect(new Headers(init?.headers).get('Authorization'))
        .toBe(`Bearer ${DISCORD_ACCESS_TOKEN}`);
      return jsonResponse(options.guilds.map((id) => ({ id })));
    }
    throw new Error(`Unexpected Discord API request: ${url}`);
  });
}

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function postToken(
  discordApiFetch: typeof fetch,
  sessions: V2SessionStore,
  body: unknown = { code: 'oauth-code', guildId: GUILD_ID },
): Promise<Readonly<{ status: number; body: Record<string, unknown> }>> {
  const app = express();
  app.use(express.json());
  app.use(createAuthRouter('discord-client-id', 'server-only-client-secret', sessions, {
    fetch: discordApiFetch,
  }));
  const server = http.createServer(app);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  try {
    const address = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${address.port}/api/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return {
      status: response.status,
      body: await response.json() as Record<string, unknown>,
    };
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}

function requireSuccess<T>(response: TransportResponse<T>): T {
  if (!response.ok) throw new Error(`Expected success, got ${response.error.code}`);
  return response.data;
}

function registerV2Socket(socket: FakeSocket, application: ReturnType<typeof createV2Platform>): void {
  registerV2SocketHandlers(socket as unknown as Socket, application, {
    resolveTrustedContext: resolveV2SocketContext,
    logger: { error: vi.fn() },
  });
}

describe('Discord OAuth to V2 Socket.IO authentication', () => {
  test('verifies Discord identity and guild membership before issuing a socket session', async () => {
    const sessions = new V2SessionStore();
    const discordApi = discordFetch({ guilds: [GUILD_ID] });

    const response = await postToken(discordApi, sessions, {
      code: 'oauth-code',
      guildId: GUILD_ID,
      userId: 'attacker-selected-user',
    });

    expect(response.status).toBe(200);
    expect(Object.keys(response.body).sort()).toEqual([
      'access_token',
      'v2_session_token',
    ]);
    expect(response.body.access_token).toBe(DISCORD_ACCESS_TOKEN);
    expect(response.body).not.toHaveProperty('client_secret');
    expect(response.body).not.toHaveProperty('userId');
    expect(response.body).not.toHaveProperty('guildId');
    expect(typeof response.body.v2_session_token).toBe('string');

    const identity = sessions.resolve(response.body.v2_session_token);
    expect(identity).toEqual({
      userId: DISCORD_USER_ID,
      guildId: GUILD_ID,
      displayName: 'Verified User',
      avatarUrl: AVATAR_PATH,
    });
    expect(discordApi).toHaveBeenCalledTimes(3);
    expect(String(discordApi.mock.calls[0][1]?.body)).toContain('server-only-client-secret');
  });

  test('rejects a candidate guild absent from the verified user guild list', async () => {
    const sessions = new V2SessionStore();
    const response = await postToken(discordFetch({ guilds: [] }), sessions);

    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: 'discord_guild_membership_required' });
    expect(response.body).not.toHaveProperty('access_token');
    expect(response.body).not.toHaveProperty('v2_session_token');
  });

  test('rejects missing guild context before exchanging the authorization code', async () => {
    const sessions = new V2SessionStore();
    const discordApi = discordFetch({ guilds: [GUILD_ID] });

    const response = await postToken(discordApi, sessions, { code: 'oauth-code' });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'guild_context_required' });
    expect(discordApi).not.toHaveBeenCalled();
  });

  test('rejects an invalid OAuth credential without returning Discord tokens', async () => {
    const sessions = new V2SessionStore();
    const discordApi = vi.fn(async () => jsonResponse({ error: 'invalid_grant' }, 400));

    const response = await postToken(discordApi, sessions);

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'discord_authorization_invalid' });
    expect(response.body).not.toHaveProperty('access_token');
    expect(response.body).not.toHaveProperty('v2_session_token');
  });
});

describe('V2 socket session binding', () => {
  test('unauthenticated sockets remain rejected for V2 operations', () => {
    const sessions = new V2SessionStore();
    const io = new FakeSocketServer();
    registerV2SocketSessionAuthentication(io as unknown as Server, sessions);
    const socket = new FakeSocket();
    io.authenticate(socket);
    registerV2Socket(socket, createV2Platform());

    expect(resolveV2SocketContext(socket as unknown as Socket)).toBeNull();
    expect(socket.request(V2_SOCKET_EVENTS.LIST_ROOMS, {})).toEqual({
      ok: false,
      error: {
        code: 'AUTHENTICATION_REQUIRED',
        message: 'A trusted socket identity is required',
      },
    });
  });

  test('server-verified identity can list the bound guild Lobby without leaking credentials', async () => {
    const sessions = new V2SessionStore();
    const auth = await postToken(discordFetch({ guilds: [GUILD_ID] }), sessions);
    const token = auth.body.v2_session_token;
    expect(typeof token).toBe('string');

    const io = new FakeSocketServer();
    registerV2SocketSessionAuthentication(io as unknown as Server, sessions);
    const socket = new FakeSocket();
    io.authenticate(socket, token as string);
    const application = createV2Platform();
    registerV2Socket(socket, application);

    expect(resolveV2SocketContext(socket as unknown as Socket)).toEqual({
      userId: DISCORD_USER_ID,
      guildId: GUILD_ID,
      displayName: 'Verified User',
      avatarUrl: AVATAR_PATH,
    });
    const response = socket.request<LobbySnapshot>(V2_SOCKET_EVENTS.LIST_ROOMS, {});
    expect(requireSuccess(response)).toEqual({ guildId: GUILD_ID, rooms: [] });
    expect(JSON.stringify(response)).not.toContain(DISCORD_ACCESS_TOKEN);
    expect(JSON.stringify(response)).not.toContain('server-only-client-secret');
  });

  test('client-supplied userId and guildId cannot override session identity', async () => {
    const sessions = new V2SessionStore();
    const auth = await postToken(discordFetch({ guilds: [GUILD_ID] }), sessions);
    const io = new FakeSocketServer();
    registerV2SocketSessionAuthentication(io as unknown as Server, sessions);
    const socket = new FakeSocket();
    io.authenticate(socket, auth.body.v2_session_token as string);
    const application = createV2Platform();
    const listRooms = vi.spyOn(application, 'listRooms');
    registerV2Socket(socket, application);

    expect(socket.request(V2_SOCKET_EVENTS.LIST_ROOMS, { guildId: '333333333333333333' }))
      .toMatchObject({ ok: false, error: { code: 'INVALID_REQUEST' } });
    expect(socket.request(V2_SOCKET_EVENTS.CREATE_ROOM, {
      roomId: 'room-1',
      roomName: 'Room One',
      userId: 'attacker-selected-user',
    })).toMatchObject({ ok: false, error: { code: 'INVALID_REQUEST' } });
    expect(listRooms).not.toHaveBeenCalled();
    expect(sessions.resolve(auth.body.v2_session_token)).toMatchObject({
      userId: DISCORD_USER_ID,
      guildId: GUILD_ID,
    });
  });

  test('invalid and expired session credentials do not bind a socket', () => {
    let now = 10_000;
    const sessions = new V2SessionStore(() => now);
    const token = sessions.create({
      userId: DISCORD_USER_ID,
      guildId: GUILD_ID,
      displayName: 'Verified User',
    });
    const io = new FakeSocketServer();
    registerV2SocketSessionAuthentication(io as unknown as Server, sessions);

    const invalidSocket = new FakeSocket();
    io.authenticate(invalidSocket, 'not-a-valid-session');
    expect(resolveV2SocketContext(invalidSocket as unknown as Socket)).toBeNull();

    const connected = new FakeSocket();
    io.authenticate(connected, token);
    now += V2_SOCKET_SESSION_LIFETIME_MS;
    expect(resolveV2SocketContext(connected as unknown as Socket)).toBeNull();
    const expiredSocket = new FakeSocket();
    io.authenticate(expiredSocket, token);
    expect(resolveV2SocketContext(expiredSocket as unknown as Socket)).toBeNull();
    expect(sessions.resolve(token)).toBeNull();
  });

  test('a new Socket.IO connection re-resolves the same valid session credential', async () => {
    const sessions = new V2SessionStore();
    const auth = await postToken(discordFetch({ guilds: [GUILD_ID] }), sessions);
    const token = auth.body.v2_session_token as string;
    const io = new FakeSocketServer();
    registerV2SocketSessionAuthentication(io as unknown as Server, sessions);
    const application = createV2Platform();

    const firstConnection = new FakeSocket();
    io.authenticate(firstConnection, token);
    registerV2Socket(firstConnection, application);
    const firstResponse = firstConnection.request<LobbySnapshot>(
      V2_SOCKET_EVENTS.LIST_ROOMS,
      {},
    );

    const reconnectedSocket = new FakeSocket();
    io.authenticate(reconnectedSocket, token);
    registerV2Socket(reconnectedSocket, application);
    const reconnectResponse = reconnectedSocket.request<LobbySnapshot>(
      V2_SOCKET_EVENTS.LIST_ROOMS,
      {},
    );

    expect(requireSuccess(firstResponse).guildId).toBe(GUILD_ID);
    expect(requireSuccess(reconnectResponse).guildId).toBe(GUILD_ID);
    expect(resolveV2SocketContext(reconnectedSocket as unknown as Socket)?.userId)
      .toBe(DISCORD_USER_ID);
  });
});

test("avatar requests stay on Discord's PNG endpoint without forwarding credentials", async () => {
  const cdn = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
    new Response("image", { headers: { "Content-Type": "image/png" } }));
  const app = express();
  app.use(createAuthRouter('client', 'secret', new V2SessionStore(), { fetch: cdn }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  try {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const response = await fetch(base + AVATAR_PATH, { headers: { authorization: "private" } });
    expect(await response.text()).toBe("image");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(cdn.mock.calls[0][0]).toBe(`https://cdn.discordapp.com/avatars/${DISCORD_USER_ID}/${AVATAR_HASH}.png?size=128`);
    expect(cdn.mock.calls[0][1]?.headers).toBeUndefined();
    expect((await fetch(base + AVATAR_PATH.replace(AVATAR_HASH, "invalid"))).status).toBe(404);
    expect(cdn).toHaveBeenCalledTimes(1);
  } finally {
    server.close();
  }
});
