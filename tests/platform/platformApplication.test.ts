import { blackjackRegistration } from "../../server/src/games/blackjack/runtime/blackjackGame";
import type { V2GameView } from "../../shared/platform/v2GameView";
import { createV2Platform } from "../../server/src/platform/attachV2Platform";
import { BIG_TWO_GAME_DEFINITION, bigTwoRegistration } from "../../server/src/games/big-two/runtime/bigTwoGame";
import { idleRuntime } from "../fixtures/runtime";
import { describe, expect, test, vi } from "vitest";
import {
  PlatformApplication,
  PlatformApplicationError,
  type PlatformApplicationErrorCode,
} from "../../server/src/platform/application";
import { toRoomSnapshot } from "../../server/src/platform/application/snapshots";
import {
  Lobby,
  Room,
  type GameDefinition,
  type GameRuntime,
} from "../../server/src/platform/domain";

const TWO_SEAT_TEST_GAME: GameDefinition = {
  gameId: "test-two-seat",
  displayName: "Two Seat Test Definition",
  minHumanPlayers: 1,
  maxPlayers: 2,
};

function createRoom(
  application: PlatformApplication,
  overrides: Partial<Parameters<PlatformApplication["createRoom"]>[0]> = {},
) {
  return application.createRoom({
    guildId: "guild-a",
    roomId: "room-1",
    roomName: "Room One",
    userId: "host",
    displayName: "Host",
    ...overrides,
  });
}

function getLobbyRegistry(application: PlatformApplication): Map<string, Lobby> {
  return (
    application as unknown as {
      readonly lobbiesByGuildId: Map<string, Lobby>;
    }
  ).lobbiesByGuildId;
}

function getDomainRoom(application: PlatformApplication): Room {
  const room = getLobbyRegistry(application).get("guild-a")?.findRoom("room-1");
  if (!room) throw new Error("Expected test Room to exist");
  return room;
}

function expectApplicationError(
  operation: () => unknown,
  code: PlatformApplicationErrorCode,
): void {
  let caught: unknown;
  try {
    operation();
  } catch (error) {
    caught = error;
  }

  expect(caught).toBeInstanceOf(PlatformApplicationError);
  expect((caught as PlatformApplicationError).code).toBe(code);
}

describe("guild-scoped Lobby registry", () => {
  test("first Room creation resolves the correct guild Lobby", () => {
    const application = createV2Platform();

    createRoom(application);

    expect(application.listRooms({ guildId: "guild-a" })).toMatchObject({
      guildId: "guild-a",
      rooms: [{ roomId: "room-1" }],
    });
    expect(application.listRooms({ guildId: "guild-b" })).toEqual({
      guildId: "guild-b",
      rooms: [],
    });
  });

  test("listing an unseen guild is read-only and does not persist a Lobby", () => {
    const application = createV2Platform();

    expect(application.listRooms({ guildId: "unseen-guild" })).toEqual({
      guildId: "unseen-guild",
      rooms: [],
    });
    expect(getLobbyRegistry(application).has("unseen-guild")).toBe(false);
  });

  test("multiple Rooms can exist in one guild", () => {
    const application = createV2Platform();
    createRoom(application);
    createRoom(application, {
      roomId: "room-2",
      roomName: "Room Two",
      userId: "other-host",
      displayName: "Other Host",
    });

    expect(
      application.listRooms({ guildId: "guild-a" }).rooms.map((room) => room.roomId),
    ).toEqual(["room-1", "room-2"]);
  });

  test("different guilds maintain independent Lobbies", () => {
    const application = createV2Platform();
    createRoom(application, { guildId: "guild-a", roomId: "same-room" });
    createRoom(application, { guildId: "guild-b", roomId: "same-room" });

    expect(application.listRooms({ guildId: "guild-a" }).rooms).toHaveLength(1);
    expect(application.listRooms({ guildId: "guild-b" }).rooms).toHaveLength(1);
  });

  test("the same user cannot belong to two Rooms in one guild", () => {
    const application = createV2Platform();
    createRoom(application);
    createRoom(application, {
      roomId: "room-2",
      roomName: "Room Two",
      userId: "other-host",
      displayName: "Other Host",
    });

    expectApplicationError(
      () =>
        application.joinRoom({
          guildId: "guild-a",
          roomId: "room-2",
          userId: "host",
          displayName: "Host",
          preference: "SPECTATE",
        }),
      "ALREADY_IN_ROOM",
    );
  });

  test("the same user may independently belong to Rooms in different guilds", () => {
    const application = createV2Platform();
    createRoom(application, { guildId: "guild-a" });
    createRoom(application, { guildId: "guild-b", roomId: "room-b" });

    expect(application.getRoom({ guildId: "guild-a", roomId: "room-1" }).hostUserId).toBe(
      "host",
    );
    expect(application.getRoom({ guildId: "guild-b", roomId: "room-b" }).hostUserId).toBe(
      "host",
    );
  });
});

