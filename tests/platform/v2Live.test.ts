import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtempSync, readFileSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FileScoreStore } from "../../server/src/platform/storage/fileScoreStore";
import { ScoreService, type ScoreStore } from "../../server/src/platform/application/scoreService";
import { FileSpectatorSharingStore } from "../../server/src/platform/storage/fileSpectatorSharingStore";
import type { SpectatorSharingStore } from "../../server/src/platform/application/spectatorSharingStore";
import { Server } from "socket.io";
import { io, type Socket } from "socket.io-client";
import { expect, test } from "vitest";
import { V2SessionStore } from "../../server/src/auth/session";
import { attachV2Platform } from "../../server/src/platform/attachV2Platform";
import { BLACKJACK_ACTION, type BlackjackCard, type BlackjackGameSnapshot } from "../../shared/games/blackjack/types";
import { SUITS } from "../../shared/games/big-two/types";
import { createBlackjackSocketClient, createMahjongSocketClient, createV2SocketClient, type V2Snapshot } from "../../client/src/platform/v2SocketClient";
import type { BigTwoSnapshot } from "../../shared/games/big-two/v2BigTwo";
import { sortCards } from "../../shared/games/big-two/cardLogic";
import { V2_EGG, V2_LOBBY_PEOPLE, V2_SOCKET_EVENTS, type EggThrow, type LobbyPerson } from "../../shared/platform/v2SocketEvents";

async function livePlatform(sharingStore?: SpectatorSharingStore, scoreStore?: ScoreStore, blackjackShoeFactory?: () => BlackjackCard[]) {
  const http = createServer();
  const server = new Server(http);
  const sessions = new V2SessionStore();
  const dispose = attachV2Platform(server, sessions, { sharingStore, scoreStore, blackjackShoeFactory });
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

  return { connect, async close() {
    sockets.forEach(socket => socket.disconnect());
    await server.close();
    dispose();
  } };
}

test("eggs follow authenticated lobby and room membership across tabs without changing snapshots", async () => {
  const { connect, close } = await livePlatform();
  try {
    const peers = await Promise.all([connect("a"), connect("a"), connect("b"), connect("c"), connect("d", "other")]);
    const [a, tab, b, c] = peers;
    const deliveries = peers.map(({ socket }) => {
      const events: EggThrow[] = [];
      socket.on(V2_EGG, event => events.push(event));
      return events;
    });
    let lobby: LobbyPerson[] = [];
    c.socket.on(V2_LOBBY_PEOPLE, list => { lobby = list; });
    c.socket.emit(V2_LOBBY_PEOPLE);
    await expect.poll(() => lobby.map(p => p.userId).sort()).toEqual(["a", "b", "c"]);
    const request = { roomId: null, targetUserId: "b" };
    a.socket.emit(V2_EGG, { ...request, senderUserId: "d", hand: ["private"] });
    await expect.poll(() => deliveries[1]).toEqual([{ ...request, senderUserId: "a" }]);
    tab.socket.emit(V2_EGG, request);
    await tab.client.sync();
    const roomId = "table";
    await a.client.createRoom({ roomId, roomName: "Table" });
    await b.client.joinRoom(roomId, "SPECTATE");
    await expect.poll(() => lobby.map(p => p.userId)).toEqual(["c"]);
    c.socket.emit(V2_EGG, { roomId, targetUserId: "a" });
    c.socket.emit(V2_EGG, { roomId: null, targetUserId: "a" });
    b.socket.emit(V2_EGG, { roomId, targetUserId: "b" });
    b.socket.emit(V2_EGG, { roomId, targetUserId: "a" });
    await expect.poll(() => deliveries[0].at(-1)).toEqual({ roomId, senderUserId: "b", targetUserId: "a" });
    await Promise.all(peers.map(p => p.client.sync()));
    expect(deliveries.map(events => events.length)).toEqual([2, 2, 2, 1, 0]);
    expect((await a.client.getRoom(roomId)).spectators.map(p => p.userId)).toEqual(["b"]);
  } finally {
    await close();
  }
});

test("egg cooldown is 300ms per authenticated sender across tabs", async () => {
  const { connect, close } = await livePlatform();
  try {
    const [a, tab, b] = await Promise.all([connect("a"), connect("a"), connect("b")]);
    const events: EggThrow[] = [];
    b.socket.on(V2_EGG, event => events.push(event));
    const request = { roomId: null, targetUserId: "b" };
    const first = new Promise<EggThrow>(resolve => b.socket.once(V2_EGG, resolve));
    a.socket.emit(V2_EGG, request);
    expect(await first).toEqual({ ...request, senderUserId: "a" });
    a.socket.emit(V2_EGG, request);
    tab.socket.emit(V2_EGG, request);
    await Promise.all([a.client.sync(), tab.client.sync()]);
    expect(events).toHaveLength(1);
    await new Promise(resolve => setTimeout(resolve, 350));
    tab.socket.emit(V2_EGG, request);
    await expect.poll(() => events).toHaveLength(2);
  } finally {
    await close();
  }
});

