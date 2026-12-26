import { io, type Socket } from 'socket.io-client';

let _socket: Socket | null = null;
let v2SocketSessionToken: string | null = null;

/** Keep the opaque V2 credential in memory only; the server resolves it to identity. */
export function setV2SocketSessionToken(token: string): void {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
    throw new Error('Invalid V2 socket session token');
  }

  v2SocketSessionToken = token;
  if (_socket) {
    _socket.auth = { v2SessionToken: token };
    if (!_socket.connected) _socket.connect();
  }
}

/**
 * Returns a singleton Socket.IO client.
 * The socket connects to the same origin so it routes through the
 * Vite proxy (/socket.io → localhost:3001) in dev and through
 * Cloudflare Tunnel in production.
 */
export function getSocket(): Socket {
  if (!_socket) {
    _socket = io('/', {
      path: '/socket.io',
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      reconnectionAttempts: 10,
      transports: ['websocket'],
      auth: v2SocketSessionToken
        ? { v2SessionToken: v2SocketSessionToken }
        : {},
    });
  }
  return _socket;
}
