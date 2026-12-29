import { createV2Platform } from "../../server/src/platform/attachV2Platform";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PlayerPresenceManager } from "../../server/src/platform/application/playerPresenceManager";
import { calcBotMove } from "../../server/src/games/big-two/bot/botLogic";
import * as botSearch from "../../server/src/games/big-two/bot/botSearch";
import * as professional from "../../server/src/games/big-two/bot/professional";
import { validatePlay } from "../../shared/games/big-two/cardLogic";
import { BIG_TWO_GAME_ID, BOT_LEVELS, type BigTwoRequest, type BigTwoSnapshot } from "../../shared/games/big-two/v2BigTwo";

const host = { guildId: "guild", roomId: "table", userId: "alice", displayName: "Alice" };
const guest = { ...host, userId: "bob", displayName: "Bob", preference: "AUTO_SEAT" } as const;
const spectator = { ...host, userId: "c", displayName: "C", preference: "SPECTATE" } as const;
let app: ReturnType<typeof createV2Platform>;
let presence: PlayerPresenceManager;

beforeEach(() => {
  vi.useFakeTimers();
  app = createV2Platform();
  presence = new PlayerPresenceManager(60_000, (identity, transition) =>
    app.presenceChanged(identity, transition));
  app.createRoom({ ...host, roomName: "Table", avatarUrl: "https://cdn.discordapp.com/avatars/1/abc.png" });
});

afterEach(() => {
  presence.dispose();
  app.dispose();
  vi.useRealTimers();
});

function bigTwo(command: BigTwoRequest & { guildId: string; userId: string }) {
  const { roomId, runtimeId, turn, round } = command;
  const target = { roomId, runtimeId, turn, round };
  const request: BigTwoRequest = command.action === "play"
    ? { ...target, action: "play", cards: command.cards }
    : { ...target, action: command.action };
  return app.gameAction({ guildId: command.guildId, roomId, userId: command.userId, gameId: BIG_TWO_GAME_ID, request });
}

function target({ runtimeId, round, turn }: BigTwoSnapshot) {
  return { runtimeId, round, turn };
}

function start() {
  app.setReady({ ...host, ready: true });
  vi.advanceTimersByTime(5_000);
  return app.getRoom(host).game!;
}

function playUntilWin() {
  for (let i = 0; i < 220; i++) {
    const game = app.getRoom(host).game!;
    if (game.phase === "WINNING_PLAY") return game;
    const player = game.players.find(p => p.userId === game.currentTurn)!;
    const previous = game.freeTurn ? null : game.centerPile.at(-1)?.cards ?? null;
    if (player.type === "bot") {
      vi.advanceTimersByTime(1_200);
    } else {
      const actor = { ...host, userId: player.userId };
      const { hand } = app.getRoom(actor).game!;
      const move = calcBotMove({ hand, lastPlayed: previous, isFirstTurn: game.firstTurn,
        level: "easy", centerPile: game.centerPile, turnOrder: game.playerCardCounts,
        actorSeat: game.players.findIndex(p => p.userId === actor.userId),
        passes: previous ? game.passedUserIds.length : 0 });
      bigTwo({ ...actor, ...target(game), ...move });
    }
    const after = app.getRoom(host).game!;
    expect(after.turn).toBe(game.turn + 1);
    if (after.centerPile.length > game.centerPile.length) {
      expect(validatePlay(after.centerPile.at(-1)!.cards, previous, game.firstTurn).valid).toBe(true);
    } else {
      expect(previous).not.toBeNull();
    }
  }
  throw new Error("Round did not finish");
}

function finishRound() {
  const beforeScore = BigInt(app.getScore(host).score);
  const win = playUntilWin();
  vi.advanceTimersByTime(2_999);
  expect(app.getRoom(host).game).toEqual(win);
  vi.advanceTimersByTime(1);
  const end = app.getRoom(host).game!;
  expect(end.phase).toBe("POST_ROUND");
  const row = end.results?.find(row => row.userId === host.userId)!;
  expect(row).toBeDefined();
  if (end.players.filter(p=>p.type==="human").length===1) {
    const points = {easy:20,normal:40,hard:70,professional:100};
    const bot = end.players.find(p=>p.type==="bot");
    const factor = bot?.type === "bot" ? points[bot.level] : 100;
    expect(app.getScore(host).score).toBe(String(beforeScore + BigInt(row.points > 0 ? row.points * factor : row.points * 100)));
  }
  return end;
}

