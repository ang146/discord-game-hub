import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SUITS, type Rank } from "../../shared/games/big-two/types";
import {
  BLACKJACK_GAME_ID, blackjackDealMs, blackjackInsuranceMs, blackjackDealerCheckMs, blackjackDealerStepMs, blackjackSettlementMs, blackjackCollectMs,
  type BlackjackGameSnapshot, type BlackjackBetAction, type BlackjackAction, type BlackjackSeat,
} from "../../shared/games/blackjack/types";
import { BlackjackGame, blackjackRegistration, type BlackjackScoreRounds } from "../../server/src/games/blackjack/runtime/blackjackGame";
import { readBlackjackRequest } from "../../server/src/games/blackjack/runtime/blackjackRequest";
import { PlatformApplication } from "../../server/src/platform/application";
import type { GameRoom } from "../../server/src/platform/application";

const people = ["host", "second", "viewer", "newcomer", "late", "other", "extra"].map(userId => ({
  guildId: "g", roomId: "r", userId, displayName: userId, preference: "AUTO_SEAT" as const,
}));
const [host, second, viewer, newcomer, late] = people;
function scoreRounds() {
  return { begin: vi.fn<BlackjackScoreRounds["begin"]>(), settle: vi.fn<BlackjackScoreRounds["settle"]>(() => true),
    cancel: vi.fn<BlackjackScoreRounds["cancel"]>() };
}