test("two seated players racing for the same empty seat leave the loser in their original seat and cancel countdown", async () => {
  const {connect,close} = await livePlatform();
  const roomId = "seat-move";
  try {
    const [a,b,watcher] = await Promise.all([connect("a"),connect("b"),connect("watcher")]);
    await a.client.createRoom({roomId,roomName:"Move seats"});
    await b.client.joinRoom(roomId,"AUTO_SEAT");
    await watcher.client.joinRoom(roomId,"SPECTATE");
    await a.client.setReady(roomId,true);
    await b.client.setReady(roomId,true);
    expect((await a.client.getRoom(roomId)).startsAt).toBeTruthy();

    const attempts = await Promise.allSettled([a.client.takeSeat(roomId,3),b.client.takeSeat(roomId,3)]);
    const [winner,loser,loserSeat] = attempts[0].status === "fulfilled" ? [a,b,2] as const : [b,a,1] as const;
    expect(attempts.filter(result=>result.status==="rejected")).toMatchObject([{reason:{code:"SEAT_UNAVAILABLE"}}]);
    const after = await watcher.client.getRoom(roomId);
    expect(after.seats[2].userId).toBe(winner.userId);
    expect(after.seats[loserSeat-1].userId).toBe(loser.userId);
    expect(after.members.filter(m=>m.role==="SEATED_PLAYER")).toHaveLength(2);
    expect(after.spectators.map(m=>m.userId)).toEqual(["watcher"]);
    expect(after.readyUserIds).toEqual([loser.userId]);
    expect(after.startsAt).toBeNull();
    expect(after.hostUserId).toBe("a");
    await expect.poll(()=>watcher.latest()?.seats[2].userId).toBe(winner.userId);
  } finally { await close(); }
});

