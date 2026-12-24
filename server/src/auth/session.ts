import { randomBytes } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import type { TrustedSocketContext } from '../platform/transport/socket/context';

const SESSION_LIFETIME_MS = 12 * 60 * 60 * 1000;
const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/**
 * In-memory opaque sessions for V2 socket authentication. One instance is
 * composed by server.ts and shared by the OAuth route and Socket.IO layer.
 */
export class V2SessionStore {
  private readonly sessions = new Map<
    string,
    Readonly<{ identity: TrustedSocketContext; expiresAt: number }>
  >();

  constructor(private readonly now: () => number = Date.now) {}

  create(identity: TrustedSocketContext): string {
    const now = this.now();
    for (const [token, session] of this.sessions) {
      if (session.expiresAt <= now) this.sessions.delete(token);
    }

    const token = randomBytes(32).toString('base64url');
    this.sessions.set(token, {
      identity: Object.freeze({ ...identity }),
      expiresAt: now + SESSION_LIFETIME_MS,
    });
    return token;
  }

  resolve(token: unknown): TrustedSocketContext | null {
    if (typeof token !== 'string' || !SESSION_TOKEN_PATTERN.test(token)) return null;

    const session = this.sessions.get(token);
    if (!session) return null;
    if (session.expiresAt <= this.now()) {
      this.sessions.delete(token);
      return null;
    }
    return session.identity;
  }

  remainingMs(token: string): number {
    return Math.max(0, (this.sessions.get(token)?.expiresAt ?? 0) - this.now());
  }
}

/**
 * Resolve the client-supplied opaque credential only against this process's
 * server-created session table. Raw user/guild IDs are never accepted here.
 */
export function registerV2SocketSessionAuthentication(
  io: Server,
  sessions: V2SessionStore,
): void {
  io.use((socket, next) => {
    const token = socket.handshake.auth?.v2SessionToken;
    socket.data.v2Identity = sessions.resolve(token);
    if (socket.data.v2Identity) {
      // A long-lived socket must stop receiving private pushes when its session expires.
      socket.data.v2SessionValid = () => sessions.resolve(token) !== null;
      const expiry = setTimeout(() => socket.disconnect(true), sessions.remainingMs(token));
      expiry.unref();
      socket.on('disconnect', () => clearTimeout(expiry));
    }
    next();
  });
}

export function resolveV2SocketContext(
  socket: Socket,
): TrustedSocketContext | null {
  if (!socket.data.v2SessionValid?.()) return null;
  const identity = socket.data.v2Identity as unknown;
  if (
    typeof identity !== 'object' ||
    identity === null ||
    !('userId' in identity) ||
    !('guildId' in identity) ||
    !('displayName' in identity)
  ) {
    return null;
  }

  const { userId, guildId, displayName } = identity;
  if (
    typeof userId !== 'string' ||
    typeof guildId !== 'string' ||
    typeof displayName !== 'string'
  ) {
    return null;
  }

  const avatarUrl = 'avatarUrl' in identity && typeof identity.avatarUrl === 'string' ? identity.avatarUrl : undefined;
  return { userId, guildId, displayName, ...(avatarUrl && { avatarUrl }) };
}

export const V2_SOCKET_SESSION_LIFETIME_MS = SESSION_LIFETIME_MS;