function fixture(ranks: Rank[] = ["10", "10", "8", "7"], scores = scoreRounds()) {
  const registration = blackjackRegistration({
    scoreRounds: scores,
    shoeFactory: () => [...ranks, "10", "10", "10", "10", "10"].map((rank, index) =>
      ({ rank: rank as Rank, suit: SUITS[index % 4] })),
  });
  let runtime: BlackjackGame | undefined;
  const create = vi.fn((room: GameRoom) => {
    runtime = registration.create!(room) as BlackjackGame;
    return runtime;
  });
  const app = new PlatformApplication([{ ...registration, create }]);
  app.createRoom({ ...host, roomName: "Blackjack" });
  const get = (person = host) => app.getRoom(person);
  const view = (person = host): BlackjackGameSnapshot => get(person).game!;
  const start = (...seated: typeof people) => {
    for (const person of [host, ...seated]) app.setReady({ ...person, ready: true });
    vi.advanceTimersByTime(5000);
    expect(view().phase).toBe("betting");
  };
  const request = (person: typeof host, payload: object) => {
    const state = view(person);
    return {
      ...person, gameId: BLACKJACK_GAME_ID,
      request: { roomId: person.roomId, runtimeId: state.runtimeId, roundId: state.roundId, ...payload },
    };
  };
  const bet = (person = host, action: BlackjackBetAction = { kind: "add", amount: 100 }, seat?: BlackjackSeat) =>
    app.gameAction(request(person, { kind: "bet", action, ...(seat !== undefined ? {seat} : {}) })).game!;
  const act = (person: typeof host, action: BlackjackAction) => app.gameAction(request(person, {
    kind: "act", action, turnId: view(person).activeTurn!.turnId,
  })).game!;
  const lock = () => { vi.advanceTimersByTime(8000); };
  const deal = () => {
    lock();
    while (view().phase === "dealing") vi.advanceTimersByTime(blackjackDealMs);
    expect(view().phase).toBe("dealerCheck");
    vi.advanceTimersByTime(blackjackDealerCheckMs);
    if (view().phase === "insurance") vi.advanceTimersByTime(blackjackInsuranceMs + blackjackDealerCheckMs);
    if (view().phase === "dealerTurn" && view().dealer.value?.total === 21 && view().dealer.cards.length === 2) {
      vi.advanceTimersByTime(blackjackDealerStepMs);
    }
  };
  const finishDealer = (person = host) => {
    for (let i = 0; i < 15 && view(person).phase === "dealerTurn"; i++) vi.advanceTimersByTime(blackjackDealerStepMs);
    expect(view(person).phase).toBe("settlement");
  };
  return { app, get, view, start, bet, act, request, lock, deal, finishDealer, scores, create, runtime: () => runtime! };
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-29T10:00:00Z")); });
afterEach(() => { vi.useRealTimers(); });

describe("Blackjack Room/runtime lifecycle", () => {
  test("all seated humans must Ready; single seat sufficient, no automatic player bots", () => {
    const { app, get, view, create } = fixture();
    try {
      app.joinRoom(second);
      app.joinRoom({ ...viewer, preference: "SPECTATE" });
      app.setReady({ ...host, ready: true });
      vi.advanceTimersByTime(10_000);
      expect(create).not.toHaveBeenCalled();
      expect(get().status).toBe("WAITING");
      expect(() => app.setReady({ ...viewer, ready: true })).toThrow();
      expect(() => app.updatePreGameConfig({ ...host, configuration: { botLevel: "easy" } })).toThrow("Invalid Blackjack settings");
      expect(app.setReady({ ...second, ready: true }).startsAt).toBe(Date.now() + 5000);
      vi.advanceTimersByTime(4999);
      expect(create).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(create).toHaveBeenCalledOnce();
      expect(get()).toMatchObject({ status: "IN_PLAY", selectedGame: { maxPlayers: 6 }, seats: [
        { userId: "host" }, { userId: "second" }, { userId: null }, { userId: null }, { userId: null }, { userId: null },
      ] });
      expect(view().players).toEqual([]);
      expect(view().canBet).toBe(true);
      expect(view(viewer).canBet).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    } finally { app.dispose(); }
  });

  test("deck count is host-only while waiting and starts the selected shoe",()=>{
    const {app,get,view,start}=fixture();
    try {
      expect(get().preGameConfiguration).toEqual({deckCount:6,sideBets:true,insurance:true});
      app.joinRoom({...viewer,preference:"SPECTATE"});
      expect(()=>app.updatePreGameConfig({...viewer,configuration:{deckCount:2}})).toThrow();
      for(const deckCount of [0,1,3,5,7,10,"6",null]) {
        expect(()=>app.updatePreGameConfig({...host,configuration:{deckCount}})).toThrow("Invalid Blackjack settings");
      }
      app.setReady({...host,ready:true});
      app.updatePreGameConfig({...host,configuration:{deckCount:8}});
      expect(get().preGameConfiguration).toEqual({deckCount:8});
      expect(get().readyUserIds).toEqual([]);
      start();
      expect(view().deckCount).toBe(8);
      expect(view().equipment).toEqual({shoe:100,discard:0,cutReached:false});
      expect(()=>app.updatePreGameConfig({...host,configuration:{deckCount:2}})).toThrow();
    } finally {app.dispose();}
  });

  test("betting permits adding named vacant seats, releasing only one wager, voluntary spectate and AUTO_SEAT joins", () => {
    const { app, start, get, view, bet, scores } = fixture();
    try {
      start();
      expect(view().canChangeSeats).toBe(true);
      app.joinRoom({ ...viewer, preference: "SPECTATE" });
      app.takeSeat({ ...viewer, seatNumber: 6 });
      expect(view(viewer).mySeat).toBe(5);
      expect(get().seats[5].userId).toBe(viewer.userId);
      app.joinRoom(second);
      expect(view(second).mySeat).toBe(1);
      bet(second, { kind: "add", amount: 200 });
      expect(view().bets[0].seat).toBe(1);
      const deadline = view().bettingDeadline;
      expect(() => app.takeSeat({ ...second, seatNumber: 6 })).toThrow("Requested seat is unavailable");
      expect(view().bettingDeadline).toBe(deadline);
      app.takeSeat({ ...second, seatNumber: 4 });
      expect(view(second).mySeats).toEqual([1,3]);
      expect(view().bets).toMatchObject([{seat:1,amount:200}]);
      expect(()=>bet(second)).toThrow();
      bet(second,{kind:"add",amount:100},3);
      expect(view().bettingDeadline).toBe(deadline);
      app.leaveSeat({...second,seatNumber:2});
      expect(view(second).mySeat).toBe(3);
      expect(view().bets).toMatchObject([{seat:3,amount:100}]);
      expect(view().bettingDeadline).toBe(deadline);
      bet(second);
      app.becomeSpectator(second);
      expect(view(second).canBet).toBe(false);
      expect(view().bettingDeadline).toBeNull();
      expect(scores.begin).not.toHaveBeenCalled();
      app.joinRoom(newcomer);
      expect(view(newcomer).mySeat).toBe(1);
    } finally { app.dispose(); }
  });

  test("every chip edit preserves the original eight-second timer until all wagers are cancelled", () => {
    const { app, start, view, bet, scores, lock } = fixture();
    try {
      start();
      expect(view().bettingDeadline).toBeNull();
      bet();
      const deadline = view().bettingDeadline;
      expect(deadline).toBe(Date.now() + 8000);
      vi.advanceTimersByTime(3000);
      bet(host, { kind: "add", amount: 200 });
      expect(view().bettingDeadline).toBe(deadline);
      bet(host, { kind: "double" });
      expect(view().bets[0].amount).toBe(600);
      bet(host, { kind: "undo" });
      expect(view().bets[0].amount).toBe(300);
      bet(host, { kind: "clear" });
      expect(view().bettingDeadline).toBeNull();
      expect(vi.getTimerCount()).toBe(0);
      bet(host, { kind: "undo" });
      expect(view().bettingDeadline).toBe(Date.now() + 8000);
      lock();
      expect(view().phase).toBe("dealing");
      expect(view().nextAt).toBe(Date.now() + blackjackDealMs);
      expect(view().canChangeSeats).toBe(false);
      expect(view().dealer.cards).toEqual([]);
      expect(scores.begin).toHaveBeenCalledOnce();
      expect(scores.begin).toHaveBeenCalledWith(view().runtimeId, 1, ["host"]);
      expect(scores.settle).not.toHaveBeenCalled();
    } finally { app.dispose(); }
  });

  test("late seat requests cannot sneak in before a delayed timer callback; spectators may join but not sit", () => {
    const { app, start, view, bet } = fixture();
    try {
      start();
      app.joinRoom({ ...viewer, preference: "SPECTATE" });
      bet();
      const deadline = view().bettingDeadline!;
      // Change the server clock without running scheduled callbacks.
      vi.setSystemTime(deadline);
      expect(view().phase).toBe("betting");
      expect(view().canChangeSeats).toBe(false);
      expect(() => app.takeSeat({ ...viewer, seatNumber: 3 })).toThrow("Seats are locked");
      expect(() => app.takeSeat({ ...host, seatNumber: 4 })).toThrow("Seats are locked");
      expect(() => app.becomeSpectator(host)).toThrow("Seats are locked");
      app.joinRoom(newcomer);
      expect(view(newcomer).mySeat).toBeNull();
      expect(() => bet()).toThrow("Illegal or stale game action");
      expect(view().phase).toBe("dealing");
      expect(view().players.map(player => player.userId)).toEqual(["host"]);
      expect(view().bets[0].amount).toBe(100);
    } finally { app.dispose(); }
  });

  test("dealing and player turns reject new seats/actions, all player cards are public but hidden dealer card is not", () => {
    const { app, start, view, bet, deal, request } = fixture(["10", "4", "7", "8", "6", "K"]);
    try {
      app.joinRoom(second);
      app.joinRoom({ ...viewer, preference: "SPECTATE" });
      start(second);
      bet(); bet(second);
      deal();
      expect(view().phase).toBe("playerTurns");
      expect(view(viewer).dealer.cards.map(card => card.rank)).toEqual(["7"]);
      expect(view(viewer).dealer.hiddenCards).toBe(1);
      expect(JSON.stringify(view(viewer))).not.toContain('"rank":"K"');
      expect(view(viewer).players.map(player => player.hands[0].cards.map(card => card.rank))).toEqual([["10", "8"], ["4", "6"]]);
      expect(view(second).activeTurn?.actions).toEqual(["hit", "stand", "double"]);
      expect(view().activeTurn?.actions).toEqual([]);
      expect(view(viewer).activeTurn?.actions).toEqual([]);
      const payload = { kind: "act", action: "stand", turnId: view().activeTurn!.turnId };
      expect(() => app.gameAction(request(viewer, payload))).toThrow();
      expect(() => app.gameAction(request(host, payload))).toThrow();
      for (const patch of [{ seat: 0 }, { userId: "host" }, { roundId: "old" }, { runtimeId: "old" }, { roomId: "wrong" }, { turnId: 0 }]) {
        expect(() => app.gameAction(request(second, { ...payload, ...patch }))).toThrow();
      }
      app.joinRoom(newcomer);
      expect(view(newcomer).mySeat).toBeNull();
      expect(() => app.takeSeat(newcomer)).toThrow("Seats are locked");
      app.gameAction(request(second, payload));
      expect(view().activeTurn?.userId).toBe(host.userId);
      expect(() => app.gameAction(request(second, payload))).toThrow();
    } finally { app.dispose(); }
  });

  test("dealer reveal is paced, result holds for four seconds, collection then reopens seats", () => {
    const { app, start, view, bet, deal, act, finishDealer, scores } = fixture(["10", "4", "8", "6", "7"]);
    try {
      start(); bet(); deal();
      const roundId = view().roundId;
      expect(view().activeTurn?.deadline).toBe(Date.now() + 15000);
      act(host, "stand");
      expect(view()).toMatchObject({ phase: "dealerTurn", dealer: { hiddenCards: 0, value: { total: 10 } } });
      expect(view().nextAt).toBe(Date.now() + blackjackDealerStepMs);
      vi.advanceTimersByTime(blackjackDealerStepMs);
      expect(view().dealer.value?.total).toBe(17);
      expect(view().phase).toBe("dealerTurn");
      finishDealer();
      expect(view().settlement?.entries[0].netPoints).toBe("100");
      expect(scores.settle).toHaveBeenCalledOnce();
      expect(scores.settle).toHaveBeenCalledWith(view().runtimeId, 1, new Map([["host", 100n]]));
      expect(view().nextAt).toBe(Date.now() + blackjackSettlementMs);
      vi.advanceTimersByTime(blackjackSettlementMs - 1);
      expect(view().phase).toBe("settlement");
      vi.advanceTimersByTime(1);
      expect(view()).toMatchObject({ phase: "collecting", roundNumber: 1, canChangeSeats: false });
      vi.advanceTimersByTime(blackjackCollectMs);
      expect(view()).toMatchObject({ phase: "betting", roundNumber: 2, canChangeSeats: true, bets: [], dealer: { cards: [] }, settlement: null });
      expect(view().roundId).not.toBe(roundId);
      expect(scores.settle).toHaveBeenCalledOnce();
      app.joinRoom(second);
      expect(view(second).mySeat).toBe(1);
    } finally { app.dispose(); }
  });

  test("natural Blackjack begins score round before immediate dealer-peek settlement", () => {
    const scores = scoreRounds();
    const { app, start, view, bet, deal } = fixture(["A", "10", "K", "A"], scores);
    try {
      start(); bet(); deal();
      expect(view().phase).toBe("settlement");
      expect(view().settlement?.entries[0].netPoints).toBe("0");
      expect(view().sessionScores).toEqual({ host: "0" });
      expect(scores.begin).toHaveBeenCalledOnce();
      expect(scores.settle).toHaveBeenCalledOnce();
      expect(scores.begin.mock.invocationCallOrder[0]).toBeLessThan(scores.settle.mock.invocationCallOrder[0]);
      expect(scores.settle).toHaveBeenCalledWith(view().runtimeId, 1, new Map([["host", 0n]]));
    } finally { app.dispose(); }
  });

  test("disconnect keeps the Room reservation, disables action, and fifteen-second timeout Stands", () => {
    const { app, start, get, view, bet, deal, request, finishDealer } = fixture();
    try {
      start(); bet(); deal();
      const deadline = view().activeTurn!.deadline;
      app.presenceChanged(host, "disconnected");
      expect(get().members[0]).toMatchObject({ disconnected: true, seatNumber: 1 });
      expect(view().activeTurn?.actions).toEqual([]);
      expect(() => app.gameAction(request(host, { kind: "act", turnId: view().activeTurn!.turnId, action: "hit" }))).toThrow();
      vi.advanceTimersByTime(14999);
      expect(view().activeTurn!.deadline).toBe(deadline);
      vi.advanceTimersByTime(1);
      expect(view().phase).toBe("dealerTurn");
      app.presenceChanged(host, "reconnected");
      expect(get().members[0].seatNumber).toBe(1);
      finishDealer();
      expect(view().settlement?.entries[0].netPoints).toBe("100");
    } finally { app.dispose(); }
  });

  test("when all players go away before lock, wagers are cancelled and empty seated table returns to waiting", () => {
    const { app, start, get, bet, scores } = fixture();
    try {
      app.joinRoom({ ...viewer, preference: "SPECTATE" });
      start(); bet();
      app.becomeSpectator(host);
      expect(get(viewer).status).toBe("WAITING");
      expect(get(viewer).game).toBeUndefined();
      expect(scores.begin).not.toHaveBeenCalled();
      expect(scores.settle).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    } finally { app.dispose(); }
  });

  test("last locked bettor leaving during deal completes settlement once before Room disposal", () => {
    const { app, start, view, bet, lock, scores } = fixture();
    try {
      start(); bet(); lock();
      const runtimeId = view().runtimeId;
      expect(app.leaveRoom(host)).toMatchObject({ roomRemoved: true, room: null });
      expect(app.listRooms(host).rooms).toEqual([]);
      expect(scores.settle).toHaveBeenCalledOnce();
      expect(scores.settle).toHaveBeenCalledWith(runtimeId, 1, new Map([["host", 100n]]));
      expect(scores.cancel).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    } finally { app.dispose(); }
  });

  test("remaining non-bettor observes departed bettor identity, then original user can no longer act", () => {
    const { app, start, view, bet, deal, scores } = fixture();
    try {
      app.joinRoom(second);
      start(second); bet(); deal();
      app.leaveRoom(host);
      expect(view(second)).toMatchObject({
        phase: "settlement", players: [{ userId: "host", departed: true }],
        sessionScores: { host: "100", second: "0" },
        settlement: { entries: [{ userId: "host", netPoints: "100" }] },
      });
      expect(scores.settle).toHaveBeenCalledOnce();
      vi.advanceTimersByTime(blackjackSettlementMs + blackjackCollectMs);
      expect(view(second).phase).toBe("betting");
      expect(view(second).mySeat).toBe(1);
      expect(view(second).sessionScores).toEqual({ second: "0" });
      app.joinRoom(host);
      expect(view().sessionScores).toEqual({ host: "100", second: "0" });
    } finally { app.dispose(); }
  });

  test("score storage failure retains detached round, retries same identity/delta, never publishes premature settlement", () => {
    const scores = scoreRounds();
    scores.settle.mockImplementationOnce(() => { throw new Error("storage unavailable"); });
    const { app, start, view, bet, lock, runtime } = fixture(undefined, scores);
    try {
      start(); bet(); lock();
      const runtimeId = view().runtimeId;
      expect(app.leaveRoom(host).roomRemoved).toBe(true);
      expect(runtime().snapshot("host")).toMatchObject({ phase: "settlement", settlement: null, settlementPending: true });
      expect(runtime().retainWhileEmpty).toBe(true);
      expect(app.listRooms(host).rooms).toHaveLength(0);
      expect(vi.getTimerCount()).toBe(1);
      vi.advanceTimersByTime(999);
      expect(scores.settle).toHaveBeenCalledOnce();
      vi.advanceTimersByTime(1);
      expect(scores.settle.mock.calls).toEqual([
        [runtimeId, 1, new Map([["host", 100n]])], [runtimeId, 1, new Map([["host", 100n]])],
      ]);
      expect(runtime().retainWhileEmpty).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
      expect(scores.cancel).not.toHaveBeenCalled();
    } finally { app.dispose(); }
  });

  test("a live Room holds failed settlement until durable success, then starts the full reveal hold", () => {
    const scores = scoreRounds();
    scores.settle.mockImplementationOnce(() => { throw new Error("storage unavailable"); });
    const { app, start, view, bet, deal, act, finishDealer } = fixture(undefined, scores);
    try {
      start(); bet(); deal(); act(host, "stand"); finishDealer();
      expect(view()).toMatchObject({ phase: "settlement", settlement: null, settlementPending: true, canBet: false });
      expect(view().sessionScores).toEqual({ host: "0" });
      // ScoreService won the retry race. Its next settle reports already committed.
      scores.settle.mockReturnValueOnce(false);
      expect(() => bet()).toThrow();
      // Invalid actions do not bypass the storage retry interval.
      expect(view().roundNumber).toBe(1);
      expect(scores.settle).toHaveBeenCalledOnce();
      vi.advanceTimersByTime(1000);
      expect(view().settlement?.entries[0].netPoints).toBe("100");
      expect(view().settlementPending).toBe(false);
      expect(view().sessionScores).toEqual({ host: "100" });
      expect(view().nextAt).toBe(Date.now() + blackjackSettlementMs);
      vi.advanceTimersByTime(blackjackSettlementMs + blackjackCollectMs);
      expect(view().roundNumber).toBe(2);
      expect(view().sessionScores).toEqual({ host: "100" });
      expect(scores.settle).toHaveBeenCalledTimes(2);
    } finally { app.dispose(); }
  });

  test("score begin failure blocks dealing; a departed locked bettor is settled after begin retry", () => {
    const scores = scoreRounds();
    scores.begin.mockImplementationOnce(() => { throw new Error("service unavailable"); })
      .mockImplementationOnce(() => { throw new Error("still unavailable"); });
    scores.settle.mockReturnValue(false); // Already durably accepted is still success.
    const { app, start, view, bet, lock, runtime } = fixture(undefined, scores);
    try {
      start(); bet(); lock();
      const runtimeId = view().runtimeId;
      expect(view()).toMatchObject({ phase: "dealing", settlementPending: true, dealer: { cards: [] } });
      app.leaveRoom(host);
      expect(runtime().retainWhileEmpty).toBe(true);
      expect(scores.settle).not.toHaveBeenCalled();
      expect(runtime().snapshot("host").dealer.cards).toEqual([]);
      vi.advanceTimersByTime(1000);
      expect(scores.begin).toHaveBeenCalledTimes(3);
      expect(scores.settle).toHaveBeenCalledWith(runtimeId, 1, new Map([["host", 100n]]));
      expect(scores.settle).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
    } finally { app.dispose(); }
  });
  test("initial deal steps are paced, hit disables actions until arrival, and the same-seat rebet uses the prior stake", () => {
    const { app, start, view, bet, lock, act, finishDealer, request } = fixture(["4", "10", "5", "7", "2"]);
    try {
      start(); bet(host, {kind: "add", amount: 200}); lock();
      expect(view()).toMatchObject({ phase: "dealing", lastDeal: null, activeTurn: null });
      for (let sequence = 1; sequence <= 4; sequence++) {
        vi.advanceTimersByTime(blackjackDealMs - 1);
        expect(view().lastDeal?.sequence ?? 0).toBe(sequence - 1);
        vi.advanceTimersByTime(1);
        expect(view().lastDeal?.sequence).toBe(sequence);
        expect(view().activeTurn).toBeNull();
      }
      expect(view().phase).toBe("dealerCheck");
      expect(view().dealer.hiddenCards).toBe(1);
      vi.advanceTimersByTime(blackjackDealerCheckMs);
      const first = view().activeTurn!;
      expect(first.deadline).toBe(Date.now() + 15000);
      act(host, "hit");
      expect(view().activeTurn).toBeNull();
      expect(view().lastDeal?.sequence).toBe(5);
      expect(() => app.gameAction(request(host,{ kind:"act", action:"hit",turnId:first.turnId }))).toThrow();
      vi.advanceTimersByTime(blackjackDealMs);
      expect(view().activeTurn!.deadline).toBe(Date.now() + 15000);
      act(host, "stand");
      finishDealer();
      vi.advanceTimersByTime(blackjackSettlementMs + blackjackCollectMs);
      expect(view().rebetAmount).toBe(200);
      expect(view().bettingDeadline).toBeNull();
      bet(host,{kind:"rebet"});
      expect(view().bets[0].amount).toBe(200);
      expect(view().rebetAmount).toBe(0);
      expect(view().bettingDeadline).toBe(Date.now() + 8000);
      bet(host,{kind:"clear"});
      expect(view().rebetAmount).toBe(200);
      app.takeSeat({...host,seatNumber:3});
      expect(view().rebetAmounts).toEqual({0:200,2:0});
      app.leaveSeat({...host,seatNumber:1});
      expect(view().rebetAmount).toBe(0);
      app.takeSeat({...host,seatNumber:1});
      expect(view().rebetAmounts).toEqual({0:0,2:0});
      expect(() => bet(host,{kind:"rebet"},0)).toThrow();
    } finally { app.dispose(); }
  });

  test("Side Bets join the durable score transaction exactly once and restore the whole prior wager", () => {
    const {app,start,view,bet,deal,act,finishDealer,scores}=fixture(["8","8","8","8","Q"]);
    try {
      start();
      expect(()=>bet(host,{kind:"add",amount:100,area:"buster"})).toThrow();
      for(const area of ["main","playerPair","twentyOnePlusThree","buster"] as const)bet(host,{kind:"add",amount:100,area});
      deal();
      expect(view().players[0].sideBetResults).toMatchObject([{kind:"playerPair",netPoints:"1200"},{kind:"twentyOnePlusThree",netPoints:"3000"}]);
      expect(view().dealer.hiddenCards).toBe(1);
      expect(scores.settle).not.toHaveBeenCalled();
      act(host,"stand");finishDealer();
      expect(view().settlement?.entries[0].netPoints).toBe("4500");
      expect(scores.settle).toHaveBeenCalledExactlyOnceWith(view().runtimeId,1,new Map([["host",4500n]]));
      vi.advanceTimersByTime(blackjackSettlementMs+blackjackCollectMs);
      expect(view().rebetSideBets).toEqual({0:{playerPair:100,twentyOnePlusThree:100,buster:100}});
      bet(host,{kind:"rebet"});
      expect(view().bets[0]).toMatchObject({amount:100,sideBets:{playerPair:100,twentyOnePlusThree:100,buster:100}});
    } finally {app.dispose();}
  });

  test("host can disable Side Bets while waiting; no side wager is accepted when disabled", () => {
    const {app,get,view,start,bet}=fixture();
    try {
      app.joinRoom({...viewer,preference:"SPECTATE"});
      expect(()=>app.updatePreGameConfig({...viewer,configuration:{deckCount:6,sideBets:false}})).toThrow();
      expect(()=>app.updatePreGameConfig({...host,configuration:{deckCount:6,sideBets:"false"}})).toThrow();
      app.updatePreGameConfig({...host,configuration:{deckCount:6,sideBets:false}});
      expect(get().preGameConfiguration).toEqual({deckCount:6,sideBets:false});
      start();expect(view().sideBetsEnabled).toBe(false);
      bet();expect(()=>bet(host,{kind:"add",amount:100,area:"playerPair"})).toThrow();
    } finally {app.dispose();}
  });

  test("only host can disable insurance while waiting, dealer natural still settles before any player turn", () => {
    const {app,get,start,view,bet,lock,request,scores}=fixture(["8","A","9","K"]);
    try {
      app.joinRoom({...viewer,preference:"SPECTATE"});
      expect(get().preGameConfiguration.insurance).toBe(true);
      expect(()=>app.updatePreGameConfig({...viewer,configuration:{deckCount:6,sideBets:true,insurance:false}})).toThrow();
      for(const insurance of ["false",0,null]) expect(()=>app.updatePreGameConfig({...host,configuration:{insurance}})).toThrow("Invalid Blackjack settings");
      app.setReady({...host,ready:true});
      app.updatePreGameConfig({...host,configuration:{deckCount:6,sideBets:true,insurance:false}});
      expect(get().preGameConfiguration).toEqual({deckCount:6,sideBets:true,insurance:false});
      expect(get().readyUserIds).toEqual([]);
      start();
      expect(view().insuranceEnabled).toBe(false);
      expect(()=>app.updatePreGameConfig({...host,configuration:{insurance:true}})).toThrow();
      bet();lock();
      while(view().phase==="dealing")vi.advanceTimersByTime(blackjackDealMs);
      expect(view().phase).toBe("dealerCheck");
      vi.advanceTimersByTime(blackjackDealerCheckMs);
      expect(view()).toMatchObject({phase:"dealerTurn",insurance:[],insuranceDeadline:null,activeTurn:null,dealer:{hiddenCards:0,value:{total:21}}});
      expect(()=>app.gameAction(request(host,{kind:"insurance",seat:0,action:"insurance"}))).toThrow();
      vi.advanceTimersByTime(blackjackDealerStepMs);
      expect(view().settlement?.entries[0]).toMatchObject({netPoints:"-100",hands:[{outcome:"loss"}]});
      expect(view().settlement?.entries[0].insurance).toBeUndefined();
      expect(scores.settle).toHaveBeenCalledExactlyOnceWith(view().runtimeId,1,new Map([["host",-100n]]));
    } finally {app.dispose();}
  });

  test("multi-seat insurance resolves independently and score commit aggregates only once per user", () => {
    const { app, start, view, bet, request, lock, scores } = fixture(["A","8","A","K","9","K"]);
    try {
      start();
      app.takeSeat({...host,seatNumber:2});
      app.joinRoom(second);
      expect(view().mySeats).toEqual([0,1]);
      expect(view(second).mySeats).toEqual([2]);
      expect(()=>bet()).toThrow(); // missing seat is ambiguous
      expect(()=>bet(host,{kind:"add",amount:100},2)).toThrow(); // owned by second
      bet(host,{kind:"add",amount:100},0);
      bet(host,{kind:"add",amount:200},1);
      lock();
      expect(scores.begin).toHaveBeenCalledOnce();
      expect(scores.begin).toHaveBeenCalledWith(view().runtimeId,1,["host"]);
      while(view().phase==="dealing") vi.advanceTimersByTime(blackjackDealMs);
      vi.advanceTimersByTime(blackjackDealerCheckMs);
      expect(view()).toMatchObject({phase:"insurance",insuranceDeadline:Date.now()+8000,activeTurn:null,
        insurance:[{seat:1,userId:"host",choice:null,canEvenMoney:true},{seat:0,userId:"host",choice:null,canEvenMoney:false}],
        dealer:{hiddenCards:1,value:null}});
      expect(()=>app.gameAction(request(second,{kind:"insurance",seat:0,action:"insurance"}))).toThrow();
      expect(()=>app.gameAction(request(host,{kind:"insurance",seat:0,action:"evenMoney"}))).toThrow();
      app.gameAction(request(host,{kind:"insurance",seat:1,action:"evenMoney"}));
      expect(view().phase).toBe("insurance");
      expect(()=>app.gameAction(request(host,{kind:"insurance",seat:1,action:"insurance"}))).toThrow();
      app.gameAction(request(host,{kind:"insurance",seat:0,action:"insurance"}));
      expect(view()).toMatchObject({phase:"dealerCheck",insuranceDeadline:null,dealer:{hiddenCards:1}});
      vi.advanceTimersByTime(blackjackDealerCheckMs + blackjackDealerStepMs);
      expect(view().settlement!.entries).toMatchObject([
        {seat:1,netPoints:"200",insurance:{choice:"evenMoney",amount:0,netPoints:"0"}},
        {seat:0,netPoints:"0",insurance:{choice:"insurance",amount:50,netPoints:"100"}}
      ]);
      expect(view().sessionScores.host).toBe("200");
      expect(scores.settle).toHaveBeenCalledOnce();
      expect(scores.settle).toHaveBeenCalledWith(view().runtimeId,1,new Map([["host",200n]]));
      vi.advanceTimersByTime(blackjackSettlementMs+blackjackCollectMs);
      expect(view().rebetAmounts).toEqual({0:100,1:200});
      bet(host,{kind:"rebet"},1);
      expect(view().rebetAmounts).toEqual({0:100,1:0});
      app.leaveSeat({...host,seatNumber:2});
      expect(view().rebetAmounts).toEqual({0:100});
      expect(view().bets).toEqual([]);
      expect(view().bettingDeadline).toBeNull();
    } finally {app.dispose();}
  });

});

describe("Blackjack request guard", () => {
  const base = { roomId: "r", runtimeId: "runtime", roundId: "runtime:1" };
  test("strictly accepts only bounded chips or exact decision actions", () => {
    expect(readBlackjackRequest({ ...base, kind: "bet", action: { kind: "add", amount: 5000 } }))
      .toEqual({ ...base, kind: "bet", action: { kind: "add", amount: 5000 } });
    for (const kind of ["clear", "undo", "double", "rebet"]) expect(readBlackjackRequest({ ...base, kind: "bet", action: { kind } })).not.toBeNull();
    expect(readBlackjackRequest({ ...base, kind: "act", turnId: 1, action: "split" })).not.toBeNull();
    expect(readBlackjackRequest({ ...base, kind: "act", seat: 0, turnId: 1, action: "split" })).not.toBeNull();
    expect(readBlackjackRequest({ ...base, kind: "insurance", seat: 0, action: "evenMoney" })).not.toBeNull();
    for (const invalid of [
      null, [], { ...base, kind: "insurance", action: "insurance" },
      { ...base, kind: "insurance", seat: 0, action: "insurance", amount: 50 },
      { ...base, kind: "insurance", seat: 6, action: "decline" },
      { ...base, kind: "insurance", seat: 0, action: "split" },
      { ...base, kind: "bet", action: null }, { ...base, kind: "bet", action: { kind: "add", amount: 50001 } },
      { ...base, kind: "bet", action: { kind: "add", amount: "100" } }, { ...base, kind: "bet", action: { kind: "clear", amount: 100 } },
      { ...base, kind: "bet", action: { kind: "add", amount: 100, seat: 0 } },
      { ...base, kind: "act", turnId: 1, action: "surrender" }, { ...base, kind: "act", turnId: 1, action: "hit", seat: 6 },
      { ...base, kind: "act", turnId: Number.MAX_SAFE_INTEGER + 1, action: "stand" },
    ]) expect(readBlackjackRequest(invalid)).toBeNull();
  });
});