test("authenticated clients sync through countdown, reconnect, win, next deal and leave", async () => {
  const { connect, close } = await livePlatform();
  const roomId = "shared";
  const target = ({ runtimeId, round, turn }: BigTwoSnapshot) => ({ roomId, runtimeId, round, turn });
  try {
    const [a, b, c, d, watcher, outsider, otherGuild] = await Promise.all(
      ["a", "b", "c", "d", "watcher", "outsider", "other"].map(id =>
        connect(id, id === "other" ? "elsewhere" : "guild")),
    );
    await a.client.createRoom({ roomId, roomName: "Table" });
    await expect.poll(() => b.updates.at(-1)?.lobby.rooms[0]?.roomId).toBe(roomId);
    for (const peer of [b, c]) await peer.client.joinRoom(roomId, "SPECTATE");
    await expect(outsider.client.takeSeat(roomId, 4)).rejects.toMatchObject({ code: "NOT_ROOM_MEMBER" });
    await expect(a.client.takeSeat(roomId)).rejects.toMatchObject({ code: "INVALID_OPERATION" });
    expect((await a.client.takeSeat(roomId,4)).seats[3].userId).toBe("a");
    expect((await a.client.takeSeat(roomId,1)).seats[0].userId).toBe("a");
    await expect(b.client.takeSeat(roomId, 5)).rejects.toMatchObject({ code: "SEAT_UNAVAILABLE" });

    const attempts = await Promise.allSettled([b.client.takeSeat(roomId, 4), c.client.takeSeat(roomId, 4)]);
    const [winner, loser] = attempts[0].status === "fulfilled" ? [b, c] : [c, b];
    expect(attempts.filter(result => result.status === "rejected"))
      .toMatchObject([{ reason: { code: "SEAT_UNAVAILABLE" } }]);
    const room = await a.client.getRoom(roomId);
    expect(room.seats.map(seat => seat.userId)).toEqual(["a", null, null, winner.userId]);
    expect(room.spectators.map(member => member.userId)).toEqual([loser.userId]);
    expect((await loser.client.takeSeat(roomId)).seats[1].userId).toBe(loser.userId);
    await d.client.joinRoom(roomId, "AUTO_SEAT");
    await watcher.client.joinRoom(roomId, "SPECTATE");
    await expect(outsider.client.getRoom(roomId)).rejects.toMatchObject({ code: "NOT_ROOM_MEMBER" });
    const players = [a, b, c, d];
    for (const peer of players) await peer.client.setReady(roomId, true);
    await expect.poll(() => watcher.latest()?.startsAt).toBeTruthy();
    await expect.poll(() => watcher.latest()?.game?.phase, { timeout: 7000 }).toBe("PLAYING");
    const game = watcher.latest()!.game!;
    await expect(a.client.takeSeat(roomId,4)).rejects.toMatchObject({code:"INVALID_OPERATION"});
    const egg = new Promise<EggThrow>(resolve => a.socket.once(V2_EGG, resolve));
    watcher.socket.emit(V2_EGG, { roomId, targetUserId: "a" });
    expect(await egg).toEqual({ roomId, senderUserId: "watcher", targetUserId: "a" });
    expect((await watcher.client.getRoom(roomId)).game).toEqual(game);
    const opener = players.find(p => p.userId === game.currentTurn)!;
    const firstHand = (await opener.client.getRoom(roomId)).game!.hand;
    expect(game.sharedHands).toBeUndefined();
    await expect(outsider.client.setSpectatorSharing(roomId, true)).rejects.toMatchObject({ code: "NOT_ROOM_MEMBER" });
    const duplicate = await connect(opener.userId);
    const secondWatcher = await connect("watcher");
    await duplicate.client.setSpectatorSharing(roomId, true);
    await expect.poll(() => opener.latest()?.spectatorSharing).toBe(true);
    await expect.poll(() => watcher.latest()?.game?.sharedHands).toEqual([{ userId: opener.userId, cards: firstHand }]);
    await expect.poll(() => secondWatcher.latest()?.game?.sharedHands).toEqual(watcher.latest()?.game?.sharedHands);
    for (const peer of players) expect((await peer.client.getRoom(roomId)).game?.sharedHands).toBeUndefined();
    duplicate.socket.disconnect();
    opener.socket.disconnect();
    await expect.poll(() => watcher.latest()?.members.find(m => m.userId === opener.userId)?.disconnected).toBe(true);
    const restored = await connect(opener.userId);
    players[players.indexOf(opener)] = restored;
    expect((await restored.client.sync()).room?.game?.hand).toEqual(firstHand);
    expect(restored.latest()?.spectatorSharing ?? (await restored.client.getRoom(roomId)).spectatorSharing).toBe(true);
    await restored.client.setSpectatorSharing(roomId, false);
    await expect.poll(() => watcher.latest()?.game?.sharedHands).toBeUndefined();
    await expect.poll(() => secondWatcher.latest()?.game?.sharedHands).toBeUndefined();
    expect((await watcher.client.sync()).room?.game?.sharedHands).toBeUndefined();
    await expect(watcher.client.bigTwo({ ...target(game), action: "pass" }))
      .rejects.toMatchObject({ code: "INVALID_OPERATION" });
    const spoof = await watcher.socket.emitWithAck(V2_SOCKET_EVENTS.BIG_TWO, {
      ...target(game), action: "play", userId: opener.userId, cards: firstHand.slice(0, 1),
    });
    expect(spoof.error.code).toBe("INVALID_REQUEST");

    let current = game;
    const ordered = sortCards(firstHand);
    for (const card of ordered) {
      const request = { ...target(current), action: "play" as const, cards: [card] };
      current = (await restored.client.bigTwo(request)).game!;
      if (current.phase === "WINNING_PLAY") break;
      for (let i = 0; i < 3; i++) {
        const actor = players.find(p => p.userId === current.currentTurn)!;
        current = (await actor.client.bigTwo({ ...target(current), action: "pass" })).game!;
      }
    }
    expect(current.winner).toBe(opener.userId);
    expect(current.phase).toBe("WINNING_PLAY");
    expect(current.centerPile.at(-1)?.cards).toEqual(ordered.slice(-1));
    const viewers = [...players, watcher, secondWatcher];
    await expect.poll(() => viewers.every(peer => peer.latest()?.game?.phase === "WINNING_PLAY")).toBe(true);
    for (const peer of viewers) expect(peer.latest()?.game).toEqual(current);
    await Promise.all([
      expect(restored.client.bigTwo({ ...target(current), action: "pass" })).rejects.toMatchObject({ code: "INVALID_OPERATION" }),
      expect(restored.client.bigTwo({ ...target(current), action: "play", cards: ordered.slice(-1) }))
        .rejects.toMatchObject({ code: "INVALID_OPERATION" }),
    ]);
    await expect.poll(() => viewers.every(peer => peer.latest()?.game?.phase === "POST_ROUND"),
      { timeout: 5000 }).toBe(true);
    current = watcher.latest()!.game!;
    for (const peer of viewers) expect(peer.latest()?.game).toEqual(current);
    expect(current.results?.find(row => row.userId === opener.userId)).toMatchObject({
      remaining: 0, points: 39, total: 39,
    });
    for (const peer of players) await peer.client.bigTwo({ ...target(current), action: "next" });
    await expect.poll(() => watcher.latest()?.game?.round, { timeout: 7000 }).toBe(2);
    expect(watcher.latest()?.game?.runtimeId).toBe(game.runtimeId);
    expect(watcher.updates.every(update => !update.room?.game?.hand.length)).toBe(true);
    expect(outsider.updates.every(update => update.room === null)).toBe(true);
    expect(otherGuild.updates).toHaveLength(0);
    for (const peer of players) await peer.client.leaveRoom(roomId);
    await expect.poll(() => watcher.latest()?.status).toBe("WAITING");
    await watcher.client.leaveRoom(roomId);
    await expect.poll(() => outsider.updates.at(-1)?.lobby.rooms).toEqual([]);
  } finally {
    await close();
  }
}, 25_000);

