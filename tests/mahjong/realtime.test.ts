import { once } from "node:events";
import { createServer } from "node:http";
import { Server } from "socket.io";
import { io, type Socket } from "socket.io-client";
import { expect, test, vi } from "vitest";
import { createMahjongSocketClient, type V2Snapshot } from "../../client/src/platform/v2SocketClient";
import { MAHJONG_GAME_ID, type MahjongSnapshot } from "../../shared/games/mahjong/v2Mahjong";
import { registerV2SocketSessionAuthentication, resolveV2SocketContext, V2SessionStore } from "../../server/src/auth/session";
import { mahjongTestRegistration } from "../../server/src/games/mahjong/runtime/mahjongGame";
import { PlatformApplication } from "../../server/src/platform/application";
import { PlayerPresenceManager } from "../../server/src/platform/application/playerPresenceManager";
import { registerV2SocketAdapter } from "../../server/src/platform/transport/socket";
import { shuffle } from "./shuffle";

const roomId = "table";
const settings = {
  initialDealer:0, circles:1, flowers:false, passedWin:"sameTile",
  scoring:{ minimum:3, cap:8, profile:"house", pairs:"distinctPairs", smallWinds:"fixed10", fourConcealed:false },
  payment:{ ladder:"half", discard:"half" },
};

async function fixture() {
  // Both south and west can win the first discard.
  const fixed: Record<number,number> = {52:33};
  for (const seat of [1,2]) {
    [0,1,2,3,4,5,9,10,11,18,19,20,33].forEach((t,i) => fixed[4*i+seat]=t);
  }
  const http = createServer();
  const server = new Server(http);
  const sessions = new V2SessionStore();
  const random = shuffle(fixed,false);
  let left = 135;
  const app = new PlatformApplication([mahjongTestRegistration(() => left-- > 0 ? random() : 0.999, 1000, undefined, true)]);
  const presence = new PlayerPresenceManager(60_000, (id,state) => app.presenceChanged(id,state));
  registerV2SocketSessionAuthentication(server,sessions);
  registerV2SocketAdapter(server,app,{ presence, resolveTrustedContext:resolveV2SocketContext, enableMahjong:true });
  http.listen(0,"127.0.0.1");
  await once(http,"listening");
  const address = http.address();
  if (!address || typeof address === "string") throw new Error("Missing port");
  const url = "http://127.0.0.1:" + address.port;
  const sockets: Socket[] = [];
  async function connect(userId: string, guildId = "guild") {
    const token = userId && sessions.create({ userId, displayName:userId, guildId });
    const socket = io(url, {
      transports:["websocket"], forceNew:true, auth:{ v2SessionToken:token },
    });
    sockets.push(socket);
    await new Promise<void>(resolve => socket.once("connect",resolve));
    const client = createMahjongSocketClient(socket);
    const pushes: V2Snapshot<MahjongSnapshot>[] = [];
    client.subscribe(update => pushes.push(update));
    return { client, socket, pushes, latest: () => pushes.at(-1)?.room?.game };
  }
  return { connect, async close() {
    for (const socket of sockets) socket.disconnect();
    await server.close();
    presence.dispose();
    app.dispose();
  } };
}