test("winning play stays public across reconnect while hands, seats and actions are locked", () => {
  const disconnect = presence.connect(host, "first");
  app.joinRoom(spectator);
  app.setSpectatorSharing({ ...host, enabled: true });
  start();
  const win = playUntilWin();
  expect(win.hand).toEqual([]);
  expect(win.results).toBeUndefined();
  expect(win.nextRoundAt).toBeNull();
  expect(win.sharedHands).toBeUndefined();
  expect(app.getRoom(spectator).game).toEqual(win);
  expect(() => app.takeSeat(spectator)).toThrow("Seats are locked");
  expect(() => app.becomeSpectator(host)).toThrow("Seats are locked");
  const earlyReady = { ...host, ...target(win), action: "next" } as const;
  expect(() => bigTwo(earlyReady)).toThrow();
  disconnect();
  vi.advanceTimersByTime(2_999);
  presence.connect(host, "second");
  expect(app.sync(host).room?.game).toEqual(win);
  vi.advanceTimersByTime(1);
  const end = app.getRoom(host).game!;
  expect(end.nextRoundAt).toBe(Date.now() + 15_000);
  expect(() => bigTwo(earlyReady)).toThrow();
  expect(bigTwo({ ...host, ...target(end), action: "next" }).game?.nextRoundAt).toBe(Date.now() + 5_000);
});

test("host departure during the reveal preserves the final table and scores until settlement", () => {
  app.joinRoom(guest);
  app.setReady({ ...guest, ready: true });
  start();
  const win = playUntilWin();
  vi.advanceTimersByTime(500);
  app.leaveRoom(host);
  expect(app.getRoom(guest).hostUserId).toBe(guest.userId);
  vi.advanceTimersByTime(2_499);
  expect(app.getRoom(guest).game).toEqual(win);
  vi.advanceTimersByTime(1);
  const end = app.getRoom(guest).game!;
  expect(end.results?.map(row => row.userId)).toEqual(win.players.map(player => player.userId));
  expect(end.results?.find(row => row.remaining === 0)?.displayName).toBe(win.winner);
  vi.advanceTimersByTime(15_000);
  expect(app.getRoom(guest).game).toMatchObject({ round: 2, firstTurn: true });
});

test.each(["leave", "dispose"])("winning play deadline is cancelled on %s", stop => {
  start();
  playUntilWin();
  if (stop === "leave") app.leaveRoom(host);
  else app.dispose();
  expect(vi.getTimerCount()).toBe(0);
});

// Each seed's first deal has exactly one weak hand. The second deal passes.
test.each([
  { seed: 111, weakSeat: 1, opener: "bot-2" },
  { seed: 64, weakSeat: 2, opener: "alice" },
  { seed: 67, weakSeat: 3, opener: "bot-2" },
  { seed: 26, weakSeat: 4, opener: "alice" },
])("a weak hand at seat $weakSeat forces a redeal before the first snapshot", ({ seed, opener }) => {
  app.joinRoom(spectator);
  app.setSpectatorSharing({ ...host, enabled: true });
  const published: BigTwoSnapshot[] = [];
  app.subscribe(() => {
    const game = app.getRoom(spectator).game;
    if (game) published.push(game);
  });
  const random = vi.spyOn(Math, "random").mockImplementation(botSearch.seededRandom(seed));
  try {
    const game = start();
    expect(game.currentTurn).toBe(opener);
    expect(published).toHaveLength(1);
    expect(published[0].currentTurn).toBe(opener);
    expect(published[0].sharedHands).toEqual([{ userId: host.userId, cards: game.hand }]);
  } finally {
    random.mockRestore();
  }
});

test("Big Two rejects invalid bot settings and defaults to Easy", () => {
  expect(() => app.updatePreGameConfig({ ...host, configuration: { botLevel: "unsupported" } }))
    .toThrow("Invalid bot setting");
  expect(() => app.updatePreGameConfig({ ...host, configuration: { botsEnabled: false } }))
    .toThrow("Invalid bot setting");
  expect(start().players[1]).toMatchObject({ type: "bot", level: "easy" });
});

