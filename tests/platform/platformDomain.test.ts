import { BLACKJACK_GAME_DEFINITION } from "../../server/src/games/blackjack/runtime/blackjackGame";
import { BIG_TWO_GAME_DEFINITION } from "../../server/src/games/big-two/runtime/bigTwoGame";
import { idleRuntime } from "../fixtures/runtime";
import { describe, expect, test } from "vitest";
import {
  Lobby,
  Room,
  type GameDefinition,
  type GameRuntime,
  type HumanMemberIdentity,
} from "../../server/src/platform/domain";

const FIVE_SEAT_GAME: GameDefinition = {
  gameId: "test-five-seat",
  displayName: "Five Seat Test Definition",
  minHumanPlayers: 2,
  maxPlayers: 5,
};

const THREE_SEAT_GAME: GameDefinition = {
  gameId: "test-three-seat",
  displayName: "Three Seat Test Definition",
  minHumanPlayers: 2,
  maxPlayers: 3,
};

function member(memberId: string): HumanMemberIdentity {
  return { memberId, displayName: memberId.toUpperCase() };
}

function room(selectedGame: GameDefinition = BIG_TWO_GAME_DEFINITION): Room {
  return new Room({
    roomId: "room-1",
    name: "Test Room",
    creator: member("creator"),
    selectedGame,
  });
}

describe("Room membership and seats", () => {
  test("creating a room makes its creator the host", () => {
    const subject = room();

    expect(subject.hostMemberId).toBe("creator");
    expect(subject.getMember("creator")?.role).toBe("SEATED_PLAYER");
  });

  test("AUTO_SEAT joins into the first available seat", () => {
    const subject = room();

    const joined = subject.addMember(member("second"), "AUTO_SEAT");

    expect(joined).toMatchObject({ role: "SEATED_PLAYER", seatNumber: 2 });
  });

  test("AUTO_SEAT joins as spectator when every seat is occupied", () => {
    const subject = room(THREE_SEAT_GAME);
    subject.addMember(member("second"), "AUTO_SEAT");
    subject.addMember(member("third"), "AUTO_SEAT");

    const joined = subject.addMember(member("fourth"), "AUTO_SEAT");

    expect(joined).toMatchObject({ role: "SPECTATOR", seatNumber: null });
  });

  test("SPECTATE joins as spectator even when a seat is available", () => {
    const subject = room();

    const joined = subject.addMember(member("watcher"), "SPECTATE");

    expect(joined.role).toBe("SPECTATOR");
    expect(subject.seats.filter((seat) => seat.memberId === null)).toHaveLength(3);
  });

  test("room membership can exceed the selected game's seat capacity", () => {
    const subject = room(THREE_SEAT_GAME);
    for (const id of ["second", "third", "fourth", "fifth"]) {
      subject.addMember(member(id), "AUTO_SEAT");
    }

    expect(subject.members).toHaveLength(5);
    expect(subject.seatedMembers).toHaveLength(3);
    expect(subject.spectators).toHaveLength(2);
  });

  test("a seated member may move to spectator", () => {
    const subject = room();
    subject.setReady("creator", true);

    subject.moveToSpectator("creator");

    expect(subject.getMember("creator")?.role).toBe("SPECTATOR");
    expect(subject.isReady("creator")).toBe(false);
  });

  test("a seated player moves atomically to a vacant seat without changing host or seating order", () => {
    const subject = room();
    subject.addMember(member("second"), "AUTO_SEAT");
    subject.setReady("creator", true);
    subject.setReady("second", true);
    subject.updateCountdown(1000, true);
    expect(subject.startsAt).toBe(6000);
    const chronology = subject.seats[0].seatedOrder;

    subject.moveToAvailableSeat("creator", 4);
    expect(subject.seats.map(seat => seat.memberId)).toEqual([null,"second",null,"creator"]);
    expect(subject.getMember("creator")).toMatchObject({role:"SEATED_PLAYER",seatNumber:4});
    expect(subject.seats[3].seatedOrder).toBe(chronology);
    expect(subject.hostMemberId).toBe("creator");
    expect(subject.isReady("creator")).toBe(false);
    expect(subject.isReady("second")).toBe(true);
    expect(subject.startsAt).toBeNull();
    expect(subject.spectators).toHaveLength(0);
  });

  test("a rejected direct move never releases the original seat or cancels readiness", () => {
    const subject = room();
    subject.addMember(member("second"), "AUTO_SEAT");
    subject.addMember(member("watcher"), "SPECTATE");
    subject.setReady("creator", true);
    subject.setReady("second", true);
    subject.updateCountdown(1000, true);
    for (const target of [1,2,0,5,2.5])
      expect(() => subject.moveToAvailableSeat("creator",target)).toThrow();
    expect(() => subject.moveToAvailableSeat("watcher",3)).toThrow();
    expect(subject.seats.map(seat => seat.memberId)).toEqual(["creator","second",null,null]);
    expect(subject.isReady("creator")).toBe(true);
    expect(subject.startsAt).toBe(6000);
  });

  test("a spectator may take an available seat", () => {
    const subject = room();
    subject.addMember(member("watcher"), "SPECTATE");

    const seatNumber = subject.takeAvailableSeat("watcher");

    expect(seatNumber).toBe(2);
    expect(subject.getMember("watcher")?.role).toBe("SEATED_PLAYER");
  });
});