describe("transport-safe snapshots", () => {
  test("createRoom returns a Room snapshot instead of a domain Room", () => {
    const application = createV2Platform();

    const snapshot = createRoom(application);

    expect(snapshot).not.toBeInstanceOf(Room);
    expect(snapshot).toMatchObject({
      roomId: "room-1",
      name: "Room One",
      status: "WAITING",
      hostUserId: "host",
      selectedGame: {
        gameId: "big-two",
        displayName: "Big Two",
        minHumanPlayers: 1,
        maxPlayers: 4,
      },
      canStart: false,
      hasActiveGame: false,
      activeGameGameId: null,
    });
    expect("leave" in snapshot).toBe(false);
    expect("activeGame" in snapshot).toBe(false);
  });

  test("listRooms returns Lobby summaries with UI-safe counts", () => {
    const application = createV2Platform();
    createRoom(application);
    application.joinRoom({
      guildId: "guild-a",
      roomId: "room-1",
      userId: "watcher",
      displayName: "Watcher",
      preference: "SPECTATE",
    });

    const snapshot = application.listRooms({ guildId: "guild-a" });

    expect(snapshot).not.toBeInstanceOf(Lobby);
    expect(snapshot.rooms).toEqual([
      {
        roomId: "room-1",
        name: "Room One",
        status: "WAITING",
        hostUserId: "host",
        selectedGame: {
          gameId: "big-two",
          displayName: "Big Two",
          minHumanPlayers: 1,
          maxPlayers: 4,
        },
        seatedHumanCount: 1,
        seatCapacity: 4,
        spectatorCount: 1,
        totalHumanMemberCount: 2,
        canStart: false,
        hasActiveGame: false,
      },
    ]);
  });

  test("Room snapshot contains deterministic member, seat, and spectator data", () => {
    const application = createV2Platform();
    createRoom(application);
    application.joinRoom({
      guildId: "guild-a",
      roomId: "room-1",
      userId: "second",
      displayName: "Second",
      preference: "AUTO_SEAT",
    });
    const snapshot = application.joinRoom({
      guildId: "guild-a",
      roomId: "room-1",
      userId: "watcher",
      displayName: "Watcher",
      preference: "SPECTATE",
    });

    expect(snapshot.members.map((member) => member.userId)).toEqual([
      "host",
      "second",
      "watcher",
    ]);
    expect(snapshot.seats).toEqual([
      { seatNumber: 1, userId: "host" },
      { seatNumber: 2, userId: "second" },
      { seatNumber: 3, userId: null },
      { seatNumber: 4, userId: null },
    ]);
    expect(snapshot.spectators.map((member) => member.userId)).toEqual(["watcher"]);
  });

  test("Room snapshots expose current start eligibility", () => {
    const application = createV2Platform();
    createRoom(application);

    const snapshot = application.setReady({
      guildId: "guild-a",
      roomId: "room-1",
      userId: "host",
      ready: true,
    });

    expect(snapshot.canStart).toBe(true);
    expect(snapshot.status).toBe("WAITING");
    expect(snapshot.hasActiveGame).toBe(false);
  });

  test("snapshots pass through JSON serialization without losing data", () => {
    const application = createV2Platform();
    createRoom(application);
    const snapshot = application.updatePreGameConfig({
      guildId: "guild-a",
      roomId: "room-1",
      userId: "host",
      configuration: { nested: { enabled: true }, labels: ["one", "two"] },
    });

    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot);
    expect(JSON.parse(JSON.stringify(application.listRooms({ guildId: "guild-a" })))).toEqual(
      application.listRooms({ guildId: "guild-a" }),
    );
  });

  test("snapshot objects cannot mutate authoritative domain state", () => {
    const application = createV2Platform();
    const snapshot = createRoom(application);

    (snapshot.members[0] as { displayName: string }).displayName = "Tampered";
    (snapshot.seats[0] as { userId: string | null }).userId = "intruder";

    const fresh = application.getRoom({ guildId: "guild-a", roomId: "room-1" });
    expect(fresh.members[0].displayName).toBe("Host");
    expect(fresh.seats[0].userId).toBe("host");
  });

  test("an active runtime is summarized without exposing its object or private state", () => {
    interface PrivateRuntime extends GameRuntime {
      readonly secret: string;
    }

    const domainRoom = new Room({
      roomId: "active-room",
      name: "Active Room",
      creator: { memberId: "host", displayName: "Host" },
      selectedGame: BIG_TWO_GAME_DEFINITION,
    });
    domainRoom.setReady("host", true);
    const runtime: PrivateRuntime = {
      ...idleRuntime,
      secret: "private-game-state",
    };
    domainRoom.activateGame(runtime);

    const snapshot = toRoomSnapshot(domainRoom);

    expect(snapshot.hasActiveGame).toBe(true);
    expect(snapshot.activeGameGameId).toBe("big-two");
    expect("activeGame" in snapshot).toBe(false);
    expect(JSON.stringify(snapshot)).not.toContain("private-game-state");
  });
});