test("the authenticated Activity composition advertises and creates Mahjong by default", async () => {
  const {connect,close} = await livePlatform();
  try {
    const {client} = await connect("player");
    expect((await client.sync()).games?.map(game => game.gameId)).toEqual(["big-two","mahjong","blackjack"]);
    const room = await client.createRoom({roomId:"mahjong",roomName:"Mahjong",gameId:"mahjong"});
    expect(room.selectedGame.gameId).toBe("mahjong");
    expect(room.preGameConfiguration).toMatchObject({circles:1});
    const switched = await client.changeSelectedGame(room.roomId,"big-two");
    expect(switched.selectedGame.gameId).toBe("big-two");
    await client.changeSelectedGame(room.roomId,"mahjong");
    const guests = await Promise.all(["south","west","north","observer"].map(id=>connect(id)));
    for(const guest of guests.slice(0,3)) await guest.client.joinRoom(room.roomId,"AUTO_SEAT");
    await guests[3].client.joinRoom(room.roomId,"SPECTATE");
    const players = [client,...guests.slice(0,3).map(g=>g.client)];
    for(const player of players) await player.setReady(room.roomId,true);
    // Real authenticated Activity transport, default production settings and physical opening.
    const observer = createMahjongSocketClient(guests[3].socket);
    await expect.poll(async()=>(await observer.sync()).room?.game?.wall?.readyAt,{timeout:10_000}).toBeNull();
    const view = (await observer.sync()).room?.game;
    expect(view?.hand.concealed).toEqual([]);
    expect(view?.actions).toEqual([]);
    expect(view?.hand.counts.reduce((total,count)=>total+count,0)).toBe(53);
    expect(view?.wall?.front).toBe(53);
  } finally { await close(); }
}, 20_000);

test("authenticated Activity defaults new rooms to Big Two while offering Mahjong", async () => {
  const {connect,close} = await livePlatform();
  try {
    const {client}=await connect("player");
    expect((await client.sync()).games?.map(game=>game.gameId)).toEqual(["big-two","mahjong","blackjack"]);
    const room = await client.createRoom({roomId:"default",roomName:"Table"});
    expect(room.selectedGame.gameId).toBe("big-two");
    expect((await client.changeSelectedGame(room.roomId,"mahjong")).selectedGame.gameId).toBe("mahjong");
  } finally { await close(); }
});


test("bundled champion fills three vacant seats in the default authenticated Activity", async () => {
  const {connect,close} = await livePlatform();
  try {
    const {client,socket} = await connect("solo");
    const room = await client.createRoom({roomId:"solo-mahjong",roomName:"Mahjong",gameId:"mahjong"});
    await client.setReady(room.roomId,true);
    const mahjong = createMahjongSocketClient(socket);
    await expect.poll(async()=>(await mahjong.sync()).room?.game?.botSeats,{timeout:10_000}).toEqual([1,2,3]);
    await expect.poll(async()=>(await mahjong.sync()).room?.game?.wall?.readyAt,{timeout:10_000}).toBeNull();
  } finally { await close(); }
}, 20_000);