describe("Room host and explicit leave", () => {
  test("the current host may transfer host ownership to another human member", () => {
    const subject = room();
    subject.addMember(member("watcher"), "SPECTATE");

    subject.transferHost("creator", "watcher");

    expect(subject.hostMemberId).toBe("watcher");
  });

  test("host leave transfers ownership to the oldest remaining member by join order", () => {
    const subject = room();
    subject.addMember(member("oldest-remaining"), "SPECTATE");
    subject.addMember(member("newest"), "AUTO_SEAT");

    subject.leave("creator");

    expect(subject.hostMemberId).toBe("oldest-remaining");
  });

  test("the final human leaving makes the room empty and removable", () => {
    const subject = room();

    subject.leave("creator");

    expect(subject.isEmpty).toBe(true);
    expect(subject.hostMemberId).toBeNull();
    expect(subject.seats.every((seat) => seat.memberId === null)).toBe(true);
  });
});

describe("Lobby", () => {
  test("a guild lobby can contain multiple logical rooms", () => {
    const lobby = new Lobby("guild-1");
    lobby.createRoom({ roomId: "one", name: "One", creator: member("one-host"), selectedGame: BIG_TWO_GAME_DEFINITION });
    lobby.createRoom({ roomId: "two", name: "Two", creator: member("two-host"), selectedGame: BIG_TWO_GAME_DEFINITION });

    expect(lobby.listRooms().map((candidate) => candidate.roomId)).toEqual(["one", "two"]);
    expect(lobby.findRoom("two")?.hostMemberId).toBe("two-host");
  });

  test("a lobby removes an empty room", () => {
    const lobby = new Lobby("guild-1");
    const created = lobby.createRoom({
      roomId: "empty-me",
      name: "Temporary",
      creator: member("host"),
      selectedGame: BIG_TWO_GAME_DEFINITION,
    });
    created.leave("host");

    lobby.removeEmptyRoom("empty-me");

    expect(lobby.findRoom("empty-me")).toBeUndefined();
  });

  test("a lobby prevents one human from belonging to two rooms in the same guild", () => {
    const lobby = new Lobby("guild-1");
    lobby.createRoom({ roomId: "one", name: "One", creator: member("host"), selectedGame: BIG_TWO_GAME_DEFINITION });
    lobby.createRoom({ roomId: "two", name: "Two", creator: member("other"), selectedGame: BIG_TWO_GAME_DEFINITION });

    expect(() => lobby.joinRoom("two", member("host"), "SPECTATE")).toThrow(
      "already belongs to room one",
    );
  });
});