describe("Room application commands", () => {
  test("joinRoom updates the authoritative Room snapshot", () => {
    const application = createV2Platform();
    createRoom(application);

    const snapshot = application.joinRoom({
      guildId: "guild-a",
      roomId: "room-1",
      userId: "second",
      displayName: "Second",
      preference: "AUTO_SEAT",
    });

    expect(snapshot.members.map((member) => member.userId)).toEqual(["host", "second"]);
    expect(snapshot.seats[1].userId).toBe("second");
  });

  test("takeSeat moves a spectator into an available Room seat", () => {
    const application = createV2Platform();
    createRoom(application);
    application.joinRoom({
      guildId: "guild-a",
      roomId: "room-1",
      userId: "watcher",
      displayName: "Watcher",
      preference: "SPECTATE",
    });

    const snapshot = application.takeSeat({
      guildId: "guild-a",
      roomId: "room-1",
      userId: "watcher",
    });

    expect(snapshot.members.find((member) => member.userId === "watcher")).toMatchObject({
      role: "SEATED_PLAYER",
      seatNumber: 2,
    });
  });

  test("takeSeat with a specific vacant seat directly moves a waiting seated member", () => {
    const application = createV2Platform();
    try {
      createRoom(application);
      const cmd = {guildId:"guild-a",roomId:"room-1",userId:"host"};
      application.joinRoom({...cmd,userId:"second",displayName:"Second",preference:"AUTO_SEAT"});
      application.setReady({...cmd,userId:"second",ready:true});
      application.setReady({...cmd,ready:true});
      const before = application.getRoom(cmd);
      expect(before.startsAt).toBeTruthy();

      expectApplicationError(() => application.takeSeat({...cmd,seatNumber:2}),"SEAT_UNAVAILABLE");
      expectApplicationError(() => application.takeSeat({...cmd,seatNumber:5}),"SEAT_UNAVAILABLE");
      expectApplicationError(() => application.takeSeat(cmd),"INVALID_OPERATION");
      expect(application.getRoom(cmd).startsAt).toBe(before.startsAt);

      const snapshot = application.takeSeat({...cmd,seatNumber:4});
      expect(snapshot.seats.map(seat => seat.userId)).toEqual([null,"second",null,"host"]);
      expect(snapshot.hostUserId).toBe("host");
      expect(snapshot.readyUserIds).toEqual(["second"]);
      expect(snapshot.startsAt).toBeNull();
      expect(snapshot.members.find(member => member.userId === "host")).toMatchObject({role:"SEATED_PLAYER",seatNumber:4,ready:false});
    } finally { application.dispose(); }
  });

  test("becomeSpectator releases the user's seat and ready state", () => {
    const application = createV2Platform();
    createRoom(application);
    application.setReady({
      guildId: "guild-a",
      roomId: "room-1",
      userId: "host",
      ready: true,
    });

    const snapshot = application.becomeSpectator({
      guildId: "guild-a",
      roomId: "room-1",
      userId: "host",
    });

    expect(snapshot.spectators.map((member) => member.userId)).toEqual(["host"]);
    expect(snapshot.readyUserIds).toEqual([]);
  });

  test("setReady updates ready state and canStart for ready and unready", () => {
    const application = createV2Platform();
    createRoom(application);

    const ready = application.setReady({
      guildId: "guild-a",
      roomId: "room-1",
      userId: "host",
      ready: true,
    });
    const unready = application.setReady({
      guildId: "guild-a",
      roomId: "room-1",
      userId: "host",
      ready: false,
    });

    expect(ready.readyUserIds).toEqual(["host"]);
    expect(ready.canStart).toBe(true);
    expect(unready.readyUserIds).toEqual([]);
    expect(unready.canStart).toBe(false);
  });

  test("changeSelectedGame resolves a registered definition and applies seat overflow", () => {
    const application = new PlatformApplication([
      bigTwoRegistration,
      { definition: TWO_SEAT_TEST_GAME },
    ]);
    createRoom(application);
    for (const userId of ["second", "newest"]) {
      application.joinRoom({
        guildId: "guild-a",
        roomId: "room-1",
        userId,
        displayName: userId,
        preference: "AUTO_SEAT",
      });
    }

    const snapshot = application.changeSelectedGame({
      guildId: "guild-a",
      roomId: "room-1",
      userId: "host",
      gameId: "test-two-seat",
    });

    expect(snapshot.selectedGame.gameId).toBe("test-two-seat");
    expect(snapshot.seats).toHaveLength(2);
    expect(snapshot.spectators.map((member) => member.userId)).toEqual(["newest"]);
    expect(snapshot.hasActiveGame).toBe(false);
  });

  test("updatePreGameConfig deep-copies JSON data and resets readiness", () => {
    const application = createV2Platform();
    createRoom(application);
    application.setReady({
      guildId: "guild-a",
      roomId: "room-1",
      userId: "host",
      ready: true,
    });
    const configuration = { rules: { speed: 1 } };

    const snapshot = application.updatePreGameConfig({
      guildId: "guild-a",
      roomId: "room-1",
      userId: "host",
      configuration,
    });
    configuration.rules.speed = 9;

    expect(snapshot.preGameConfiguration).toEqual({ rules: { speed: 1 } });
    expect(snapshot.readyUserIds).toEqual([]);
    expect(
      application.getRoom({ guildId: "guild-a", roomId: "room-1" })
        .preGameConfiguration,
    ).toEqual({ rules: { speed: 1 } });
  });

  test("transferHost delegates manual transfer through the application API", () => {
    const application = createV2Platform();
    createRoom(application);
    application.joinRoom({
      guildId: "guild-a",
      roomId: "room-1",
      userId: "second",
      displayName: "Second",
      preference: "SPECTATE",
    });

    const snapshot = application.transferHost({
      guildId: "guild-a",
      roomId: "room-1",
      userId: "host",
      newHostUserId: "second",
    });

    expect(snapshot.hostUserId).toBe("second");
  });

  test("explicit host leave transfers host to the oldest remaining member", () => {
    const application = createV2Platform();
    createRoom(application);
    for (const userId of ["oldest", "newest"]) {
      application.joinRoom({
        guildId: "guild-a",
        roomId: "room-1",
        userId,
        displayName: userId,
        preference: "SPECTATE",
      });
    }

    const result = application.leaveRoom({
      guildId: "guild-a",
      roomId: "room-1",
      userId: "host",
    });

    expect(result.roomRemoved).toBe(false);
    expect(result.room?.hostUserId).toBe("oldest");
    expect(result.room?.status).toBe("WAITING");
  });

  test("an unknown runtime without leave support rejects leave without mutating its state", () => {
    const application = createV2Platform();
    createRoom(application);
    application.setReady({
      guildId: "guild-a",
      roomId: "room-1",
      userId: "host",
      ready: true,
    });
    const domainRoom = getDomainRoom(application);
    const runtime: GameRuntime & { readonly secret: string } = {
      ...idleRuntime,
      secret: "unchanged-private-state",
    };
    domainRoom.activateGame(runtime);
    const before = application.getRoom({ guildId: "guild-a", roomId: "room-1" });

    expectApplicationError(
      () =>
        application.leaveRoom({
          guildId: "guild-a",
          roomId: "room-1",
          userId: "host",
        }),
      "INVALID_OPERATION",
    );

    const after = application.getRoom({ guildId: "guild-a", roomId: "room-1" });
    expect(after.members).toEqual(before.members);
    expect(after.seats).toEqual(before.seats);
    expect(after.hostUserId).toBe(before.hostUserId);
    expect(domainRoom.activeGame).toBe(runtime);
    expect(runtime.secret).toBe("unchanged-private-state");
  });

  test("the final explicit leave removes the empty Room from its Lobby", () => {
    const application = createV2Platform();
    createRoom(application);

    const result = application.leaveRoom({
      guildId: "guild-a",
      roomId: "room-1",
      userId: "host",
    });

    expect(result).toEqual({ roomRemoved: true, room: null });
    expect(application.listRooms({ guildId: "guild-a" }).rooms).toEqual([]);
  });
});

