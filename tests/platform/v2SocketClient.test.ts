import { en } from "../../client/src/shared/i18n/messages";
import { describe, expect, test, vi } from "vitest";
import { V2_SOCKET_EVENTS } from "../../shared/platform/v2SocketEvents";
import {
  createV2SocketClient,
  getV2ErrorCode,
  V2ClientError,
  type V2SocketLike,
} from "../../client/src/platform/v2SocketClient";
import type { V2TransportResponse } from "../../client/src/platform/types";
import {
  getDefaultV2RoomName,
  initialV2PlatformDataState,
  isCreateRoomEnabled,
  handleV2PlatformConnectionState,
  refreshV2LobbyAfterLeave,
  reduceV2PlatformDataState,
  V2PlatformConnectionLifecycle,
} from "../../client/src/platform/platformState";
import type { V2LobbySnapshot, V2RoomSnapshot } from "../../client/src/platform/types";

class FakeSocket implements V2SocketLike {
  connected = true;
  connectCalls = 0;
  readonly emitted: Array<{
    event: string;
    payload: unknown;
    acknowledge: (response: unknown) => void;
  }> = [];
  private readonly listeners = new Map<string, Set<() => void>>();
  readonly io = {
    on: (_event: "reconnect_failed", listener: () => void) => {
      this.addListener("reconnect_failed", listener);
    },
    off: (_event: "reconnect_failed", listener: () => void) => {
      this.removeListener("reconnect_failed", listener);
    },
  };

  on(event: "connect" | "disconnect" | "v2:snapshot", listener: (...args: never[]) => void): this {
    this.addListener(event, listener as () => void);
    return this;
  }

  off(event: "connect" | "disconnect" | "v2:snapshot", listener: (...args: never[]) => void): this {
    this.removeListener(event, listener as () => void);
    return this;
  }

  connect(): this {
    this.connectCalls += 1;
    return this;
  }

  fireConnect(): void {
    this.connected = true;
    this.fire("connect");
  }

  fireDisconnect(): void {
    this.connected = false;
    this.fire("disconnect");
  }

  fireReconnectFailed(): void {
    this.fire("reconnect_failed");
  }

  emit(
    event: string,
    payload: unknown,
    acknowledge: (response: unknown) => void,
  ): this {
    this.emitted.push({ event, payload, acknowledge });
    return this;
  }

  respond<T>(response: V2TransportResponse<T>, index = this.emitted.length - 1): void {
    const request = this.emitted[index];
    if (!request) throw new Error("No request is waiting for a response");
    request.acknowledge(response);
  }

  private addListener(event: string, listener: () => void): void {
    const listeners = this.listeners.get(event) ?? new Set<() => void>();
    listeners.add(listener);
    this.listeners.set(event, listeners);
  }

  private removeListener(event: string, listener: () => void): void {
    this.listeners.get(event)?.delete(listener);
  }

  private fire(event: string): void {
    for (const listener of this.listeners.get(event) ?? []) listener();
  }
}

const lobbySnapshot: V2LobbySnapshot = {
  guildId: "guild-a",
  rooms: [],
};

const roomSnapshot: V2RoomSnapshot = {
  roomId: "room-1",
  name: "Friday Table",
  status: "WAITING",
  hostUserId: "host",
  selectedGame: {
    gameId: "big-two",
    displayName: "Big Two",
    minHumanPlayers: 1,
    maxPlayers: 4,
  },
  preGameConfiguration: {},
  members: [],
  seats: [],
  spectators: [],
  readyUserIds: [],
  canStart: false,
  hasActiveGame: false,
  activeGameGameId: null,
};