test("authenticated spectator sharing survives server restart and revocation remains account-scoped", async () => {
  const dir = mkdtempSync(join(tmpdir(), "game-hub-sharing-"));
  const file = join(dir, "sharing.json");
  const roomId = "sharing-restart";
  try {
    let instance = await livePlatform(new FileSpectatorSharingStore(file, "01".repeat(32)));
    try {
      const a = await instance.connect("saved-user");
      const b = await instance.connect("another-user");
      expect((await a.client.createRoom({roomId, roomName:"Table"})).spectatorSharing).toBe(false);
      await b.client.joinRoom(roomId, "SPECTATE");
      expect((await a.client.setSpectatorSharing(roomId,true)).spectatorSharing).toBe(true);
      expect((await b.client.getRoom(roomId)).spectatorSharing).toBe(false);
    } finally { await instance.close(); }

    instance = await livePlatform(new FileSpectatorSharingStore(file, "01".repeat(32)));
    try {
      const a = await instance.connect("saved-user");
      const b = await instance.connect("another-user");
      const watcher = await instance.connect("watcher");
      const outsider = await instance.connect("outsider");
      expect((await a.client.createRoom({roomId,roomName:"Restored table"})).spectatorSharing).toBe(true);
      expect((await b.client.joinRoom(roomId, "AUTO_SEAT")).spectatorSharing).toBe(false);
      await watcher.client.joinRoom(roomId, "SPECTATE");
      await expect(outsider.client.setSpectatorSharing(roomId, true)).rejects.toMatchObject({ code:"NOT_ROOM_MEMBER" });
      await a.client.setReady(roomId,true);
      await b.client.setReady(roomId,true);
      await expect.poll(() => watcher.latest()?.game?.phase,{timeout:7000}).toBe("PLAYING");
      const ownerHand = (await a.client.getRoom(roomId)).game!.hand;
      expect((await watcher.client.getRoom(roomId)).game!.sharedHands).toEqual([{userId:"saved-user",cards:ownerHand}]);
      expect((await b.client.getRoom(roomId)).game!.sharedHands).toBeUndefined();
      expect((await a.client.setSpectatorSharing(roomId,false)).spectatorSharing).toBe(false);
      await expect.poll(() => watcher.latest()?.game?.sharedHands).toBeUndefined();
    } finally { await instance.close(); }

    instance = await livePlatform(new FileSpectatorSharingStore(file, "01".repeat(32)));
    try {
      const a = await instance.connect("saved-user");
      expect((await a.client.createRoom({roomId,roomName:"Revoked"})).spectatorSharing).toBe(false);
      const unrelated = await instance.connect("new-user");
      expect((await unrelated.client.joinRoom(roomId,"SPECTATE")).spectatorSharing).toBe(false);
    } finally { await instance.close(); }
  } finally {
    try { unlinkSync(file + ".enc"); } catch { /* No file if setup failed. */ }
    rmdirSync(dir);
  }
}, 20_000);

test("authenticated lobby reset deletes only its saved opt-in and persists it across restart", async () => {
  const dir = mkdtempSync(join(tmpdir(), "game-hub-reset-"));
  const file = join(dir, "sharing.json");
  const key = "01".repeat(32);
  const store = new FileSpectatorSharingStore(file, key);
  const ownerId = "synthetic-owner";
  const otherId = "synthetic-other";
  store.save(new Set([ownerId, otherId]));
  try {
    const instance = await livePlatform(store);
    try {
      const owner = await instance.connect(ownerId);
      expect((await owner.client.sync()).room).toBeNull();
      expect(await owner.client.resetSpectatorSharing()).toEqual({ reset: true });
      expect((await owner.client.createRoom({roomId:"owner",roomName:"Owner table"})).spectatorSharing).toBe(false);
      const other = await instance.connect(otherId);
      expect((await other.client.createRoom({roomId:"other",roomName:"Other table"})).spectatorSharing).toBe(true);
    } finally { await instance.close(); }
    expect([...new FileSpectatorSharingStore(file, key).load()]).toEqual([otherId]);
    const disk = readFileSync(file + ".enc", "utf8");
    expect(disk).not.toContain(ownerId);
    expect(disk).not.toContain(otherId);
  } finally {
    try { unlinkSync(file + ".enc"); } catch { /* No file if setup failed. */ }
    rmdirSync(dir);
  }
});

test("sharing update fails rather than falsely acknowledging a failed save", async () => {
  const { connect, close } = await livePlatform({
    load: () => [],
    save: () => { throw new Error("disabled for test"); },
  });
  try {
    const a = await connect("a");
    const roomId="blocked-save";
    await a.client.createRoom({roomId,roomName:"Table"});
    await expect(a.client.setSpectatorSharing(roomId, true)).rejects.toMatchObject({code:"INVALID_OPERATION"});
    expect((await a.client.getRoom(roomId)).spectatorSharing).toBe(false);
  } finally { await close(); }
});

