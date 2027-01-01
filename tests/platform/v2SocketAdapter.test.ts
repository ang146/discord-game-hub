import { bigTwoRegistration } from "../../server/src/games/big-two/runtime/bigTwoGame";
import type { V2GameView } from "../../shared/platform/v2GameView";
import { blackjackRegistration } from "../../server/src/games/blackjack/runtime/blackjackGame";
import { PlatformApplication } from "../../server/src/platform/application";
import { ScoreService } from "../../server/src/platform/application/scoreService";
import { createV2Platform } from "../../server/src/platform/attachV2Platform";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Server, Socket } from "socket.io";
import { describe, expect, test, vi } from "vitest";
import {
  type LobbySnapshot,
  type LeaveRoomResult,
  type RoomSnapshot,
} from "../../server/src/platform/application";
import {
  registerV2SocketAdapter,
  registerV2SocketHandlers,
  unavailableTrustedSocketContext,
  V2_SOCKET_EVENTS,
  type TransportResponse,
  type TrustedSocketContext,
  type V2SocketEventName,
} from "../../server/src/platform/transport/socket";

const HOST_CONTEXT: TrustedSocketContext = {
  userId: "trusted-host",
  guildId: "trusted-guild",
  displayName: "Trusted Host",
};

class FakeSocket {
  readonly listeners = new Map<string, (...args: unknown[]) => void>();

  constructor(readonly id: string) {}

  on(event: string, listener: (...args: unknown[]) => void): this {
    this.listeners.set(event, listener);
    return this;
  }

  request<T>(event: V2SocketEventName, payload: unknown): TransportResponse<T> {
    const listener = this.listeners.get(event);
    if (!listener) throw new Error(`No listener registered for ${event}`);

    let response: TransportResponse<T> | undefined;
    listener(payload, (value: TransportResponse<T>) => {
      response = value;
    });
    if (response === undefined) throw new Error(`No acknowledgement returned for ${event}`);
    return response;
  }

  emit = vi.fn();

  trigger(event: string): void {
    this.listeners.get(event)?.();
  }
}

class FakeServer {
  private connectionListener: ((socket: Socket) => void) | undefined;

  on(event: string, listener: (socket: Socket) => void): this {
    if (event !== "connection") throw new Error(`Unexpected server event: ${event}`);
    this.connectionListener = listener;
    return this;
  }

  connect(socket: FakeSocket): void {
    if (!this.connectionListener) throw new Error("Connection listener was not registered");
    this.connectionListener(socket as unknown as Socket);
  }
}

function createOptions(
  context: TrustedSocketContext | null = HOST_CONTEXT,
) {
  return {
    resolveTrustedContext: () => context,
    logger: { error: vi.fn<(message: string, error: unknown) => void>() },
  };
}

function registerSocket(
  application: Parameters<typeof registerV2SocketHandlers>[1],
  context: TrustedSocketContext | null = HOST_CONTEXT,
): Readonly<{
  socket: FakeSocket;
  options: ReturnType<typeof createOptions>;
}> {
  const socket = new FakeSocket(`socket-${context?.userId ?? "anonymous"}`);
  const options = createOptions(context);
  registerV2SocketHandlers(
    socket as unknown as Socket,
    application,
    options,
  );
  return { socket, options };
}

function expectFailure(
  response: TransportResponse<unknown>,
  code: string,
): void {
  expect(response).toMatchObject({ ok: false, error: { code } });
}

function requireSuccess<T>(response: TransportResponse<T>): T {
  if (!response.ok) throw new Error(`Expected success, received ${response.error.code}`);
  return response.data;
}