describe("Selected game and seat chronology", () => {
  test("changing selected game does not create a game runtime", () => {
    const subject = room(FIVE_SEAT_GAME);

    subject.selectGame("creator", BIG_TWO_GAME_DEFINITION);

    expect(subject.selectedGame).toBe(BIG_TWO_GAME_DEFINITION);
    expect(subject.activeGame).toBeNull();
    expect(subject.status).toBe("WAITING");
  });

  test("shrinking seat capacity moves the most recently seated member to spectator", () => {
    const subject = room(FIVE_SEAT_GAME);
    for (const id of ["second", "third", "fourth", "fifth"]) {
      subject.addMember(member(id), "AUTO_SEAT");
    }

    subject.selectGame("creator", BIG_TWO_GAME_DEFINITION);

    expect(subject.getMember("fifth")?.role).toBe("SPECTATOR");
    expect(subject.seatedMembers.map((candidate) => candidate.memberId)).toEqual([
      "creator",
      "second",
      "third",
      "fourth",
    ]);
  });

  test("shrinking by multiple seats moves newest seated members first", () => {
    const subject = room(FIVE_SEAT_GAME);
    for (const id of ["second", "third", "fourth", "fifth"]) {
      subject.addMember(member(id), "AUTO_SEAT");
    }

    subject.selectGame("creator", THREE_SEAT_GAME);

    expect(subject.spectators.map((candidate) => candidate.memberId)).toEqual(["fourth", "fifth"]);
    expect(subject.seatedMembers.map((candidate) => candidate.memberId)).toEqual([
      "creator",
      "second",
      "third",
    ]);
  });

  test("seat chronology, not seat number, decides who moves to spectator", () => {
    const subject = room(FIVE_SEAT_GAME);
    for (const id of ["second", "third", "fourth", "fifth"]) {
      subject.addMember(member(id), "AUTO_SEAT");
    }
    subject.moveToSpectator("second");
    subject.takeAvailableSeat("second");

    subject.selectGame("creator", BIG_TWO_GAME_DEFINITION);

    expect(subject.getMember("second")?.role).toBe("SPECTATOR");
    expect(subject.getMember("fifth")?.role).toBe("SEATED_PLAYER");
  });

  test("changing selected game resets seated human readiness", () => {
    const subject = room(FIVE_SEAT_GAME);
    subject.addMember(member("second"), "AUTO_SEAT");
    subject.setReady("creator", true);
    subject.setReady("second", true);

    subject.selectGame("creator", BIG_TWO_GAME_DEFINITION);

    expect(subject.isReady("creator")).toBe(false);
    expect(subject.isReady("second")).toBe(false);
  });

  test("changing pre-game configuration resets ready state without interpreting settings", () => {
    const subject = room();
    subject.addMember(member("second"), "AUTO_SEAT");
    subject.setReady("creator", true);
    subject.setReady("second", true);

    subject.updatePreGameConfiguration("creator", { exampleSetting: true });

    expect(subject.preGameConfiguration).toEqual({ exampleSetting: true });
    expect(subject.canStart()).toBe(false);
  });
});

describe("Pre-game readiness", () => {
  test("spectators are excluded from the ready/start requirement", () => {
    const subject = room();
    subject.addMember(member("watcher"), "SPECTATE");
    subject.setReady("creator", true);

    expect(subject.canStart()).toBe(true);
    expect(() => subject.setReady("watcher", true)).toThrow("Only seated members");
  });

  test("one ready seated human meets Big Two's minimum human-player requirement", () => {
    const subject = room();
    subject.setReady("creator", true);

    expect(subject.canStart()).toBe(true);
    expect(subject.status).toBe("WAITING");
    expect(subject.activeGame).toBeNull();
  });

  test("every seated human must be ready when more than the minimum are seated", () => {
    const subject = room();
    subject.addMember(member("second"), "AUTO_SEAT");
    subject.setReady("creator", true);

    expect(subject.canStart()).toBe(false);

    subject.setReady("second", true);

    expect(subject.canStart()).toBe(true);
  });

  test("a game may require more than one seated human", () => {
    const subject = room(THREE_SEAT_GAME);
    subject.setReady("creator", true);
    expect(subject.canStart()).toBe(false);

    subject.addMember(member("second"), "AUTO_SEAT");
    subject.setReady("second", true);

    expect(subject.canStart()).toBe(true);
  });

  test("unready and seated-member leave each make canStart false", () => {
    const subject = room(THREE_SEAT_GAME);
    subject.addMember(member("second"), "AUTO_SEAT");
    subject.setReady("creator", true);
    subject.setReady("second", true);
    expect(subject.canStart()).toBe(true);

    subject.setReady("second", false);
    expect(subject.canStart()).toBe(false);

    subject.setReady("second", true);
    subject.leave("second");
    expect(subject.canStart()).toBe(false);
  });
});