test("private shared score survives serving-process restart and reset is scoped to the authenticated account", async () => {
  const dir = mkdtempSync(join(tmpdir(), "live-score-"));
  const path = join(dir, "score.json.enc");
  const key = "11".repeat(32);
  const store = new FileScoreStore(path,key);
  const seed = new ScoreService(store);
  seed.begin("test-runtime",1,["alice","bob"]);
  seed.settle("test-runtime",1,new Map([["alice",-120n],["bob",900n]]));
  let live = await livePlatform(undefined,store);
  try {
    const alice = await live.connect("alice");
    const bob = await live.connect("bob","other");
    const tab = await live.connect("alice","other");
    expect(await alice.client.getScore()).toEqual({score:"-1.2",canReset:true, scorePublic: true});
    expect(await alice.client.createRoom({roomId:"table",roomName:"Table"})).not.toHaveProperty("score");
    await expect(tab.client.resetScore()).rejects.toMatchObject({code:"INVALID_OPERATION"});
    await alice.client.leaveRoom("table");
    expect(await tab.client.resetScore()).toEqual({score:"0",canReset:true, scorePublic: true});
    expect(await bob.client.getScore()).toEqual({score:"9",canReset:true, scorePublic: true});
    await live.close();
    live = await livePlatform(undefined,new FileScoreStore(path,key));
    const after = await live.connect("alice");
    const afterBob = await live.connect("bob");
    expect(await after.client.getScore()).toEqual({score:"0",canReset:true, scorePublic: true});
    expect(await afterBob.client.getScore()).toEqual({score:"9",canReset:true, scorePublic: true});
  } finally {
    await live.close();
    unlinkSync(path);
    rmdirSync(dir);
  }
});

test("authenticated Blackjack locks bets, settles two rounds by account and persists only permanent scores", async () => {
  const dir = mkdtempSync(join(tmpdir(), "blackjack-live-"));
  const path = join(dir, "score.json.enc");
  const key = "22".repeat(32);
  const store = new FileScoreStore(path, key);
  const seed = new ScoreService(store);
  seed.begin("prior", 1, ["alice"]);
  seed.settle("prior", 1, new Map([["alice", 900n]]));
  // Repeated short shoe gives 18 against 17. Stand wins, hit busts.
  const ranks = ["10", "10", "8", "7", "K"] as const;
  let live = await livePlatform(undefined, store, () =>
    ranks.map((rank, index) => ({ rank, suit: SUITS[index % 4] })));
  const roomId = "twenty-one";
  try {
    const [a, b, c] = await Promise.all(["alice", "bob", "carol"].map(id => live.connect(id)));
    const alice = createBlackjackSocketClient(a.socket);
    const bob = createBlackjackSocketClient(b.socket);
    const carol = createBlackjackSocketClient(c.socket);
    const updates: BlackjackGameSnapshot[] = [];
    alice.subscribe(({ room }) => { if (room?.game) updates.push(room.game); });
    const waitFor = async (phase: BlackjackGameSnapshot["phase"], roundNumber: number) => {
      await expect.poll(() => updates.at(-1), { timeout: 12000 }).toMatchObject({ phase, roundNumber });
      return updates.at(-1)!;
    };
    const room = await alice.createRoom({ roomId, roomName: "21", gameId: "blackjack" });
    expect(room.seats).toHaveLength(6);
    expect(room.members[0].permanentScore).toBe("9");
    await alice.setReady(roomId, true);
    const first = await waitFor("betting", 1);
    const { runtimeId, roundId } = first;
    expect(first).toMatchObject({ gameId: "blackjack", roundId: runtimeId + ":1", sessionScores: { alice: "0" } });
    const bet = { roomId, runtimeId, roundId, kind: "bet", action: { kind: "add", amount: 100 } } as const;
    await expect(bob.blackjack(bet)).rejects.toMatchObject({ code: "NOT_ROOM_MEMBER" });
    const joined = await bob.joinRoom(roomId, "AUTO_SEAT");
    expect(joined.game?.mySeat).toBe(1);
    expect(joined.members.every(member => !("permanentScore" in member))).toBe(true);
    await bob.blackjack(bet);
    expect((await bob.takeSeat(roomId, 6)).game).toMatchObject({ mySeats: [1,5], bets: [{seat:1,amount:100}] });
    expect((await bob.leaveSeat(roomId,2)).game).toMatchObject({ mySeat:5, mySeats:[5], bets:[] });
    await expect(alice.blackjack({...bet,seat:5})).rejects.toMatchObject({code:"INVALID_OPERATION"});
    for (const spoof of [{ userId: "bob" }, { seat: 6 }, { netPoints: "500" }, { action: { kind: "add", amount: 1 } }]) {
      await expect(a.socket.emitWithAck(BLACKJACK_ACTION, { ...bet, ...spoof }))
        .resolves.toMatchObject({ ok: false, error: { code: "INVALID_REQUEST" } });
    }
    await expect(alice.blackjack({ ...bet, runtimeId: "stale" })).rejects.toMatchObject({ code: "INVALID_OPERATION" });
    const before = Date.now();
    const wager = (await alice.blackjack(bet)).game!;
    expect(wager.bettingDeadline).toBeGreaterThanOrEqual(before + 8000);
    expect(wager.bettingDeadline).toBeLessThanOrEqual(wager.serverTime + 8000);
    expect(wager.bets).toEqual([{ seat: 0, userId: "alice", amount: 100, canUndo: true }]);
    expect((await alice.getScore()).score).toBe("9");
    const play = await waitFor("playerTurns", 1);
    expect(updates.find(view => view.phase === "dealing")?.serverTime).toBeGreaterThanOrEqual(wager.bettingDeadline!);
    expect(play.players.map(p => p.userId)).toEqual(["alice"]);
    const watching = await carol.joinRoom(roomId, "AUTO_SEAT");
    expect(JSON.stringify(watching)).not.toContain("permanentScore");
    const observer = watching.game!;
    expect(observer.mySeat).toBeNull();
    expect(observer.activeTurn?.actions).toEqual([]);
    expect(observer.dealer).toEqual({ cards: [{ rank: "10", suit: SUITS[1] }], hiddenCards: 1, value: null });
    expect(observer).not.toHaveProperty("shoe");
    await expect(carol.takeSeat(roomId, 3)).rejects.toThrow();
    await expect(bob.takeSeat(roomId, 3)).rejects.toThrow();
    await expect(alice.blackjack(bet)).rejects.toMatchObject({ code: "INVALID_OPERATION" });
    const stand = { roomId, runtimeId, roundId, kind: "act", action: "stand", turnId: play.activeTurn!.turnId } as const;
    for (const peer of [bob, carol]) {
      await expect(peer.blackjack(stand)).rejects.toMatchObject({ code: "INVALID_OPERATION" });
    }
    await expect(alice.blackjack({ ...stand, turnId: stand.turnId + 1 })).rejects.toMatchObject({ code: "INVALID_OPERATION" });
    await alice.blackjack(stand);
    expect((await waitFor("settlement", 1)).sessionScores).toEqual({ alice: "100", bob: "0" });
    expect((await alice.getScore()).score).toBe("10");
    const second = await waitFor("betting", 2);
    expect(second.roundId).toBe(runtimeId + ":2");
    await alice.leaveRoom(roomId);
    expect((await bob.sync()).room?.game?.sessionScores).toEqual({ bob: "0" });
    await bob.takeSeat(roomId, 1);
    expect((await alice.joinRoom(roomId, "AUTO_SEAT")).game).toMatchObject({
      mySeat: 1, sessionScores: { alice: "100", bob: "0" },
    });
    await expect(alice.blackjack(bet)).rejects.toMatchObject({ code: "INVALID_OPERATION" });
    await alice.blackjack({ ...bet, roundId: second.roundId, action: { kind: "add", amount: 200 } });
    const next = await waitFor("playerTurns", 2);
    await alice.blackjack({ ...stand, roundId: second.roundId, turnId: next.activeTurn!.turnId, action: "hit" });
    expect(await waitFor("settlement", 2)).toMatchObject({
      sessionScores: { alice: "-100", bob: "0" },
      settlement: { entries: [{ userId: "alice", netPoints: "-200", hands: [{ outcome: "bust" }] }] },
    });
    expect((await alice.getScore()).score).toBe("8");
    await live.close();
    live = await livePlatform(undefined, new FileScoreStore(path, key));
    expect(await (await live.connect("alice")).client.getScore()).toEqual({ score: "8", canReset: true, scorePublic: true });
    expect((await (await live.connect("bob")).client.getScore()).score).toBe("0");
  } finally {
    await live.close();
    unlinkSync(path);
    rmdirSync(dir);
  }
}, 45_000);