describe("V2 client transport API", () => {
  test("uses the shared event contract and omits client identity fields", async () => {
    const socket = new FakeSocket();
    const client = createV2SocketClient(socket);
    const result = client.listRooms();

    expect(socket.emitted[0]).toMatchObject({
      event: V2_SOCKET_EVENTS.LIST_ROOMS,
      payload: {},
    });
    expect(socket.emitted[0].payload).not.toHaveProperty("userId");
    expect(socket.emitted[0].payload).not.toHaveProperty("guildId");
    socket.respond({ ok: true, data: { guildId: "guild-a", rooms: [] } });
    await expect(result).resolves.toEqual({ guildId: "guild-a", rooms: [] });
  });

  test("createRoom and joinRoom send operation-only payloads", async () => {
    const socket = new FakeSocket();
    const client = createV2SocketClient(socket);
    const created = client.createRoom({ roomId: "r-1", roomName: "Friday" });
    socket.respond({ ok: true, data: { roomId: "r-1" } });
    await created;
    const joined = client.joinRoom("r-1", "AUTO_SEAT");
    socket.respond({ ok: true, data: { roomId: "r-1" } });
    await joined;
    const spectated = client.joinRoom("r-2", "SPECTATE");

    expect(socket.emitted.map(({ event, payload }) => ({ event, payload }))).toEqual([
      {
        event: V2_SOCKET_EVENTS.CREATE_ROOM,
        payload: { roomId: "r-1", roomName: "Friday" },
      },
      {
        event: V2_SOCKET_EVENTS.JOIN_ROOM,
        payload: { roomId: "r-1", preference: "AUTO_SEAT" },
      },
      {
        event: V2_SOCKET_EVENTS.JOIN_ROOM,
        payload: { roomId: "r-2", preference: "SPECTATE" },
      },
    ]);
    socket.respond({ ok: true, data: { roomId: "r-2" } });
    await spectated;
  });

  test("exposes all supported operations through the transport wrapper", async () => {
    const socket = new FakeSocket();
    const client = createV2SocketClient(socket);
    const operations = [
      client.getRoom("r-1"),
      client.leaveRoom("r-1"),
      client.takeSeat("r-1"),
      client.leaveSeat("r-1", 6),
      client.becomeSpectator("r-1"),
      client.setReady("r-1", true),
      client.setSpectatorSharing("r-1", true),
      client.resetSpectatorSharing(),
      client.transferHost("r-1", "member-2"),
      client.changeSelectedGame("r-1", "big-two"),
      client.updatePreGameConfig("r-1", { options: { table: "green" } }),
    ];

    expect(socket.emitted.map(({ event }) => event)).toEqual([
      V2_SOCKET_EVENTS.GET_ROOM,
      V2_SOCKET_EVENTS.LEAVE_ROOM,
      V2_SOCKET_EVENTS.TAKE_SEAT,
      V2_SOCKET_EVENTS.LEAVE_SEAT,
      V2_SOCKET_EVENTS.BECOME_SPECTATOR,
      V2_SOCKET_EVENTS.SET_READY,
      V2_SOCKET_EVENTS.SET_SPECTATOR_SHARING,
      V2_SOCKET_EVENTS.RESET_SPECTATOR_SHARING,
      V2_SOCKET_EVENTS.TRANSFER_HOST,
      V2_SOCKET_EVENTS.CHANGE_SELECTED_GAME,
      V2_SOCKET_EVENTS.UPDATE_PRE_GAME_CONFIG,
    ]);

    expect(socket.emitted.find(request=>request.event===V2_SOCKET_EVENTS.LEAVE_SEAT)?.payload).toEqual({roomId:"r-1",seatNumber:6});
    for (const request of socket.emitted) {
      request.acknowledge({ ok: true, data: {} });
    }
    await Promise.all(operations);
  });

  test("preserves stable application error codes", async () => {
    const socket = new FakeSocket();
    const client = createV2SocketClient(socket);
    const request = client.getRoom("missing");
    socket.respond({
      ok: false,
      error: { code: "ROOM_NOT_FOUND", message: "internal detail" },
    });

    await expect(request).rejects.toMatchObject({ code: "ROOM_NOT_FOUND" });
  });

  test("rejects requests while disconnected and maps the state to a user-safe message", async () => {
    const socket = new FakeSocket();
    socket.connected = false;
    const client = createV2SocketClient(socket);

    await expect(client.listRooms()).rejects.toMatchObject({
      code: "SOCKET_UNAVAILABLE",
    });
    expect(socket.emitted).toHaveLength(0);
    expect(
      en.errors[getV2ErrorCode(new V2ClientError("AUTHENTICATION_REQUIRED", "secret"))],
    ).toContain("server verified Discord identity");
  });

  test("does not expose server message text in user-facing error mapping", () => {
    const message = en.errors[getV2ErrorCode(
      new V2ClientError("INTERNAL_ERROR", "private stack and database detail"),
    )];
    expect(message).not.toContain("private stack");
    expect(message).not.toContain("database");
  });
});

