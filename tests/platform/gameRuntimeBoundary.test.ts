import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PlatformApplication, type GameRoom, type JsonObject } from "../../server/src/platform/application";

const host = { guildId: "guild", roomId: "table", userId: "host", displayName: "Host" };
const viewer = { ...host, userId: "viewer", displayName: "Viewer", preference: "SPECTATE" } as const;
const definition = { gameId: "test", displayName: "Test", minHumanPlayers: 1, maxPlayers: 2 };
const action = { ...host, gameId: definition.gameId, request: "tick" };

function fixture() {
  let ticks = 0;
  let deadline: number | null = null;
  const dispose = vi.fn();
  const onSeatChange = vi.fn();
  const act = vi.fn((_userId: string, request: unknown) => {
    if (request !== "tick") return false;
    deadline = Date.now() + 123;
    return true;
  });
  const create = vi.fn((room: GameRoom) => ({
    gameId: definition.gameId, runtimeId: "test-session",
    get deadline() { return deadline; },
    get intermission() { return ticks === 1; },
    get shouldEnd() { return room.seatedMembers.length === 0; },
    advance() { ticks++; deadline = null; },
    act, dispose, onSeatChange,
    snapshot: (userId: string) => ({ viewer: userId, ticks, mode: room.preGameConfiguration.mode }),
  }));
  const app = new PlatformApplication([
    { definition, create, configurationError: (config: JsonObject) =>
      config.mode === "fast" ? undefined : "Unsupported test mode" },
    { definition: { ...definition, gameId: "preview" } },
  ]);
  app.createRoom({ ...host, roomName: "Test Room" });
  function start() {
    app.setReady({ ...host, ready: true });
    vi.advanceTimersByTime(5000);
  }
  return { app, start, create, act, dispose, onSeatChange };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

test("registration validates configuration, creates on deadline and supplies viewer-specific snapshots", () => {
  const { app, create } = fixture();
  expect(() => app.updatePreGameConfig({ ...host, configuration: { mode: "bad" } }))
    .toThrow("Unsupported test mode");
  app.updatePreGameConfig({ ...host, configuration: { mode: "fast" } });
  app.joinRoom(viewer);
  expect(app.setReady({ ...host, ready: true })).toMatchObject({
    startsAt: Date.now() + 5000, status: "WAITING", hasActiveGame: false,
  });
  vi.advanceTimersByTime(4999);
  expect(create).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(create).toHaveBeenCalledOnce();
  expect(app.getRoom(host)).toMatchObject({
    status: "IN_PLAY", activeGameGameId: "test", game: { viewer: "host", ticks: 0, mode: "fast" },
  });
  expect(app.sync(viewer).room?.game?.viewer).toBe("viewer");
  expect(app.getRoom({ guildId: host.guildId, roomId: host.roomId }).game).toBeUndefined();
  expect(() => app.getRoom({ ...host, userId: "stranger" })).toThrow();
  app.dispose();
});

test("metadata-only definitions cancel a pending start and never run the previous factory", () => {
  const { app, create, start } = fixture();
  app.setReady({ ...host, ready: true });
  app.changeSelectedGame({ ...host, gameId: "preview" });
  start();
  expect(app.getRoom(host)).toMatchObject({ status: "WAITING", canStart: true, startsAt: null });
  expect(create).not.toHaveBeenCalled();
  app.dispose();
});

test("the application checks identity, connection and game ID before runtime dispatch", () => {
  const { app, act, start } = fixture();
  app.joinRoom(viewer);
  expect(() => app.gameAction(action)).toThrow();
  start();
  expect(() => app.gameAction({ ...action, gameId: "preview" })).toThrow();
  expect(() => app.gameAction({ ...action, userId: viewer.userId })).toThrow();
  expect(() => app.gameAction({ ...action, userId: "outsider" })).toThrow();
  app.presenceChanged(host, "disconnected");
  expect(() => app.gameAction(action)).toThrow();
  expect(act).not.toHaveBeenCalled();
  app.presenceChanged(host, "reconnected");
  expect(() => app.gameAction({ ...action, request: "invalid" })).toThrow();
  app.gameAction(action);
  expect(act).toHaveBeenLastCalledWith(host.userId, "tick");
  app.dispose();
});

test("runtime deadlines, intermission, roster hooks and cleanup work without a game-specific scheduler", () => {
  const { app, start, onSeatChange, dispose } = fixture();
  app.joinRoom(viewer);
  start();
  expect(() => app.takeSeat(viewer)).toThrow();
  app.gameAction(action);
  vi.advanceTimersByTime(122);
  expect(app.getRoom(host).game?.ticks).toBe(0);
  vi.advanceTimersByTime(1);
  expect(app.getRoom(host).game?.ticks).toBe(1);
  app.takeSeat(viewer);
  expect(onSeatChange).toHaveBeenCalledOnce();
  app.becomeSpectator(viewer);
  app.gameAction(action);
  app.leaveRoom(host);
  expect(app.getRoom(viewer).status).toBe("WAITING");
  expect(vi.getTimerCount()).toBe(0);
  app.dispose();
  expect(dispose).toHaveBeenCalledOnce();
});

test("shutdown disposes even an idle runtime exactly once", () => {
  const { app, start, dispose } = fixture();
  start();
  expect(vi.getTimerCount()).toBe(0);
  app.dispose();
  app.dispose();
  expect(dispose).toHaveBeenCalledOnce();
});

test("domain and application have no concrete game dependencies", () => {
  for (const layer of ["application", "domain"]) {
    const dir = join(process.cwd(), "server/src/platform", layer);
    for (const file of readdirSync(dir).filter(name => name.endsWith(".ts"))) {
      const source = readFileSync(join(dir, file), "utf8");
      expect(source, file).not.toMatch(/big[-_ ]?two|botLevel|botsEnabled|cancelSearch/i);
    }
  }
});