test("authenticated multi-seat insurance aggregates permanent score and locks choices by seat", async () => {
  const dir = mkdtempSync(join(tmpdir(), "blackjack-multi-live-"));
  const path = join(dir, "score.json.enc");
  const key = "22".repeat(32);
  const store = new FileScoreStore(path,key);
  const ranks = ["A","8","A","K","9","K"] as const;
  let live = await livePlatform(undefined,store,()=>ranks.map((rank,index)=>({rank,suit:SUITS[index%4]})));
  try {
    const [a,b]=await Promise.all([live.connect("alice"),live.connect("bob")]);
    const alice=createBlackjackSocketClient(a.socket),bob=createBlackjackSocketClient(b.socket);
    const roomId="multi";
    const updates: BlackjackGameSnapshot[]=[];
    alice.subscribe(({room})=>{if(room?.game)updates.push(room.game);});
    await alice.createRoom({roomId,roomName:"Multi",gameId:"blackjack"});
    await alice.setReady(roomId,true);
    await expect.poll(()=>updates.at(-1)?.phase,{timeout:8000}).toBe("betting");
    await alice.takeSeat(roomId,2);
    const game=(await alice.getRoom(roomId)).game!;
    expect(game.mySeats).toEqual([0,1]);
    await bob.joinRoom(roomId,"AUTO_SEAT");
    const target={roomId,runtimeId:game.runtimeId,roundId:game.roundId};
    await expect(alice.blackjack({...target,kind:"bet",action:{kind:"add",amount:100}})).rejects.toMatchObject({code:"INVALID_OPERATION"});
    await alice.blackjack({...target,kind:"bet",seat:0,action:{kind:"add",amount:100}});
    await alice.blackjack({...target,kind:"bet",seat:1,action:{kind:"add",amount:200}});
    await expect.poll(()=>updates.at(-1)?.phase,{timeout:12000}).toBe("insurance");
    const offer=updates.at(-1)!;
    expect(offer.dealer.hiddenCards).toBe(1);
    expect(JSON.stringify(offer.dealer)).not.toContain('"rank":"K"');
    await expect(bob.blackjack({...target,kind:"insurance",seat:1,action:"evenMoney"})).rejects.toMatchObject({code:"INVALID_OPERATION"});
    await alice.blackjack({...target,kind:"insurance",seat:1,action:"evenMoney"});
    await alice.blackjack({...target,kind:"insurance",seat:0,action:"insurance"});
    await expect.poll(()=>updates.at(-1)?.phase,{timeout:5000}).toBe("settlement");
    expect(updates.at(-1)?.sessionScores.alice).toBe("200");
    expect(await alice.getScore()).toMatchObject({score:"2"});
    await live.close();
    live=await livePlatform(undefined,new FileScoreStore(path,key));
    expect(await (await live.connect("alice")).client.getScore()).toMatchObject({score:"2"});
    expect(await (await live.connect("bob")).client.getScore()).toMatchObject({score:"0"});
  } finally { await live.close(); unlinkSync(path); rmdirSync(dir); }
},30_000);