test("invalid difficulty is rejected without changing the level or countdown", () => {
  app.updatePreGameConfig({ ...host, configuration: { botLevel: "normal" } });
  const before = app.setReady({ ...host, ready: true });
  expect(() => app.updatePreGameConfig({ ...host, configuration: { botLevel: "pro" } }))
    .toThrow("Invalid bot setting");
  expect(app.getRoom(host)).toMatchObject({
    startsAt: before.startsAt, readyUserIds: [host.userId], preGameConfiguration: { botLevel: "normal" },
  });
});

test("direct dispatch validates the Big Two envelope before changing game state", () => {
  for (const userId of ["b", "c", "d"]) {
    app.joinRoom({ ...guest, userId });
    app.setReady({ ...guest, userId, ready: true });
  }
  const game = start();
  const actor = { ...host, userId: game.currentTurn, gameId: BIG_TWO_GAME_ID };
  const opening = { roomId: host.roomId, ...target(game), action: "play", cards: [{ rank: "3", suit: "♦" }] };
  for (const request of [null, { ...opening, action: "unknown" }, { ...opening, userId: "spoof" },
    { ...opening, roomId: "other" }, { ...opening, cards: [null] }, { ...opening, runtimeId: "stale" }]) {
    expect(() => app.gameAction({ ...actor, request })).toThrow("Illegal or stale game action");
  }
  expect(app.gameAction({ ...actor, request: opening }).game?.turn).toBe(game.turn + 1);
});

test("countdown is cancellable, seat-aware, and restarts only after revalidation", () => {
  const initial = app.setReady({ ...host, ready: true });
  expect(initial.startsAt).toBe(Date.now() + 5000);
  vi.advanceTimersByTime(4000);
  expect(app.joinRoom(spectator).startsAt).toBe(initial.startsAt);
  expect(app.joinRoom(guest).startsAt).toBeNull();
  vi.advanceTimersByTime(1000);
  expect(app.getRoom(host).status).toBe("WAITING");
  app.setReady({ ...guest, ready: true });
  expect(app.setReady({ ...guest, ready: false }).startsAt).toBeNull();
  app.setReady({ ...guest, ready: true });
  expect(app.updatePreGameConfig({ ...host, configuration: { botLevel: "hard" } }).startsAt).toBeNull();
  app.setReady({ ...guest, ready: true });
  const disconnect = presence.connect(host, "a");
  app.setReady({ ...host, ready: true });
  disconnect();
  vi.advanceTimersByTime(5000);
  expect(app.getRoom(host).hasActiveGame).toBe(false);
  presence.connect(host, "b");
  vi.advanceTimersByTime(4999);
  expect(app.getRoom(host).status).toBe("WAITING");
  vi.advanceTimersByTime(1);
  expect(app.getRoom(host).game?.players[2]).toMatchObject({ type: "bot", level: "hard" });
  expect(() => app.updatePreGameConfig({ ...host, configuration: {} })).toThrow();
});

test.each(["spectate", "leave", "expiry"])("%s releases the seat and clears pre-game readiness", path => {
  app.joinRoom(guest);
  const disconnect = presence.connect(guest, "guest-socket");
  app.setReady({ ...host, ready: true });
  app.setReady({ ...guest, ready: true });
  vi.advanceTimersByTime(4000);
  if (path === "spectate") app.becomeSpectator(guest);
  if (path === "leave") app.leaveRoom(guest);
  if (path === "expiry") {
    disconnect();
    expect(app.getRoom(host).readyUserIds).toEqual([host.userId, guest.userId]);
    vi.advanceTimersByTime(60_000);
  }
  expect(app.getRoom(host)).toMatchObject({ startsAt: null, readyUserIds: [], canStart: false });
  vi.advanceTimersByTime(6000);
  expect(app.getRoom(host).status).toBe("WAITING");
});