describe("V2 Socket.IO event contract", () => {
  test("centralizes the complete V2 event namespace", () => {
    expect(V2_SOCKET_EVENTS).toEqual({
      SYNC: "v2:sync",
      BIG_TWO: "v2:big-two:action",
      LIST_ROOMS: "v2:lobby:list",
      CREATE_ROOM: "v2:room:create",
      GET_ROOM: "v2:room:get",
      JOIN_ROOM: "v2:room:join",
      LEAVE_ROOM: "v2:room:leave",
      TAKE_SEAT: "v2:room:take-seat",
      LEAVE_SEAT: "v2:room:leave-seat",
      BECOME_SPECTATOR: "v2:room:spectate",
      SET_READY: "v2:room:set-ready",
      SET_SPECTATOR_SHARING: "v2:preferences:spectator-sharing",
      RESET_SPECTATOR_SHARING: "v2:preferences:reset-spectator-sharing",
      GET_SCORE: "v2:score:get",
      SET_SCORE_VISIBILITY: "v2:preferences:score-visibility",
      RESET_SCORE: "v2:score:reset",
      TRANSFER_HOST: "v2:room:transfer-host",
      CHANGE_SELECTED_GAME: "v2:room:change-game",
      UPDATE_PRE_GAME_CONFIG: "v2:room:update-config",
    });

    const { socket } = registerSocket(createV2Platform());
    expect([...socket.listeners.keys()].sort()).toEqual(
      [...Object.values(V2_SOCKET_EVENTS), "v2:mahjong:action", "v2:blackjack:action"].sort(),
    );
  });

  test("sharing requires an authenticated owner and an exact boolean payload", () => {
    const app = createV2Platform();
    const { socket } = registerSocket(app);
    const event = V2_SOCKET_EVENTS.SET_SPECTATOR_SHARING;
    const request = { roomId: "table", enabled: true };
    app.createRoom({ ...HOST_CONTEXT, roomId: "table", roomName: "Table" });
    expectFailure(registerSocket(app, null).socket.request(event, request), "AUTHENTICATION_REQUIRED");
    expectFailure(socket.request(event, { ...request, userId: "victim" }), "INVALID_REQUEST");
    expectFailure(socket.request(event, { ...request, enabled: "true" }), "INVALID_REQUEST");
    expect(app.sync(HOST_CONTEXT).room?.spectatorSharing).toBe(false);
    app.dispose();
  });

  test("reset only removes the authenticated account's preference without requiring a room", () => {
    const app = createV2Platform();
    const victim = { ...HOST_CONTEXT, userId: "victim" };
    app.createRoom({ ...victim, roomId: "victim-room", roomName: "Table" });
    app.setSpectatorSharing({ ...victim, roomId: "victim-room", enabled: true });
    const { socket } = registerSocket(app);
    const reset = V2_SOCKET_EVENTS.RESET_SPECTATOR_SHARING;
    expectFailure(registerSocket(app, null).socket.request(reset, {}), "AUTHENTICATION_REQUIRED");
    expectFailure(socket.request(reset, { userId: victim.userId }), "INVALID_REQUEST");
    expect(requireSuccess(socket.request(reset, {}))).toEqual({ reset: true });
    expect(app.sync(victim).room?.spectatorSharing).toBe(true);
    expect(requireSuccess(registerSocket(app, victim).socket.request(reset, {}))).toEqual({ reset: true });
    expect(app.sync(victim).room?.spectatorSharing).toBe(false);
    app.dispose();
  });

  test("valid listRooms returns a transport-safe success response", () => {
    const { socket } = registerSocket(createV2Platform());

    const response = socket.request<LobbySnapshot>(V2_SOCKET_EVENTS.LIST_ROOMS, {});

    expect(response).toEqual({
      ok: true,
      data: { guildId: "trusted-guild", rooms: [] },
    });
    expect(JSON.parse(JSON.stringify(response))).toEqual(response);
  });

  test("valid createRoom uses only trusted identity and guild context", () => {
    const application = createV2Platform();
    const createRoom = vi.spyOn(application, "createRoom");
    const { socket } = registerSocket(application);

    const response = socket.request<RoomSnapshot>(V2_SOCKET_EVENTS.CREATE_ROOM, {
      roomId: "room-1",
      roomName: "Room One",
    });

    expect(createRoom).toHaveBeenCalledWith({
      guildId: "trusted-guild",
      userId: "trusted-host",
      displayName: "Trusted Host",
      roomId: "room-1",
      roomName: "Room One",
    });
    expect(requireSuccess(response).hostUserId).toBe("trusted-host");
  });

  test("client payload cannot override the trusted user ID", () => {
    const application = createV2Platform();
    const createRoom = vi.spyOn(application, "createRoom");
    const { socket } = registerSocket(application);

    const response = socket.request(V2_SOCKET_EVENTS.CREATE_ROOM, {
      roomId: "room-1",
      roomName: "Room One",
      userId: "attacker-selected-user",
    });

    expectFailure(response, "INVALID_REQUEST");
    expect(createRoom).not.toHaveBeenCalled();
  });

  test("client payload cannot override the trusted guild ID", () => {
    const application = createV2Platform();
    const listRooms = vi.spyOn(application, "listRooms");
    const { socket } = registerSocket(application);

    const rejected = socket.request(V2_SOCKET_EVENTS.LIST_ROOMS, {
      guildId: "attacker-selected-guild",
    });
    expectFailure(rejected, "INVALID_REQUEST");
    expect(listRooms).not.toHaveBeenCalled();

    socket.request(V2_SOCKET_EVENTS.LIST_ROOMS, {});
    expect(listRooms).toHaveBeenCalledWith({ guildId: "trusted-guild" });
  });

  test("production's unavailable context resolver fails closed", () => {
    const application = createV2Platform();
    const listRooms = vi.spyOn(application, "listRooms");
    const socket = new FakeSocket("production-like-socket");
    registerV2SocketHandlers(
      socket as unknown as Socket,
      application,
      {
        resolveTrustedContext: unavailableTrustedSocketContext,
        logger: { error: vi.fn() },
      },
    );

    const response = socket.request(V2_SOCKET_EVENTS.LIST_ROOMS, {});

    expectFailure(response, "AUTHENTICATION_REQUIRED");
    expect(listRooms).not.toHaveBeenCalled();
  });
});

