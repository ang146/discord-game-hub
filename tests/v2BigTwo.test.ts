import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PlatformApplication } from "../server/src/platform/application";
import { PlayerPresenceManager } from "../server/src/platform/application/playerPresenceManager";

const host = { guildId: "guild", roomId: "table", userId: "alice", displayName: "Alice" };
const guest = { ...host, userId: "bob", displayName: "Bob", preference: "AUTO_SEAT" } as const;
const spectator = { ...host, userId: "c", displayName: "C", preference: "SPECTATE" } as const;
let app: PlatformApplication;
let presence: PlayerPresenceManager;

beforeEach(() => {
  vi.useFakeTimers();
  app = new PlatformApplication(undefined, undefined, room => ({
    gameId: room.selectedGame.gameId, runtimeId: room.roomId,
  }));
  presence = new PlayerPresenceManager(60_000, (identity, transition) =>
    app.presenceChanged(identity, transition));
  app.createRoom({ ...host, roomName: "Table", avatarUrl: "https://cdn.discordapp.com/avatars/1/abc.png" });
});

afterEach(() => {
  presence.dispose();
  app.dispose();
  vi.useRealTimers();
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
  expect(app.getRoom(host).status).toBe("IN_PLAY");
  expect(() => app.updatePreGameConfig({ ...host, configuration: {} })).toThrow();
});

test("only the final connection reserves the seat and expiry transfers the host", () => {
  const first = presence.connect(host, "a");
  const second = presence.connect(host, "b");
  app.joinRoom(guest);
  first();
  expect(app.getRoom(host).members[0].disconnected).toBe(false);
  second();
  vi.advanceTimersByTime(59_999);
  expect(app.getRoom(guest).hostUserId).toBe(host.userId);
  const last = presence.connect(host, "c");
  expect(app.sync(host).room?.members[0].disconnected).toBe(false);
  last();
  vi.advanceTimersByTime(60_000);
  expect(app.getRoom(guest).hostUserId).toBe(guest.userId);
  expect(app.sync(host).room).toBeNull();
});

test("a destroyed Room cannot start a replacement with the same ID", () => {
  app.setReady({ ...host, ready: true });
  app.leaveRoom(host);
  expect(vi.getTimerCount()).toBe(0);
  app.createRoom({ ...host, roomName: "Replacement" });
  vi.advanceTimersByTime(5000);
  expect(app.getRoom(host).status).toBe("WAITING");
});