test("spectator departure preserves countdown and new occupants preserve existing readiness", () => {
  const deadline = app.setReady({ ...host, ready: true }).startsAt;
  app.joinRoom(spectator);
  app.leaveRoom(spectator);
  expect(app.getRoom(host).startsAt).toBe(deadline);
  expect(app.joinRoom(guest)).toMatchObject({ startsAt: null, readyUserIds: [host.userId] });
  app.joinRoom(spectator);
  expect(app.takeSeat(spectator).readyUserIds).toEqual([host.userId]);
});

test("choosing an open seat cancels the countdown and preserves host readiness and seat order", () => {
  app.joinRoom(spectator);
  const deadline = app.setReady({ ...host, ready: true }).startsAt;
  expect(() => app.takeSeat({ ...spectator, seatNumber: 1 })).toThrow();
  expect(app.getRoom(host).startsAt).toBe(deadline);
  const room = app.takeSeat({ ...spectator, seatNumber: 4 });
  expect(room).toMatchObject({ startsAt: null, readyUserIds: [host.userId], hostUserId: host.userId });
  expect(room.seats.map(seat => seat.userId)).toEqual([host.userId, null, null, spectator.userId]);
  app.setReady({ ...spectator, ready: true });
  vi.advanceTimersByTime(5000);
  const game = app.getRoom(spectator).game!;
  expect(game.players[3].userId).toBe(spectator.userId);
  expect(game.hand).toHaveLength(13);
});

test("four private hands, opening, ownership, turn replay, three passes and free lead", () => {
  const players = ["alice", "bob", "c", "d"].map(userId => ({ ...guest, userId }));
  for (const player of players.slice(1)) {
    app.joinRoom(player);
    app.setReady({ ...player, ready: true });
  }
  const game = start();
  expect(game.players[0].avatarUrl).toBe("https://cdn.discordapp.com/avatars/1/abc.png");
  const hands = players.flatMap(player => app.getRoom(player).game!.hand);
  expect(new Set(hands.map(c => c.rank + c.suit)).size).toBe(52);
  const actor = players.find(p => p.userId === game.currentTurn)!;
  const other = players.find(p => p !== actor)!;
  const opening = { ...actor, ...target(game), action: "play", cards: [{ rank: "3", suit: "♦" }] } as const;
  const diamond = opening.cards[0];
  expect(() => bigTwo({ ...opening, action: "pass" })).toThrow();
  expect(() => bigTwo({ ...opening, cards: [diamond, diamond] })).toThrow();
  expect(() => bigTwo({ ...opening, cards: [app.getRoom(other).game!.hand[0]] })).toThrow();
  expect(() => bigTwo({ ...opening, ...other, cards: [diamond] })).toThrow();
  bigTwo({ ...opening, cards: [diamond] });
  for (let i = 0; i < 3; i++) {
    const next = app.getRoom(host).game!;
    bigTwo({ ...host, userId: next.currentTurn, ...target(next), action: "pass" });
  }
  const free = app.getRoom(actor).game!;
  expect(free.freeTurn).toBe(true);
  expect(free.passedUserIds.sort()).toEqual(players.filter(p => p !== actor).map(p => p.userId).sort());
  expect(free.lastPlayedBy).toBe(game.players.find(p => p.userId === actor.userId)?.displayName);
  expect(free.currentTurn).toBe(actor.userId);
  expect(() => bigTwo({ ...actor, ...target(free), action: "pass" })).toThrow();
  expect(() => bigTwo({ ...opening, cards: [free.hand[0]] })).toThrow();
});

test.each(BOT_LEVELS)("%s bots finish a legal round and preserve winner priority", botLevel => {
  app.updatePreGameConfig({ ...host, configuration: { botLevel } });
  const game = start();
  expect(game.players.filter(p => p.type === "bot")).toHaveLength(3);
  const end = finishRound();
  expect(end.nextRoundAt).toBe(Date.now() + 15_000);
  vi.advanceTimersByTime(10_500);
  const ready = bigTwo({ ...host, ...target(end), action: "next" }).game!;
  expect(ready.nextRoundAt).toBe(end.nextRoundAt);
  vi.advanceTimersByTime(4500);
  expect(app.getRoom(host).game).toMatchObject({
    runtimeId: game.runtimeId, round: 2, currentTurn: end.currentTurn, freeTurn: true, firstTurn: false,
  });
});