describe("optional Game Runtime boundary", () => {
  test("a waiting room exists without an active game runtime", () => {
    const subject = room();

    expect(subject.status).toBe("WAITING");
    expect(subject.activeGame).toBeNull();
  });

  test("a room can wrap an opaque active runtime without game-specific state", () => {
    interface TestRuntime extends GameRuntime {
      readonly privateGameState: { readonly secret: string };
    }

    const subject = room();
    subject.setReady("creator", true);
    const runtime: TestRuntime = {
      ...idleRuntime,
      privateGameState: { secret: "owned by the runtime" },
    };

    subject.activateGame(runtime);

    expect(subject.status).toBe("IN_PLAY");
    expect(subject.activeGame).toBe(runtime);
    expect(subject.activeGame).toMatchObject({ runtimeId: "runtime-1", gameId: "big-two" });
  });
});


describe("Blackjack multi-seat Room domain", () => {
  test("additional seats reset only their owner's Ready; release preserves remaining seats and identity", () => {
    const subject = room(BLACKJACK_GAME_DEFINITION);
    subject.addMember(member("second"), "AUTO_SEAT");
    subject.setReady("creator", true);
    subject.setReady("second", true);
    subject.updateCountdown(1000, true);
    expect(subject.takeAvailableSeat("creator", 6)).toBe(6);
    expect(subject.seats.map(s => s.memberId)).toEqual(["creator", "second", null, null, null, "creator"]);
    expect(subject.seatedMembers).toHaveLength(2);
    expect(subject.getMember("creator")?.seatNumber).toBe(1);
    expect(subject.isReady("creator")).toBe(false);
    expect(subject.isReady("second")).toBe(true);
    expect(subject.startsAt).toBeNull();
    subject.setReady("creator", true);
    expect(subject.canStart()).toBe(true);
    expect(() => subject.leaveSeat("creator", 2)).toThrow();
    expect(subject.isReady("creator")).toBe(true);
    subject.leaveSeat("creator", 1);
    expect(subject.getMember("creator")).toMatchObject({role:"SEATED_PLAYER", seatNumber:6});
    expect(subject.isReady("creator")).toBe(false);
    expect(subject.isReady("second")).toBe(true);
    expect(subject.hostMemberId).toBe("creator");
    subject.leaveSeat("creator", 6);
    expect(subject.getMember("creator")).toMatchObject({role:"SPECTATOR", seatNumber:null});
    expect(subject.isReady("second")).toBe(true);
  });

  test("single account may occupy all six; spectator and leave release every owned seat", () => {
    const subject = room(BLACKJACK_GAME_DEFINITION);
    for (let seat=2; seat<=6; seat++) subject.takeAvailableSeat("creator", seat);
    expect(subject.seatedMembers).toHaveLength(1);
    expect(subject.seats.every(s => s.memberId === "creator")).toBe(true);
    expect(subject.addMember(member("late"), "AUTO_SEAT").role).toBe("SPECTATOR");
    subject.moveToSpectator("creator");
    expect(subject.seats.every(s => s.memberId === null)).toBe(true);
    subject.takeAvailableSeat("creator", 3);
    subject.takeAvailableSeat("creator", 4);
    subject.leave("creator");
    expect(subject.seats.every(s => s.memberId === null)).toBe(true);
    expect(subject.hostMemberId).toBe("late");
  });

  test("changing games keeps each earliest seat before resizing, with unique occupants", () => {
    const subject = room(BLACKJACK_GAME_DEFINITION);
    subject.addMember(member("second"), "SPECTATE");
    subject.takeAvailableSeat("second", 5);
    subject.takeAvailableSeat("second", 2);
    subject.takeAvailableSeat("creator", 4);
    subject.addMember(member("third"), "AUTO_SEAT");
    subject.selectGame("creator", THREE_SEAT_GAME);
    expect(subject.seats).toHaveLength(3);
    expect(subject.seats.map(s => s.memberId)).toEqual(["creator", "second", "third"]);
    expect(subject.seatedMembers).toHaveLength(3);
    expect(subject.seats[1].seatedOrder).toBe(2);
    expect(() => subject.leaveSeat("creator", 1)).toThrow();
  });
});