describe("V2 Socket.IO payload validation", () => {
  test("malformed createRoom payload is rejected before application mutation", () => {
    const application = createV2Platform();
    const createRoom = vi.spyOn(application, "createRoom");
    const { socket } = registerSocket(application);

    const response = socket.request(V2_SOCKET_EVENTS.CREATE_ROOM, {
      roomId: "room-1",
    });

    expectFailure(response, "INVALID_REQUEST");
    expect(createRoom).not.toHaveBeenCalled();
    expect(application.listRooms({ guildId: "trusted-guild" }).rooms).toEqual([]);
  });

  test("setReady rejects a non-boolean ready value", () => {
    const application = createV2Platform();
    const setReady = vi.spyOn(application, "setReady");
    const { socket } = registerSocket(application);

    const response = socket.request(V2_SOCKET_EVENTS.SET_READY, {
      roomId: "room-1",
      ready: "true",
    });

    expectFailure(response, "INVALID_REQUEST");
    expect(setReady).not.toHaveBeenCalled();
  });

  test("joinRoom rejects an invalid join preference", () => {
    const application = createV2Platform();
    const joinRoom = vi.spyOn(application, "joinRoom");
    const { socket } = registerSocket(application);

    const response = socket.request(V2_SOCKET_EVENTS.JOIN_ROOM, {
      roomId: "room-1",
      preference: "TAKE_ANY_SEAT",
    });

    expectFailure(response, "INVALID_REQUEST");
    expect(joinRoom).not.toHaveBeenCalled();
  });

  test.each([
    ["missing roomId", V2_SOCKET_EVENTS.TAKE_SEAT, {}],
    ["zero seat", V2_SOCKET_EVENTS.TAKE_SEAT, { roomId: "room-1", seatNumber: 0 }],
    ["fractional seat", V2_SOCKET_EVENTS.TAKE_SEAT, { roomId: "room-1", seatNumber: 2.5 }],
    ["string seat", V2_SOCKET_EVENTS.TAKE_SEAT, { roomId: "room-1", seatNumber: "2" }],
    ["null seat", V2_SOCKET_EVENTS.TAKE_SEAT, { roomId: "room-1", seatNumber: null }],
    ["forged occupant", V2_SOCKET_EVENTS.TAKE_SEAT, { roomId: "room-1", seatNumber: 2, userId: "other" }],
    ["empty roomId", V2_SOCKET_EVENTS.GET_ROOM, { roomId: "   " }],
    [
      "missing target host ID",
      V2_SOCKET_EVENTS.TRANSFER_HOST,
      { roomId: "room-1" },
    ],
    [
      "non-string game ID",
      V2_SOCKET_EVENTS.CHANGE_SELECTED_GAME,
      { roomId: "room-1", gameId: 42 },
    ],
  ])("rejects %s", (_label, event, payload) => {
    const { socket } = registerSocket(createV2Platform());

    const response = socket.request(event, payload);

    expectFailure(response, "INVALID_REQUEST");
  });

  test.each([
    ["array root", []],
    ["NaN", { value: Number.NaN }],
    ["Infinity", { value: Number.POSITIVE_INFINITY }],
    ["undefined", { value: undefined }],
    ["function", { value: () => undefined }],
    ["symbol", { value: Symbol("not-json") }],
    ["bigint", { value: 1n }],
    ["class instance", { value: new Date(0) }],
    ["symbol key", { [Symbol("not-json-key")]: "value" }],
  ])("updatePreGameConfig rejects %s", (_label, configuration) => {
    const application = createV2Platform();
    const updateConfig = vi.spyOn(application, "updatePreGameConfig");
    const { socket } = registerSocket(application);

    const response = socket.request(V2_SOCKET_EVENTS.UPDATE_PRE_GAME_CONFIG, {
      roomId: "room-1",
      configuration,
    });

    expectFailure(response, "INVALID_REQUEST");
    expect(updateConfig).not.toHaveBeenCalled();
  });

  test("Professional is selectable and invalid levels cannot replace it over the socket", () => {
    const { socket } = registerSocket(createV2Platform());
    const roomId = "room-1";
    requireSuccess(socket.request(V2_SOCKET_EVENTS.CREATE_ROOM, { roomId, roomName: "Table" }));
    const select = (botLevel: string) => socket.request<RoomSnapshot>(
      V2_SOCKET_EVENTS.UPDATE_PRE_GAME_CONFIG, { roomId, configuration: { botLevel } },
    );
    requireSuccess(select("hard"));
    requireSuccess(select("professional"));
    expectFailure(select("unknown"), "INVALID_OPERATION");
    const room = requireSuccess(socket.request<RoomSnapshot>(V2_SOCKET_EVENTS.GET_ROOM, { roomId }));
    expect(room.preGameConfiguration).toEqual({ botLevel: "professional" });
  });

  test("updatePreGameConfig rejects circular objects", () => {
    const application = createV2Platform();
    const updateConfig = vi.spyOn(application, "updatePreGameConfig");
    const { socket } = registerSocket(application);
    const configuration: Record<string, unknown> = {};
    configuration.self = configuration;

    const response = socket.request(V2_SOCKET_EVENTS.UPDATE_PRE_GAME_CONFIG, {
      roomId: "room-1",
      configuration,
    });

    expectFailure(response, "INVALID_REQUEST");
    expect(updateConfig).not.toHaveBeenCalled();
  });
});