describe("V2 snapshot-driven view state", () => {
  test("create or join response snapshot enters Room view as returned", () => {
    const state = reduceV2PlatformDataState(initialV2PlatformDataState, {
      type: "room-loaded",
      snapshot: roomSnapshot,
    });

    expect(state.room).toBe(roomSnapshot);
  });

  test("server response replaces the current ready state snapshot", () => {
    const updatedRoom = { ...roomSnapshot, canStart: true };
    const current = { ...initialV2PlatformDataState, room: roomSnapshot };
    const state = reduceV2PlatformDataState(current, {
      type: "room-loaded",
      snapshot: updatedRoom,
    });

    expect(state.room?.canStart).toBe(true);
  });

  test("successful explicit leave clears Room and returns to Lobby state", () => {
    const current = { ...initialV2PlatformDataState, room: roomSnapshot };
    const state = reduceV2PlatformDataState(current, { type: "room-left" });

    expect(state.room).toBeNull();
  });

  test("failed operation preserves the current Room snapshot", () => {
    const current = { ...initialV2PlatformDataState, room: roomSnapshot };
    const state = reduceV2PlatformDataState(current, {
      type: "request-failed",
      code: "NOT_ROOM_MEMBER",
    });

    expect(state.room).toBe(roomSnapshot);
    expect(state.errorCode).toBe("NOT_ROOM_MEMBER");
  });

  test("Lobby results are kept as server snapshots", () => {
    const state = reduceV2PlatformDataState(initialV2PlatformDataState, {
      type: "lobby-loaded",
      snapshot: lobbySnapshot,
    });

    expect(state.lobby).toBe(lobbySnapshot);
  });

  test("loading a Lobby snapshot does not discard Room state before explicit leave", () => {
    const current = { ...initialV2PlatformDataState, room: roomSnapshot };

    const refreshed = reduceV2PlatformDataState(current, {
      type: "lobby-loaded",
      snapshot: lobbySnapshot,
    });

    expect(refreshed.room).toBe(roomSnapshot);
    expect(reduceV2PlatformDataState(refreshed, { type: "room-left" }).room).toBeNull();
  });

  test("a successful follow-up request clears an earlier connection error", () => {
    const failed = reduceV2PlatformDataState(initialV2PlatformDataState, {
      type: "request-failed",
      code: "SOCKET_UNAVAILABLE",
    });
    const started = reduceV2PlatformDataState(failed, { type: "request-started" });
    const succeeded = reduceV2PlatformDataState(started, {
      type: "lobby-loaded",
      snapshot: lobbySnapshot,
    });

    expect(succeeded.errorCode).toBeNull();
  });
});