test("private Mahjong over authenticated loopback sockets, reconnect, parallel claims and seat changes", async () => {
  const { connect, close } = await fixture();
  try {
    const [a,b,c,d,v,other,anonymous] = await Promise.all([
      connect("a"),connect("b"),connect("c"),connect("d"),connect("viewer"),connect("a","other"),connect(""),
    ]);
    await a.client.createRoom({ roomId, roomName:"Mahjong", gameId:MAHJONG_GAME_ID });
    for (const player of [b,c,d]) await player.client.joinRoom(roomId,"AUTO_SEAT");
    await v.client.joinRoom(roomId,"SPECTATE");
    await expect(b.client.updatePreGameConfig(roomId,settings)).rejects.toMatchObject({code:"NOT_HOST"});
    await a.client.updatePreGameConfig(roomId,settings);
    for (const player of [a,b,c,d]) await player.client.setReady(roomId,true);
    await expect.poll(() => a.latest()?.hand.phase,{timeout:8000}).toBe("draw");
    const initial = (await a.client.getRoom(roomId)).game!;
    const {runtimeId,revision,handNumber} = initial;
    const draw = { roomId,runtimeId,revision,handNumber,action:{kind:"draw"} } as const;
    expect(initial.actions).toEqual([{kind:"draw"}]);
    expect((await b.client.sync()).room?.game?.actions).toEqual([]);
    expect(initial.hand.concealed).toHaveLength(13);
    await expect.poll(() => v.latest()?.hand.phase).toBe("draw");
    expect(v.latest()).toMatchObject({sharedHands:[],hand:{concealed:[],options:[]}});
    await expect(anonymous.client.mahjong(draw)).rejects.toMatchObject({code:"AUTHENTICATION_REQUIRED"});
    await expect(other.client.mahjong(draw)).rejects.toMatchObject({code:"ROOM_NOT_FOUND"});
    await expect(v.client.mahjong(draw)).rejects.toMatchObject({code:"INVALID_OPERATION"});
    await expect(b.client.mahjong(draw)).rejects.toMatchObject({code:"INVALID_OPERATION"});
    const forged = {...draw,userId:"a",guildId:"guild"};
    await expect(b.client.mahjong(forged)).rejects.toMatchObject({code:"INVALID_REQUEST"});
    const nested = {...draw,action:{kind:"draw",seat:0}} as const;
    await expect(a.client.mahjong(nested)).rejects.toMatchObject({code:"INVALID_REQUEST"});
    await expect(a.client.mahjong({...draw,roomId:"wrong"})).rejects.toMatchObject({code:"ROOM_NOT_FOUND"});
    await expect(a.client.mahjong({...draw,runtimeId:"old"})).rejects.toMatchObject({code:"INVALID_OPERATION"});
    await expect(a.client.mahjong({...draw,handNumber:2})).rejects.toMatchObject({code:"INVALID_OPERATION"});
    await expect(a.client.mahjong({...draw,action:{kind:"discard",tile:1.5}})).rejects.toMatchObject({code:"INVALID_REQUEST"});

    const tab = await connect("a");
    await tab.client.setSpectatorSharing(roomId,true);
    await expect.poll(() => v.latest()?.sharedHands).toEqual([{seat:0,tiles:initial.hand.concealed}]);
    expect((await b.client.getRoom(roomId)).game?.sharedHands).toEqual([]);
    await b.client.setSpectatorSharing(roomId,true);
    await expect.poll(() => v.latest()?.sharedHands.length).toBe(2);
    await a.client.setSpectatorSharing(roomId,false);
    await expect.poll(() => v.latest()?.sharedHands.map(h => h.seat)).toEqual([1]);
    v.socket.disconnect();
    const spectator = await connect("viewer");
    expect((await spectator.client.sync()).room?.game?.sharedHands.map(h => h.seat)).toEqual([1]);
    const drawn = (await a.client.mahjong(draw)).game!;
    expect(drawn.actions).toContainEqual({kind:"discard",tile:33});
    expect(drawn.hand.drawnTileIndex).toBe(13);
    expect(drawn.hand.concealed[drawn.hand.drawnTileIndex!]).toBe(33);
    expect((await spectator.client.sync()).room?.game?.hand.drawnTileIndex).toBeNull();
    expect((await b.client.sync()).room?.game?.hand.drawnTileIndex).toBeNull();
    await expect(tab.client.mahjong(draw)).rejects.toMatchObject({code:"INVALID_OPERATION"});
    a.socket.disconnect();
    expect((await tab.client.sync()).room?.game).toEqual(drawn);
    tab.socket.disconnect();
    await expect.poll(async () => (await b.client.getRoom(roomId)).members[0].disconnected).toBe(true);
    const back = await connect("a");
    expect((await back.client.sync()).room?.game).toEqual(drawn);
    const discard = { ...draw, revision:drawn.revision, action:{kind:"discard",tile:33} } as const;
    const claims = (await back.client.mahjong(discard)).game!;
    expect(claims.hand.options).toEqual([]);
    expect(claims.hand.drawnTileIndex).toBeNull();
    const win = { ...draw,revision:claims.revision,action:{kind:"win"} } as const;
    const before = (await spectator.client.sync()).room?.game!;
    expect(before.actions).toEqual([]);
    expect(claims.actions).toEqual([]);
    expect((await c.client.sync()).room?.game?.actions).toEqual([{kind:"win"},{kind:"pass"}]);
    expect(before.hand.options).toEqual([]);
    expect(before.sharedHands).toEqual([{seat:1,tiles:b.latest()?.hand.concealed}]);
    expect((await b.client.sync()).room?.game?.hand.options).toContainEqual({kind:"win"});
    expect((await c.client.mahjong(win)).game?.actions).toEqual([]);
    await expect(c.client.mahjong(win)).rejects.toMatchObject({code:"INVALID_OPERATION"});
    expect((await spectator.client.sync()).room?.game).toEqual(before);
    const end = (await b.client.mahjong(win)).game!;
    expect(end.result).toMatchObject({winner:1,from:0,deltas:["-128","256","-64","-64"]});
    expect(end.progress.totals).toEqual(end.result?.deltas);
    await expect.poll(() => spectator.latest()?.result).toEqual(end.result);
    expect(spectator.latest()?.sharedHands).toEqual([]);
    expect(spectator.latest()?.result?.revealedHands).toHaveLength(4);
    expect(spectator.latest()?.result?.revealedHands[1].tiles).toEqual([...end.hand.concealed,33]);
    expect(spectator.latest()?.result?.revealedHands[1].winningTileIndex).toBe(13);
    expect(JSON.stringify(spectator.latest())).not.toMatch(/"wall"|"shape"|"replies"/);
    await expect.poll(() => back.latest()?.handNumber,{timeout:3000}).toBe(2);
    expect(spectator.latest()?.result).toBeNull();
    await expect(b.client.mahjong(win)).rejects.toMatchObject({code:"INVALID_OPERATION"});
    await back.client.leaveRoom(roomId);
    await spectator.client.takeSeat(roomId);
    expect((await spectator.client.sync()).room?.game).toBeUndefined();
    for (const player of [spectator,b,c,d]) await player.client.setReady(roomId,true);
    await expect.poll(() => spectator.latest()?.hand.phase,{timeout:8000}).toBe("draw");
    expect(spectator.latest()?.sharedHands).toEqual([]);
    expect(spectator.latest()?.hand.concealed).toHaveLength(13);
    expect(spectator.latest()?.runtimeId).not.toBe(runtimeId);
    for (const peer of [a,tab,b,c,d,back]) {
      expect(peer.pushes.every(s => !s.room?.game?.sharedHands.length)).toBe(true);
    }
    expect(other.pushes).toEqual([]);
    expect(anonymous.pushes).toEqual([]);
  } finally {
    await close();
  }
},25000);