describe("V2 Socket.IO response and lifecycle boundaries", () => {
  test("explicit leave releases membership so the same user can create another Room", () => {
    const application = createV2Platform();
    const { socket } = registerSocket(application);

    requireSuccess(socket.request<RoomSnapshot>(V2_SOCKET_EVENTS.CREATE_ROOM, {
      roomId: "room-1",
      roomName: "First Room",
    }));
    const leaveResponse = socket.request<LeaveRoomResult>(V2_SOCKET_EVENTS.LEAVE_ROOM, {
      roomId: "room-1",
    });

    expect(requireSuccess(leaveResponse)).toEqual({ roomRemoved: true, room: null });
    expect(requireSuccess(socket.request<RoomSnapshot>(V2_SOCKET_EVENTS.CREATE_ROOM, {
      roomId: "room-2",
      roomName: "Second Room",
    })).roomId).toBe("room-2");
  });

  test("explicit leave releases a seat so the same user can rejoin that Room", () => {
    const application = createV2Platform();
    const host = registerSocket(application);
    requireSuccess(host.socket.request<RoomSnapshot>(V2_SOCKET_EVENTS.CREATE_ROOM, {
      roomId: "room-1",
      roomName: "Shared Room",
    }));
    const guestContext: TrustedSocketContext = {
      userId: "trusted-guest",
      guildId: "trusted-guild",
      displayName: "Trusted Guest",
    };
    const guest = registerSocket(application, guestContext);

    const joined = requireSuccess(guest.socket.request<RoomSnapshot>(V2_SOCKET_EVENTS.JOIN_ROOM, {
      roomId: "room-1",
      preference: "AUTO_SEAT",
    }));
    expect(joined.members.some((member) => member.userId === guestContext.userId)).toBe(true);

    const leaveResponse = guest.socket.request<LeaveRoomResult>(V2_SOCKET_EVENTS.LEAVE_ROOM, {
      roomId: "room-1",
    });
    expect(requireSuccess(leaveResponse).roomRemoved).toBe(false);

    const rejoined = requireSuccess(guest.socket.request<RoomSnapshot>(V2_SOCKET_EVENTS.JOIN_ROOM, {
      roomId: "room-1",
      preference: "AUTO_SEAT",
    }));
    expect(rejoined.members.find((member) => member.userId === guestContext.userId)?.seatNumber).toBe(2);

    requireSuccess(guest.socket.request<LeaveRoomResult>(V2_SOCKET_EVENTS.LEAVE_ROOM, {
      roomId: "room-1",
    }));
    const createdAfterSecondLeave = requireSuccess(guest.socket.request<RoomSnapshot>(
      V2_SOCKET_EVENTS.CREATE_ROOM,
      { roomId: "room-2", roomName: "Guest Room" },
    ));
    expect(createdAfterSecondLeave.hostUserId).toBe(guestContext.userId);
  });

  test("known PlatformApplicationError codes remain distinguishable", () => {
    const { socket } = registerSocket(createV2Platform());

    const response = socket.request(V2_SOCKET_EVENTS.GET_ROOM, {
      roomId: "missing-room",
    });

    expectFailure(response, "ROOM_NOT_FOUND");
  });

  test("unexpected errors map to INTERNAL_ERROR without leaking details", () => {
    const application = createV2Platform();
    const internalError = new Error("secret database or stack detail");
    vi.spyOn(application, "listRooms").mockImplementation(() => {
      throw internalError;
    });
    const { socket, options } = registerSocket(application);

    const response = socket.request(V2_SOCKET_EVENTS.LIST_ROOMS, {});

    expect(response).toEqual({
      ok: false,
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected server error occurred",
      },
    });
    expect(JSON.stringify(response)).not.toContain("secret database");
    expect(JSON.stringify(response)).not.toContain("stack");
    expect(options.logger.error).toHaveBeenCalledWith(
      expect.stringContaining(V2_SOCKET_EVENTS.LIST_ROOMS),
      "Internal error (details omitted to protect player data)",
    );
    expect(JSON.stringify(options.logger.error.mock.calls)).not.toContain("secret database");
  });

  test("Room and Lobby responses remain plain JSON-safe snapshots", () => {
    const application = createV2Platform();
    const { socket } = registerSocket(application);

    const roomResponse = socket.request<RoomSnapshot>(
      V2_SOCKET_EVENTS.CREATE_ROOM,
      { roomId: "room-1", roomName: "Room One" },
    );
    const lobbyResponse = socket.request<LobbySnapshot>(
      V2_SOCKET_EVENTS.LIST_ROOMS,
      {},
    );

    expect(JSON.parse(JSON.stringify(roomResponse))).toEqual(roomResponse);
    expect(JSON.parse(JSON.stringify(lobbyResponse))).toEqual(lobbyResponse);
    expect("leave" in requireSuccess(roomResponse)).toBe(false);
  });

  test("socket disconnect does not invoke explicit Room leave", () => {
    const application = createV2Platform();
    const leaveRoom = vi.spyOn(application, "leaveRoom");
    const { socket } = registerSocket(application);

    expect(socket.listeners.has("disconnect")).toBe(false);
    expect(socket.listeners.has("disconnecting")).toBe(false);
    socket.trigger("disconnect");
    socket.trigger("disconnecting");

    expect(leaveRoom).not.toHaveBeenCalled();
  });

  test("one injected PlatformApplication instance serves multiple sockets", () => {
    const application = createV2Platform();
    const server = new FakeServer();
    const contexts = new Map<string, TrustedSocketContext>([
      ["socket-a", HOST_CONTEXT],
      [
        "socket-b",
        {
          userId: "trusted-second",
          guildId: "trusted-guild",
          displayName: "Trusted Second",
        },
      ],
    ]);
    registerV2SocketAdapter(
      server as unknown as Server,
      application,
      {
        resolveTrustedContext: (socket) => contexts.get(socket.id) ?? null,
        logger: { error: vi.fn() },
      },
    );
    const socketA = new FakeSocket("socket-a");
    const socketB = new FakeSocket("socket-b");
    server.connect(socketA);
    server.connect(socketB);

    socketA.request(V2_SOCKET_EVENTS.CREATE_ROOM, {
      roomId: "shared-room",
      roomName: "Shared Room",
    });
    const response = socketB.request<LobbySnapshot>(
      V2_SOCKET_EVENTS.LIST_ROOMS,
      {},
    );

    expect(requireSuccess(response).rooms.map((room) => room.roomId)).toEqual([
      "shared-room",
    ]);
  });

  test("adapter source depends on the application port, not Room/Lobby domain classes", () => {
    const adapterSource = readFileSync(
      resolve(
        process.cwd(),
        "server/src/platform/transport/socket/socketAdapter.ts",
      ),
      "utf8",
    );

    expect(adapterSource).not.toContain("/domain");
    expect(adapterSource).not.toMatch(/\bnew\s+(Room|Lobby)\b/);
  });
});