test.each(["normal", "hard"])("%s uses its mapped strategy within the same bot delay", botLevel => {
  app.updatePreGameConfig({ ...host, configuration: { botLevel } });
  const random = vi.spyOn(Math, "random").mockImplementation(botSearch.seededRandom(243));
  const search = vi.spyOn(botSearch, "search");
  try {
    const game = start();
    expect(game.currentTurn).toBe("bot-1");
    const simulation = search.mock.results[0]?.value;
    if (botLevel === "hard") {
      expect(simulation.completed()).toBe(0);
    } else {
      expect(search).not.toHaveBeenCalled();
    }
    vi.advanceTimersByTime(1199);
    expect(app.getRoom(host).game?.turn).toBe(0);
    if (botLevel === "hard") expect(simulation.completed()).toBe(96);
    vi.advanceTimersByTime(1);
    const played = app.getRoom(host).game!.centerPile[0].cards;
    expect(played.map(card => card.rank)).toEqual(botLevel === "hard"
      ? ["3", "4", "5", "6", "7"] : ["A", "2", "3", "4", "5"]);
  } finally {
    search.mockRestore();
    random.mockRestore();
  }
});

test("Hard preserves a reserved hand through reconnect and finishes before the final leave", () => {
  app.updatePreGameConfig({ ...host, configuration: { botLevel: "hard" } });
  const disconnect = presence.connect(host, "first");
  const initial = start();
  disconnect();
  vi.advanceTimersByTime(2000);
  presence.connect(host, "second");
  expect(app.sync(host).room?.game).toMatchObject({ hand: initial.hand, runtimeId: initial.runtimeId });
  expect(finishRound().phase).toBe("POST_ROUND");
  expect(app.leaveRoom(host).roomRemoved).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});

test.each([
  ["hard", "leave"], ["hard", "dispose"], ["professional", "leave"], ["professional", "dispose"],
])("%s receives only public state and its own hand, cancels on %s", (level, stop) => {
  app.updatePreGameConfig({ ...host, configuration: { botLevel: level } });
  const random = vi.spyOn(Math, "random").mockImplementation(botSearch.seededRandom(243));
  const search = level === "hard" ? vi.spyOn(botSearch, "search") : vi.spyOn(professional, "professionalSearch");
  try {
    const game = start();
    expect(game.currentTurn).toBe("bot-1");
    const [ctx] = search.mock.calls[0];
    expect(ctx).toEqual({
      level, actorSeat: 1, passes: 0, isFirstTurn: true,
      turnOrder: game.playerCardCounts, centerPile: [], lastPlayed: null, hand: expect.any(Array),
    });
    expect(ctx.hand).toHaveLength(13);
    for (const card of game.hand) expect(ctx.hand).not.toContainEqual(card);
    expect(search.mock.results[0].value).not.toBeNull();
    if (stop === "leave") app.leaveRoom(host);
    else app.dispose();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    search.mockRestore();
    random.mockRestore();
  }
});

test("only the last connection reserves a seat, expiry transfers host and a bot inherits the hand", () => {
  const first = presence.connect(host, "a");
  const second = presence.connect(host, "b");
  app.joinRoom(guest);
  app.setReady({ ...guest, ready: true });
  start();
  first();
  expect(app.getRoom(host).members[0].disconnected).toBe(false);
  second();
  const reserved = app.getRoom(host);
  vi.advanceTimersByTime(59_999);
  expect(app.getRoom(guest).hostUserId).toBe(host.userId);
  const last = presence.connect(host, "c");
  expect(app.sync(host).room?.game?.hand).toEqual(reserved.game?.hand);
  last();
  vi.advanceTimersByTime(60_000);
  const result = app.getRoom(guest);
  expect(result.hostUserId).toBe(guest.userId);
  expect(result.game?.players[0].type).toBe("bot");
  expect(result.game?.playerCardCounts[0].count).toBe(13);
  expect(app.sync(host).room).toBeNull();
  expect(app.joinRoom({ ...host, preference: "AUTO_SEAT" }).game?.hand).toEqual([]);
  app.leaveRoom(guest);
  expect(app.getRoom(host).status).toBe("WAITING");
  app.leaveRoom(host);
  expect(vi.getTimerCount()).toBe(0);
});