describe("stable application errors", () => {
  test("missing Room lookup returns ROOM_NOT_FOUND", () => {
    const application = createV2Platform();

    expectApplicationError(
      () => application.getRoom({ guildId: "guild-a", roomId: "missing" }),
      "ROOM_NOT_FOUND",
    );
  });

  test("invalid membership and host operations have stable codes", () => {
    const application = createV2Platform();
    createRoom(application);
    application.joinRoom({
      guildId: "guild-a",
      roomId: "room-1",
      userId: "second",
      displayName: "Second",
      preference: "SPECTATE",
    });

    expectApplicationError(
      () =>
        application.setReady({
          guildId: "guild-a",
          roomId: "room-1",
          userId: "outsider",
          ready: true,
        }),
      "NOT_ROOM_MEMBER",
    );
    expectApplicationError(
      () =>
        application.changeSelectedGame({
          guildId: "guild-a",
          roomId: "room-1",
          userId: "second",
          gameId: "big-two",
        }),
      "NOT_HOST",
    );
  });

  test("seat capacity and game lookup failures have stable codes", () => {
    const application = new PlatformApplication([
      bigTwoRegistration,
      { definition: TWO_SEAT_TEST_GAME },
    ]);
    createRoom(application, { gameId: "test-two-seat" });
    application.joinRoom({
      guildId: "guild-a",
      roomId: "room-1",
      userId: "second",
      displayName: "Second",
      preference: "AUTO_SEAT",
    });
    application.joinRoom({
      guildId: "guild-a",
      roomId: "room-1",
      userId: "watcher",
      displayName: "Watcher",
      preference: "SPECTATE",
    });

    expectApplicationError(
      () =>
        application.takeSeat({
          guildId: "guild-a",
          roomId: "room-1",
          userId: "watcher",
        }),
      "SEAT_UNAVAILABLE",
    );
    expectApplicationError(
      () =>
        application.changeSelectedGame({
          guildId: "guild-a",
          roomId: "room-1",
          userId: "host",
          gameId: "not-registered",
        }),
      "INVALID_GAME",
    );
  });

  test("unexpected domain errors propagate without being disguised", () => {
    const application = createV2Platform();
    createRoom(application);
    const domainRoom = getDomainRoom(application);
    const unexpectedError = new TypeError("unexpected domain failure");
    vi.spyOn(domainRoom, "leave").mockImplementation(() => {
      throw unexpectedError;
    });

    let caught: unknown;
    try {
      application.leaveRoom({
        guildId: "guild-a",
        roomId: "room-1",
        userId: "host",
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBe(unexpectedError);
    expect(caught).not.toBeInstanceOf(PlatformApplicationError);
  });
});

describe("atomic draft room configuration", () => {
  test("invalid creation leaves no Room or snapshot; valid creation publishes selected settings", () => {
    const app=new PlatformApplication<V2GameView>([bigTwoRegistration,blackjackRegistration()]);
    try {
      const changed=vi.fn(); app.subscribe(changed);
      expectApplicationError(()=>createRoom(app,{gameId:"blackjack",configuration:{deckCount:3}}),"INVALID_OPERATION");
      expect(app.listRooms({guildId:"guild-a"}).rooms).toEqual([]);
      expect(changed).not.toHaveBeenCalled();
      const room=createRoom(app,{gameId:"blackjack",configuration:{deckCount:4,sideBets:false,insurance:false}});
      expect(room.selectedGame.gameId).toBe("blackjack");
      expect(room.preGameConfiguration).toEqual({deckCount:4,sideBets:false,insurance:false});
      expect(changed).toHaveBeenCalledTimes(1);
    } finally {app.dispose();}
  });
  test("switch validates target game before mutating seats, ready state or configuration",()=>{
    const app=new PlatformApplication<V2GameView>([bigTwoRegistration,blackjackRegistration()]);
    try {
      createRoom(app,{gameId:"blackjack",configuration:{deckCount:8,sideBets:true,insurance:true}});
      app.joinRoom({guildId:"guild-a",roomId:"room-1",userId:"guest",displayName:"Guest",preference:"AUTO_SEAT"});
      app.setReady({guildId:"guild-a",roomId:"room-1",userId:"host",ready:true});
      const target={guildId:"guild-a",roomId:"room-1",userId:"host"};
      const before=app.getRoom(target), changed=vi.fn();app.subscribe(changed);
      expectApplicationError(()=>app.changeSelectedGame({...target,userId:"guest",gameId:"big-two",configuration:{botLevel:"easy"}}),"NOT_HOST");
      expectApplicationError(()=>app.changeSelectedGame({...target,gameId:"big-two",configuration:{botLevel:"invalid"}}),"INVALID_OPERATION");
      // Snapshot timestamps advance independently of room state.
      expect(app.getRoom(target)).toEqual({...before, serverTime: expect.any(Number)});
      expect(changed).not.toHaveBeenCalled();
      const switched=app.changeSelectedGame({...target,gameId:"big-two",configuration:{botLevel:"easy"}});
      expect(switched.selectedGame.gameId).toBe("big-two");
      expect(switched.preGameConfiguration).toEqual({botLevel:"easy"});
      expect(switched.seats).toHaveLength(4);
      expect(switched.readyUserIds).toEqual([]);
      expect(changed).toHaveBeenCalledTimes(1);
    } finally {app.dispose();}
  });
});