test("final ranking skip accepts only the exact authenticated request payload", async () => {
  const { parseMahjongRequest } = await import("../../server/src/platform/transport/socket/validation");
  const request = {roomId:"room",runtimeId:"runtime",handNumber:4,revision:20,action:{kind:"skipFinalRanking"}};
  expect(parseMahjongRequest(request)).toEqual(request);
  expect(()=>parseMahjongRequest({...request,action:{kind:"skipFinalRanking",seat:1}})).toThrow();
});

test("account score commands authenticate identity, reject target/amount fields, and guard resets across guilds", () => {
  const scores = new ScoreService();
  const app = createV2Platform(scores);
  scores.begin("runtime", 1, [HOST_CONTEXT.userId, "other"]);
  scores.settle("runtime", 1, new Map([[HOST_CONTEXT.userId, 120n], ["other", -400n]]));
  const {socket} = registerSocket(app);
  const stranger = registerSocket(app, {...HOST_CONTEXT,userId:"other"}).socket;
  const anonymous = registerSocket(app,null).socket;
  for (const event of [V2_SOCKET_EVENTS.GET_SCORE,V2_SOCKET_EVENTS.RESET_SCORE]) {
    expectFailure(anonymous.request(event,{}),"AUTHENTICATION_REQUIRED");
    expectFailure(socket.request(event,{userId:"other"}),"INVALID_REQUEST");
    expectFailure(socket.request(event,{score:"100000"}),"INVALID_REQUEST");
  }
  expect(requireSuccess(socket.request(V2_SOCKET_EVENTS.GET_SCORE,{}))).toEqual({score:"1.2",canReset:true, scorePublic: true});
  expect(requireSuccess(stranger.request(V2_SOCKET_EVENTS.GET_SCORE,{}))).toEqual({score:"-4",canReset:true, scorePublic: true});
  app.createRoom({...HOST_CONTEXT,guildId:"another-guild",roomId:"r",roomName:"Room"});
  expectFailure(socket.request(V2_SOCKET_EVENTS.RESET_SCORE,{}),"INVALID_OPERATION");
  app.leaveRoom({...HOST_CONTEXT,guildId:"another-guild",roomId:"r"});
  expect(requireSuccess(socket.request(V2_SOCKET_EVENTS.RESET_SCORE,{}))).toEqual({score:"0",canReset:true, scorePublic: true});
  expect(requireSuccess(stranger.request(V2_SOCKET_EVENTS.GET_SCORE,{}))).toEqual({score:"-4",canReset:true, scorePublic: true});
  app.dispose();
});