test("score visibility is authenticated, pushed to same waiting room, and survives serving-process restart", async () => {
  const dir = mkdtempSync(join(tmpdir(),"live-score-visibility-"));
  const path = join(dir,"score.json.enc");
  const key = "22".repeat(32);
  const store = new FileScoreStore(path,key);
  const seed = new ScoreService(store);
  seed.begin("seed",1,["alice","bob","spectator"]);
  seed.settle("seed",1,new Map([["alice",-345n],["bob",600n],["spectator",999n]]));
  let live = await livePlatform(undefined,store);
  try {
    const [alice,bob,spectator,outsider,tab] = await Promise.all([
      live.connect("alice"),live.connect("bob"),live.connect("spectator"),live.connect("outsider"),live.connect("alice","other")]);
    const roomId="score-test";
    await alice.client.createRoom({roomId,roomName:"Room"});
    await bob.client.joinRoom(roomId,"AUTO_SEAT");
    await spectator.client.joinRoom(roomId,"SPECTATE");
    expect((await bob.client.getRoom(roomId)).members.find(m=>m.userId==="alice")?.permanentScore).toBe("-3.45");
    expect((await bob.client.getRoom(roomId)).spectators[0].permanentScore).toBe("9.99");
    expect(await tab.client.setScoreVisibility(false)).toEqual({scorePublic:false});
    await expect.poll(()=>{ const member=bob.latest()?.members.find(m=>m.userId==="alice"); return !!member && !("permanentScore" in member); }).toBe(true);
    await expect.poll(()=>alice.latest()?.members.find(m=>m.userId==="alice")?.permanentScore).toBe("-3.45");
    expect((await outsider.client.sync()).accountScore).toEqual({score:"0",canReset:true,scorePublic:true});
    expect(JSON.stringify(await outsider.client.listRooms())).not.toContain("permanentScore");
    const forged = await new Promise<unknown>(resolve=>bob.socket.emit(V2_SOCKET_EVENTS.SET_SCORE_VISIBILITY,{scorePublic:true,userId:"alice"},resolve));
    expect(forged).toMatchObject({ok:false,error:{code:"INVALID_REQUEST"}});
    expect((await alice.client.getScore()).scorePublic).toBe(false);
    await live.close();
    live=await livePlatform(undefined,new FileScoreStore(path,key));
    const aa=await live.connect("alice"),bb=await live.connect("bob");
    expect((await aa.client.getScore()).scorePublic).toBe(false);
    await aa.client.createRoom({roomId,roomName:"Room"});
    await bb.client.joinRoom(roomId,"AUTO_SEAT");
    expect((await bb.client.getRoom(roomId)).members.find(m=>m.userId==="alice")).not.toHaveProperty("permanentScore");
    expect(await aa.client.setScoreVisibility(true)).toEqual({scorePublic:true});
    await expect.poll(()=>bb.latest()?.members.find(m=>m.userId==="alice")?.permanentScore).toBe("-3.45");
  } finally { await live.close();unlinkSync(path);rmdirSync(dir); }
});
