import express from 'express';
import dotenv from 'dotenv';
import http from 'http';
import { resolve } from 'node:path';
import { FileSpectatorSharingStore } from './platform/storage/fileSpectatorSharingStore';
import { Server } from 'socket.io';
import { createAuthRouter } from './auth/router';
import { V2SessionStore } from './auth/session';
import { attachV2Platform } from './platform/attachV2Platform';

dotenv.config({ path: '../.env' });

const PORT          = process.env.PORT ?? 3001;
const CLIENT_ID     = process.env.VITE_DISCORD_CLIENT_ID ?? '';
const CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET ?? '';

if (!CLIENT_ID || !CLIENT_SECRET) {
  console.warn('[server] WARNING: VITE_DISCORD_CLIENT_ID or DISCORD_CLIENT_SECRET not set');
}

const app    = express();
app.use(express.json());
const v2Sessions = new V2SessionStore();
app.use(createAuthRouter(CLIENT_ID, CLIENT_SECRET, v2Sessions));

const server = http.createServer(app);
const io     = new Server(server, { cors: { origin: '*' } });
const enableMahjong = process.env.ENABLE_MAHJONG === "1";
const dispose = attachV2Platform(io, v2Sessions, {
  enableMahjong,
  sharingStore: new FileSpectatorSharingStore(resolve(process.env.SPECTATOR_SHARING_PATH ?? '.local-data/spectator-sharing.json')),
  localModelRoot: enableMahjong ? process.env.MAHJONG_MODEL_ROOT : undefined,
});
server.on('close', dispose);

server.listen(PORT, () => {
  console.log(`\n[server] Running at http://localhost:${PORT}\n`);
});