test("score visibility toggle permits only exact authenticated boolean and never a target account", () => {
  const app=createV2Platform();
  const {socket}=registerSocket(app);
  const stranger=registerSocket(app,{...HOST_CONTEXT,userId:"stranger"}).socket;
  const anon=registerSocket(app,null).socket;
  const event=V2_SOCKET_EVENTS.SET_SCORE_VISIBILITY;
  expectFailure(anon.request(event,{scorePublic:false}),"AUTHENTICATION_REQUIRED");
  for (const payload of [{},{scorePublic:"false"},{scorePublic:false,userId:"stranger"},{scorePublic:true,guildId:"other"}]) {
    expectFailure(socket.request(event,payload),"INVALID_REQUEST");
  }
  expect(requireSuccess(socket.request(event,{scorePublic:false}))).toEqual({scorePublic:false});
  expect(requireSuccess(socket.request(V2_SOCKET_EVENTS.GET_SCORE,{}))).toMatchObject({scorePublic:false});
  expect(requireSuccess(stranger.request(V2_SOCKET_EVENTS.GET_SCORE,{}))).toMatchObject({scorePublic:true});
  app.dispose();
});


describe("Blackjack individual seat socket commands", () => {
  test("authenticated owner may add and release specified seat only, while other users are preserved", () => {
    const app = new PlatformApplication([blackjackRegistration()]);
    const host = registerSocket(app).socket;
    const other = registerSocket(app, {...HOST_CONTEXT, userId:"guest",displayName:"Guest"}).socket;
    const roomId = "multi";
    requireSuccess(host.request(V2_SOCKET_EVENTS.CREATE_ROOM,{roomId,roomName:"Multi",gameId:"blackjack"}));
    requireSuccess(other.request(V2_SOCKET_EVENTS.JOIN_ROOM,{roomId,preference:"AUTO_SEAT"}));
    const added=requireSuccess(host.request<RoomSnapshot>(V2_SOCKET_EVENTS.TAKE_SEAT,{roomId,seatNumber:6}));
    expect(added.seats.filter(seat=>seat.userId===HOST_CONTEXT.userId).map(s=>s.seatNumber)).toEqual([1,6]);
    const lobby=requireSuccess(host.request<LobbySnapshot>(V2_SOCKET_EVENTS.LIST_ROOMS,{}));
    expect(lobby.rooms[0]).toMatchObject({occupiedSeatCount:3,seatedHumanCount:2,seatCapacity:6});
    expectFailure(other.request(V2_SOCKET_EVENTS.LEAVE_SEAT,{roomId,seatNumber:6}),"INVALID_OPERATION");
    expectFailure(host.request(V2_SOCKET_EVENTS.LEAVE_SEAT,{roomId}),"INVALID_REQUEST");
    expectFailure(host.request(V2_SOCKET_EVENTS.LEAVE_SEAT,{roomId,seatNumber:6,userId:"guest"}),"INVALID_REQUEST");
    expectFailure(registerSocket(app,null).socket.request(V2_SOCKET_EVENTS.LEAVE_SEAT,{roomId,seatNumber:6}),"AUTHENTICATION_REQUIRED");
    const released=requireSuccess(host.request<RoomSnapshot>(V2_SOCKET_EVENTS.LEAVE_SEAT,{roomId,seatNumber:6}));
    expect(released.seats[5].userId).toBeNull();
    expect(released.seats[0].userId).toBe(HOST_CONTEXT.userId);
    expect(released.seats[1].userId).toBe("guest");
  });
});

