import { createServer } from "node:http";
import { once } from "node:events";
import { Server } from "socket.io";
import { io, type Socket } from "socket.io-client";
import { expect, test } from "vitest";
import { V2SessionStore } from "../server/src/auth/session";
import { attachV2Platform } from "../server/src/platform/attachV2Platform";
import { createV2SocketClient, type V2Snapshot } from "../client/src/v2/v2SocketClient";

test("authenticated clients sync through join, reconnect and leave", async () => {
  const http = createServer();
  const server = new Server(http);
  const sessions = new V2SessionStore();
  const dispose = attachV2Platform(server, sessions);
  const sockets: Socket[] = [];
  http.listen(0, "127.0.0.1");
  await once(http, "listening");
  const address = http.address();
  if (!address || typeof address === "string") throw new Error("Missing local port");
  const url = "http://127.0.0.1:" + address.port;

  async function connect(userId: string, guildId = "guild") {
    const token = sessions.create({ userId, displayName: userId, guildId });
    const socket = io(url, {
      auth: { v2SessionToken: token }, transports: ["websocket"], forceNew: true,
    });
    sockets.push(socket);
    await new Promise<void>(resolve => socket.once("connect", resolve));
    const client = createV2SocketClient(socket);
    const updates: V2Snapshot[] = [];
    client.subscribe(snapshot => updates.push(snapshot));
    return { userId, socket, client, updates, latest: () => updates.at(-1)?.room };
  }

  const roomId = "shared";
  try {
    const [a, b, c, d, watcher, outsider, otherGuild] = await Promise.all(
      ["a", "b", "c", "d", "watcher", "outsider", "other"].map(id =>
        connect(id, id === "other" ? "elsewhere" : "guild")),
    );
    await a.client.createRoom({ roomId, roomName: "Table" });
    await expect.poll(() => b.updates.at(-1)?.lobby.rooms[0]?.roomId).toBe(roomId);
    for (const peer of [b, c, d]) await peer.client.joinRoom(roomId, "AUTO_SEAT");
    await watcher.client.joinRoom(roomId, "SPECTATE");
    await expect(outsider.client.getRoom(roomId)).rejects.toMatchObject({ code: "NOT_ROOM_MEMBER" });
    const players = [a, b, c, d];
    a.socket.disconnect();
    await expect.poll(() => watcher.latest()?.members[0].disconnected).toBe(true);
    const restored = await connect(a.userId);
    players[0] = restored;
    expect((await restored.client.sync()).room?.hostUserId).toBe(a.userId);
    await expect.poll(() => watcher.latest()?.members[0].disconnected).toBe(false);
    expect(outsider.updates.every(update => update.room === null)).toBe(true);
    expect(otherGuild.updates).toHaveLength(0);
    for (const peer of players) await peer.client.leaveRoom(roomId);
    await expect.poll(() => watcher.latest()?.status).toBe("WAITING");
    await watcher.client.leaveRoom(roomId);
    await expect.poll(() => outsider.updates.at(-1)?.lobby.rooms).toEqual([]);
  } finally {
    sockets.forEach(socket => socket.disconnect());
    await server.close();
    dispose();
  }
}, 25_000);