test("round scores balance and carry over through reconnect without double counting", () => {
  const disconnect = presence.connect(host, "first");
  start();
  const end = finishRound();
  const first = end.results!;
  expect(first).toHaveLength(4);
  const pot = end.playerCardCounts.reduce((sum, p) => sum + p.count, 0);
  for (const [i, row] of first.entries()) {
    const { count, userId } = end.playerCardCounts[i];
    const points = userId === end.currentTurn ? pot : -count;
    expect(row).toMatchObject({ userId, remaining: count, points, total: points });
  }
  disconnect();
  presence.connect(host, "second");
  expect(app.sync(host).room?.game?.results).toEqual(first);
  vi.advanceTimersByTime(15_000);
  expect(app.getRoom(host).game?.results).toBeUndefined();
  const second = finishRound().results!;
  expect(second.reduce((sum, row) => sum + row.total, 0)).toBe(0);
  second.forEach((row, i) => expect(row.total).toBe(first[i].points + row.points));
});

test("seat change during intermission resets continuity, all humans shorten the clock", () => {
  const first = start();
  app.joinRoom(spectator);
  expect(() => app.takeSeat(spectator)).toThrow();
  expect(() => app.takeSeat({ ...spectator, seatNumber: 4 })).toThrow();
  const end = finishRound();
  expect(() => app.takeSeat({ ...spectator, seatNumber: 4 })).toThrow();
  const seated = app.takeSeat(spectator).game!;
  expect(seated.hand).toEqual([]);
  expect(seated.results).toEqual(end.results);
  bigTwo({ ...host, ...target(end), action: "next" });
  expect(app.getRoom(host).game?.nextRoundAt).toBe(Date.now() + 15_000);
  bigTwo({ ...spectator, ...target(end), action: "next" });
  vi.advanceTimersByTime(5000);
  expect(app.getRoom(host).game).toMatchObject({
    runtimeId: first.runtimeId, round: 2, firstTurn: true, freeTurn: false,
  });
  expect(app.getRoom(spectator).game?.hand).toHaveLength(13);
  const next = finishRound().results!;
  expect(next[1].userId).toBe(spectator.userId);
  for (const row of next) expect(row.total).toBe(row.points);
});

test("intermission departure clears votes and keeps the shortened game deadline", () => {
  app.joinRoom(guest);
  app.setReady({ ...guest, ready: true });
  start();
  const end = finishRound();
  bigTwo({ ...host, ...target(end), action: "next" });
  bigTwo({ ...guest, ...target(end), action: "next" });
  app.leaveRoom(guest);
  expect(app.getRoom(host).game).toMatchObject({ nextReady: [], nextRoundAt: Date.now() + 5000 });
  vi.advanceTimersByTime(5000);
  expect(app.getRoom(host).game).toMatchObject({ round: 2, firstTurn: true });
});

test("leaving on turn transfers the existing hand to a bot and resets the next opener", () => {
  app.joinRoom(guest);
  app.setReady({ ...guest, ready: true });
  let game = start();
  while (game.currentTurn !== guest.userId) {
    if (game.currentTurn === host.userId) {
      const opening = game.hand.find(c => c.rank === "3" && c.suit === "♦");
      bigTwo(opening && game.firstTurn
        ? { ...host, ...target(game), action: "play", cards: [opening] }
        : { ...host, ...target(game), action: "pass" });
    } else {
      vi.advanceTimersByTime(1200);
    }
    game = app.getRoom(host).game!;
  }
  const hand = app.getRoom(guest).game!.hand;
  const result = app.leaveRoom(guest);
  expect(result.room?.game).toBeUndefined();
  const inherited = app.getRoom(host).game!;
  expect(inherited.playerCardCounts[1].count).toBe(hand.length);
  expect(inherited.players[1].type).toBe("bot");
  vi.advanceTimersByTime(1200);
  const after = app.getRoom(host).game!;
  expect(after.turn).toBe(inherited.turn + 1);
  if (after.centerPile.length !== inherited.centerPile.length) {
    expect(hand).toEqual(expect.arrayContaining(after.centerPile.at(-1)!.cards));
  }
  finishRound();
  vi.advanceTimersByTime(15_000);
  expect(app.getRoom(host).game).toMatchObject({ runtimeId: game.runtimeId, firstTurn: true, round: 2 });
});