test("60-second reservation resets on reconnect and expiry ends the four-human fixture", () => {
  vi.useFakeTimers();
  const app = new PlatformApplication([mahjongTestRegistration(() => 0.999,1000, undefined, true)]);
  const presence = new PlayerPresenceManager(60_000,(id,state) => app.presenceChanged(id,state));
  try {
    const players = ["a","b","c","d"].map(userId => ({
      roomId, guildId:"guild", userId, displayName:userId, preference:"AUTO_SEAT" as const,
    }));
    const [host,b] = players;
    app.createRoom({...host,roomName:"test"});
    for (const player of players.slice(1)) app.joinRoom(player);
    app.updatePreGameConfig({...host,configuration:settings});
    for (const player of players) app.setReady({...player,ready:true});
    vi.advanceTimersByTime(5000);
    const original = app.getRoom(host).game!;
    const disconnect = presence.connect(host,"one");
    disconnect();
    vi.advanceTimersByTime(59_999);
    const disconnectAgain = presence.connect(host,"two");
    expect(app.getRoom(host).game).toEqual(original);
    vi.advanceTimersByTime(1);
    disconnectAgain();
    vi.advanceTimersByTime(59_999);
    expect(app.getRoom(b).game?.runtimeId).toBe(original.runtimeId);
    vi.advanceTimersByTime(1);
    expect(app.getRoom(b).status).toBe("WAITING");
    expect(app.getRoom(b).game).toBeUndefined();
    expect(app.sync(host).room).toBeNull();
  } finally {
    presence.dispose();
    app.dispose();
    vi.useRealTimers();
  }
});