describe("V2 connection readiness and Lobby actions", () => {
  test("provides a useful default Room name from the Discord display name", () => {
    expect(getDefaultV2RoomName("Angus Tam")).toBe("Angus Tam's Room");
    expect(getDefaultV2RoomName("  ")).toBe("My Room");
  });

  test("post-leave Lobby refresh waits for an in-flight snapshot and then fetches again", async () => {
    let finishPending!: () => void;
    const events: string[] = [];
    const pendingRefresh = new Promise<void>((resolve) => {
      finishPending = resolve;
    }).then(() => {
      events.push("pre-leave refresh finished");
    });
    const refreshLobby = vi.fn(async () => {
      events.push("fresh Lobby refresh");
    });
    const refreshAfterLeave = refreshV2LobbyAfterLeave(pendingRefresh, refreshLobby);

    expect(refreshLobby).not.toHaveBeenCalled();
    finishPending();
    await refreshAfterLeave;

    expect(events).toEqual(["pre-leave refresh finished", "fresh Lobby refresh"]);
    expect(refreshLobby).toHaveBeenCalledTimes(1);
  });

  function watchConnection(
    socket: FakeSocket,
    handlers: {
      refreshLobby: () => void;
      refreshRoom: () => void;
      onConnectionFailed: () => void;
      onStateChange: (state: "CONNECTING" | "READY" | "DISCONNECTED") => void;
      hasRoom: () => boolean;
    },
    client = createV2SocketClient(socket),
    lifecycle = new V2PlatformConnectionLifecycle(client.getConnectionState()),
  ) {
    const unsubscribe = client.subscribeConnectionState((nextState) => {
      handleV2PlatformConnectionState(lifecycle, nextState, handlers.hasRoom(), {
        refreshLobby: handlers.refreshLobby,
        refreshRoom: handlers.refreshRoom,
        onConnectionFailed: handlers.onConnectionFailed,
        onStateChange: handlers.onStateChange,
      });
    });
    return { client, lifecycle, unsubscribe };
  }

  function createHandlers(overrides: Partial<{
    refreshLobby: () => void;
    refreshRoom: () => void;
    onConnectionFailed: () => void;
    onStateChange: (state: "CONNECTING" | "READY" | "DISCONNECTED") => void;
    hasRoom: () => boolean;
  }> = {}) {
    return {
      refreshLobby: () => undefined,
      refreshRoom: () => undefined,
      onConnectionFailed: () => undefined,
      onStateChange: () => undefined,
      hasRoom: () => false,
      ...overrides,
    };
  }

  test("initial connection remains transitional instead of surfacing unavailable", () => {
    const socket = new FakeSocket();
    socket.connected = false;
    const refreshLobby = { calls: 0 };
    const failures = { calls: 0 };
    const handlers = createHandlers({
      refreshLobby: () => { refreshLobby.calls += 1; },
      onConnectionFailed: () => { failures.calls += 1; },
    });

    const { client } = watchConnection(socket, handlers);

    expect(client.getConnectionState()).toBe("CONNECTING");
    expect(refreshLobby.calls).toBe(0);
    expect(failures.calls).toBe(0);
    expect(socket.emitted).toHaveLength(0);
  });

  test("initial Lobby refresh starts automatically when the transport becomes ready", () => {
    const socket = new FakeSocket();
    socket.connected = false;
    const refreshLobby = { calls: 0 };
    watchConnection(socket, createHandlers({
      refreshLobby: () => { refreshLobby.calls += 1; },
    }));

    socket.fireConnect();

    expect(refreshLobby.calls).toBe(1);
  });

  test("Strict Mode effect replay and duplicate ready notifications do not duplicate initial load", () => {
    const socket = new FakeSocket();
    const refreshLobby = { calls: 0 };
    const handlers = createHandlers({
      refreshLobby: () => { refreshLobby.calls += 1; },
    });
    const client = createV2SocketClient(socket);
    const lifecycle = new V2PlatformConnectionLifecycle(client.getConnectionState());
    const first = watchConnection(socket, handlers, client, lifecycle);

    first.unsubscribe();
    watchConnection(socket, handlers, client, lifecycle);
    socket.fireConnect();

    expect(refreshLobby.calls).toBe(1);
  });

  test("terminal initial connect failure surfaces an error only after connecting ends", () => {
    const socket = new FakeSocket();
    socket.connected = false;
    const failures = { calls: 0 };
    watchConnection(socket, createHandlers({
      onConnectionFailed: () => { failures.calls += 1; },
    }));

    expect(failures.calls).toBe(0);
    socket.fireReconnectFailed();
    expect(failures.calls).toBe(1);
  });

  test("a real disconnect after readiness is surfaced and the transport can be retried", () => {
    const socket = new FakeSocket();
    const failures = { calls: 0 };
    const { client } = watchConnection(socket, createHandlers({
      onConnectionFailed: () => { failures.calls += 1; },
    }));

    socket.fireDisconnect();

    expect(failures.calls).toBe(1);
    expect(client.getConnectionState()).toBe("DISCONNECTED");
    client.retryConnection();
    expect(socket.connectCalls).toBe(1);
    expect(client.getConnectionState()).toBe("CONNECTING");
  });

  test("Create Room requires ready transport, an idle client, and a trimmed name", () => {
    expect(isCreateRoomEnabled("READY", false, "")).toBe(false);
    expect(isCreateRoomEnabled("READY", false, "   \t ")).toBe(false);
    expect(isCreateRoomEnabled("CONNECTING", false, "Friday Table")).toBe(false);
    expect(isCreateRoomEnabled("DISCONNECTED", false, "Friday Table")).toBe(false);
    expect(isCreateRoomEnabled("READY", true, "Friday Table")).toBe(false);
    expect(isCreateRoomEnabled("READY", false, "  Friday Table  ")).toBe(true);
  });

  test("recovered startup error no longer blocks Create after successful Lobby load", () => {
    const failed = reduceV2PlatformDataState(initialV2PlatformDataState, {
      type: "request-failed",
      code: "SOCKET_UNAVAILABLE",
    });
    const started = reduceV2PlatformDataState(failed, { type: "request-started" });
    const recovered = reduceV2PlatformDataState(started, {
      type: "lobby-loaded",
      snapshot: lobbySnapshot,
    });

    expect(recovered.errorCode).toBeNull();
    expect(isCreateRoomEnabled("READY", false, "Friday Table")).toBe(true);
  });

  test("reconnection refreshes the current Room snapshot and does not issue a leave", () => {
    const socket = new FakeSocket();
    socket.connected = false;
    const lobbyRefreshes = { calls: 0 };
    const roomRefreshes = { calls: 0 };
    const leaveCalls = { calls: 0 };
    const hasRoom = { current: false };
    const handlers = createHandlers({
      refreshLobby: () => { lobbyRefreshes.calls += 1; },
      refreshRoom: () => { roomRefreshes.calls += 1; },
      hasRoom: () => hasRoom.current,
    });
    watchConnection(socket, handlers);

    socket.fireConnect();
    hasRoom.current = true;
    socket.fireDisconnect();
    socket.fireConnect();

    expect(lobbyRefreshes.calls).toBe(1);
    expect(roomRefreshes.calls).toBe(1);
    expect(leaveCalls.calls).toBe(0);
    expect(socket.emitted).toHaveLength(0);
  });

  test("reconnection refreshes the Lobby when no Room is open", () => {
    const socket = new FakeSocket();
    socket.connected = false;
    const lobbyRefreshes = { calls: 0 };
    watchConnection(socket, createHandlers({
      refreshLobby: () => { lobbyRefreshes.calls += 1; },
      hasRoom: () => false,
    }));

    socket.fireConnect();
    socket.fireDisconnect();
    socket.fireConnect();

    expect(lobbyRefreshes.calls).toBe(2);
  });
});