test("only current spectators see opted-in hands and bot takeover removes disclosure", () => {
  app.joinRoom(guest);
  app.joinRoom(spectator);
  app.setReady({ ...guest, ready: true });
  const first = start();
  const watch = () => app.getRoom(spectator).game!;
  expect(watch().sharedHands).toBeUndefined();
  app.setSpectatorSharing({ ...host, enabled: true });
  expect(watch().sharedHands).toEqual([{ userId: host.userId, cards: first.hand }]);
  app.setSpectatorSharing({ ...guest, enabled: true });
  expect(watch().sharedHands).toHaveLength(2);
  expect(app.getRoom(host).game?.sharedHands).toBeUndefined();
  expect(app.getRoom(guest).game?.sharedHands).toBeUndefined();
  app.presenceChanged(spectator, "disconnected");
  expect(watch().sharedHands).toBeUndefined();
  app.setSpectatorSharing({ ...host, enabled: false });
  app.presenceChanged(spectator, "reconnected");
  expect(watch().sharedHands).toEqual([{ userId: guest.userId, cards: app.getRoom(guest).game?.hand }]);
  app.leaveRoom(guest);
  expect(watch().players[1].type).toBe("bot");
  expect(watch().sharedHands).toBeUndefined();
  expect(app.joinRoom(guest).spectatorSharing).toBe(true);
  expect(watch().sharedHands).toBeUndefined();
  app.setSpectatorSharing({ ...host, enabled: true });
  finishRound();
  expect(watch().sharedHands).toBeUndefined();
  app.takeSeat(spectator);
  vi.advanceTimersByTime(15_000);
  expect(watch().hand).toHaveLength(13);
  expect(watch().sharedHands).toBeUndefined();
  expect(app.getRoom(guest).game?.sharedHands).toEqual([{ userId: host.userId, cards: app.getRoom(host).game?.hand }]);
});

test("per-account revocation reaches other guild sessions and leaves other accounts alone", () => {
  const other = { ...host, guildId: "guild-2" };
  app.createRoom({ ...other, roomName: "Other" });
  app.joinRoom(guest);
  app.setSpectatorSharing({ ...host, enabled: true });
  expect(app.getRoom(other).spectatorSharing).toBe(true);
  expect(app.getRoom(guest).spectatorSharing).toBe(false);
  const notify = vi.fn();
  app.subscribe(notify);
  app.setSpectatorSharing({ ...other, enabled: false });
  expect(notify).toHaveBeenCalledWith(host.guildId);
  expect(notify).toHaveBeenCalledWith(other.guildId);
  expect(app.getRoom(host).spectatorSharing).toBe(false);
});

test("a destroyed Room cannot start a replacement with the same ID", () => {
  app.setReady({ ...host, ready: true });
  app.leaveRoom(host);
  expect(vi.getTimerCount()).toBe(0);
  app.createRoom({ ...host, roomName: "Replacement" });
  vi.advanceTimersByTime(5000);
  expect(app.getRoom(host).status).toBe("WAITING");
});

test("a departed human's score remains protected until their Bot-controlled hand finishes", () => {
  app.joinRoom(guest);
  app.setReady({ ...guest, ready: true });
  start();
  app.leaveRoom(guest);
  expect(app.memberRoomId(guest)).toBeNull();
  expect(app.getScore(guest).canReset).toBe(false);
  expect(() => app.resetScore(guest)).toThrow();
  const win = playUntilWin();
  const inherited = win.playerCardCounts[1].count;
  expect(app.getScore(guest)).toEqual({ score: String(-100 * inherited), canReset: true, scorePublic: true });
  expect(app.getScore({userId:"bot-1"}).score).toBe("0");
  expect(app.resetScore(guest)).toEqual({score:"0",canReset:true, scorePublic: true});
});