test("create and switch commands accept draft configuration atomically and reject malformed JSON",()=>{
  const app=new PlatformApplication<V2GameView>([bigTwoRegistration,blackjackRegistration()]);
  try {
    const {socket}=registerSocket(app);
    expectFailure(socket.request(V2_SOCKET_EVENTS.CREATE_ROOM,{roomId:"draft",roomName:"Draft",gameId:"blackjack",configuration:[]}),"INVALID_REQUEST");
    expectFailure(socket.request(V2_SOCKET_EVENTS.CREATE_ROOM,{roomId:"draft",roomName:"Draft",gameId:"blackjack",configuration:{deckCount:3}}),"INVALID_OPERATION");
    const room=requireSuccess(socket.request<RoomSnapshot>(V2_SOCKET_EVENTS.CREATE_ROOM,{roomId:"draft",roomName:"Draft",gameId:"blackjack",configuration:{deckCount:4,insurance:false,sideBets:true}}));
    expect(room.preGameConfiguration).toEqual({deckCount:4,insurance:false,sideBets:true});
    expectFailure(socket.request(V2_SOCKET_EVENTS.CHANGE_SELECTED_GAME,{roomId:"draft",gameId:"big-two",configuration:{botLevel:"invalid"}}),"INVALID_OPERATION");
    expect(requireSuccess(socket.request<RoomSnapshot>(V2_SOCKET_EVENTS.GET_ROOM,{roomId:"draft"})).selectedGame.gameId).toBe("blackjack");
    const updated=requireSuccess(socket.request<RoomSnapshot>(V2_SOCKET_EVENTS.CHANGE_SELECTED_GAME,{roomId:"draft",gameId:"big-two",configuration:{botLevel:"easy"}}));
    expect(updated.selectedGame.gameId).toBe("big-two");
    expect(updated.preGameConfiguration).toEqual({botLevel:"easy"});
  } finally {app.dispose();}
});
