import dotenv from 'dotenv';
import http from 'http';
import { dirname, resolve } from 'node:path';
import { FileScoreStore } from './platform/storage/fileScoreStore';
import { FileSpectatorSharingStore } from './platform/storage/fileSpectatorSharingStore';
import { Server } from 'socket.io';
import { createHttpApp } from './httpApp';
import { V2SessionStore } from './auth/session';
import { attachV2Platform } from './platform/attachV2Platform';

dotenv.config({ path: '../.env' });

const PORT          = process.env.PORT ?? 3001;
const CLIENT_ID     = process.env.VITE_DISCORD_CLIENT_ID ?? '';
const CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET ?? '';

if (!CLIENT_ID || !CLIENT_SECRET) {
  if (process.env.NODE_ENV === 'production') throw new Error('Discord application credentials are required');
  console.warn('[server] WARNING: VITE_DISCORD_CLIENT_ID or DISCORD_CLIENT_SECRET not set');
}

const v2Sessions = new V2SessionStore();
const clientDist = process.env.NODE_ENV === 'production'
  ? resolve(__dirname, '../../../../client/dist') : undefined;
const app = createHttpApp(CLIENT_ID, CLIENT_SECRET, v2Sessions, clientDist);

const server = http.createServer(app);
const io     = new Server(server, { cors: { origin: '*' } });
const sharingPath = resolve(process.env.SPECTATOR_SHARING_PATH ?? '.local-data/spectator-sharing.json');
const dispose = attachV2Platform(io, v2Sessions, {
  scoreStore: new FileScoreStore(resolve(dirname(sharingPath), 'account-score.json.enc'), process.env.SPECTATOR_SHARING_KEY),
  sharingStore: new FileSpectatorSharingStore(
    sharingPath,
    process.env.SPECTATOR_SHARING_KEY,
  ),
});
server.on('close', dispose);

server.listen(PORT, () => {
  console.log(`\n[server] Running at http://localhost:${PORT}\n`);
});
