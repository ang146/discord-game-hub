import { describe, expect, test } from "vitest";
import { SUITS, type Rank } from "../../shared/games/big-two/types";
import { type BlackjackAction, type BlackjackCard, blackjackSeats, blackjackPlayOrder, betDenominations, blackjackDeckCounts, type BlackjackDeckCount } from "../../shared/games/blackjack/types";
import { BlackjackEngine, cardValue, createShuffledShoe, handValue, isNatural, blackjackRoundReserve } from "../../server/src/games/blackjack/rules/engine";

const cards = (...ranks: Rank[]): BlackjackCard[] => ranks.map((rank, index) => ({ rank, suit: SUITS[index % 4] }));
function fixture(...ranks: Rank[]) {
  let now = 1_000;
  const engine = new BlackjackEngine({ gameId: "fixture", now: () => now, shoeFactory: () => cards(...ranks) });
  const elapse = (ms: number) => { now += ms; };
  const add = (seat = 0, userId = "a", amount = 100) => engine.bet(seat, userId, { kind: "add", amount });
  const lock = () => { elapse(8_000); expect(engine.tick()).toBe(true); };
  const drainDeal = () => {
    while (engine.snapshot().phase === "dealing") expect(engine.deal()).toBe(true);
    expect(engine.checkDealer()).toBe(true);
    if (engine.snapshot().phase === "insurance") {
      for (const entry of engine.snapshot().insurance!) expect(engine.insure(entry.seat, entry.userId, "decline")).toBe(true);
      expect(engine.checkDealer()).toBe(true);
    }
    if (engine.snapshot().phase === "dealerTurn" && isNatural(engine.snapshot().dealer.cards)) expect(engine.stepDealer()).toBe(true);
  };
  const deal = () => { lock(); drainDeal(); };
  const arrive = () => {
    while (engine.snapshot().phase === "playerTurns" && !engine.snapshot().activeTurn) expect(engine.stepPlayer()).toBe(true);
  };
  const act = (action: BlackjackAction) => {
    const turn = engine.snapshot().activeTurn!;
    expect(turn).not.toBeNull();
    const accepted = engine.act(turn.seat, turn.userId, turn.turnId, action);
    arrive();
    return accepted;
  };
  const finish = () => {
    for (let i = 0; i < 30 && engine.snapshot().phase === "dealerTurn"; i++) {
      expect(engine.stepDealer()).toBe(true);
    }
    expect(engine.snapshot().phase).toBe("settlement");
    return engine.snapshot().settlement!;
  };
  return { engine, add, lock, deal, drainDeal, arrive, act, finish, elapse };
}

describe("six-deck Blackjack rules", () => {
  test("a cryptographically shuffled shoe has six physical copies of each ordinary card", () => {
    const shoe = createShuffledShoe();
    expect(shoe).toHaveLength(312);
    const counts = new Map<string, number>();
    for (const card of shoe) {
      const key = JSON.stringify(card);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect(counts.size).toBe(52);
    expect([...counts.values()].every(n => n === 6)).toBe(true);
  });

  test.each(blackjackDeckCounts)("configured %i-deck shoe has correct physical cards", deckCount => {
    const shoe=createShuffledShoe(deckCount);
    expect(shoe).toHaveLength(deckCount*52);
    const counts=new Map<string,number>();
    for(const card of shoe){const key=JSON.stringify(card);counts.set(key,(counts.get(key)??0)+1);}
    expect(counts.size).toBe(52);
    expect([...counts.values()].every(n=>n===deckCount)).toBe(true);
    expect(blackjackRoundReserve(deckCount,6)).toBeLessThan(deckCount*52);
  });

  function shoeProgress(deckCount: BlackjackDeckCount) {
    let now=1000, shuffles=0;
    const engine=new BlackjackEngine({now:()=>now,deckCount,shoeFactory:()=>{
      shuffles++;return Array.from({length:deckCount*52},()=>cards("10")[0]);
    }});
    const lock=(players=1)=>{
      for(let seat=0;seat<players;seat++)expect(engine.bet(seat,String(seat),{kind:"add",amount:100})).toBe(true);
      now+=8000;expect(engine.tick()).toBe(true);
    };
    const finish=()=>{
      while(engine.snapshot().phase==="dealing")expect(engine.deal()).toBe(true);
      engine.checkDealer();
      while(engine.snapshot().activeTurn){
        const t=engine.snapshot().activeTurn!;expect(engine.act(t.seat,t.userId,t.turnId,"stand")).toBe(true);
      }
      while(engine.snapshot().phase==="dealerTurn")engine.stepDealer();
      expect(engine.snapshot().phase).toBe("settlement");
    };
    const next=()=>{expect(engine.collect()).toBe(true);expect(engine.nextRound()).toBe(true);};
    return {engine,lock,finish,next,shuffles:()=>shuffles};
  }
  test("cut card preserves the locked shoe and resets both piles only after collection",()=>{
    const {engine,lock,finish,next,shuffles}=shoeProgress(6);
    expect(engine.snapshot().equipment).toEqual({shoe:100,discard:0,cutReached:false});
    const levels=new Set<number>();
    for(let i=0;i<58;i++){
      lock();finish();next();
      levels.add(engine.snapshot().equipment!.shoe);
      expect(shuffles()).toBe(1);
      expect(engine.snapshot().equipment!.cutReached).toBe(false);
    }
    expect([...levels]).toEqual([100,75,50,25]);
    expect(engine.snapshot().equipment).toMatchObject({shoe:25,discard:75});
    lock();engine.deal();expect(engine.snapshot().equipment!.cutReached).toBe(false);
    engine.deal();expect(engine.snapshot().equipment!.cutReached).toBe(true);
    expect(engine.snapshot().phase).toBe("dealing");
    expect(shuffles()).toBe(1);
    finish();expect(engine.snapshot().equipment!.cutReached).toBe(true);
    expect(engine.collect()).toBe(true);expect(shuffles()).toBe(1);
    expect(engine.nextRound()).toBe(true);expect(shuffles()).toBe(2);
    expect(engine.snapshot().equipment).toEqual({shoe:100,discard:0,cutReached:false});
  });
  test("two-deck roster safety reshuffles at the next first card when needed, never mid-round",()=>{
    const {engine,lock,finish,next,shuffles}=shoeProgress(2);
    for(let i=0;i<9;i++){lock();finish();next();}
    expect(engine.snapshot().equipment!.cutReached).toBe(false);
    expect(shuffles()).toBe(1);
    lock(6);engine.deal();
    expect(shuffles()).toBe(2);
    expect(engine.snapshot().equipment).toMatchObject({shoe:100,discard:0,cutReached:false});
    finish();expect(shuffles()).toBe(2);
  });

  test("Ace is 1 or 11, picture cards are 10, and only two-card 21 is natural", () => {
    expect(cardValue(cards("K")[0])).toBe(10);
    expect(handValue(cards("A", "A", "5"))).toEqual({ total: 17, soft: true, bust: false });
    expect(handValue(cards("A", "A", "9", "K"))).toEqual({ total: 21, soft: false, bust: false });
    expect(handValue(cards("A", "A", "9", "K", "2"))).toEqual({ total: 23, soft: false, bust: true });
    expect(isNatural(cards("A", "K"))).toBe(true);
    expect(isNatural(cards("7", "7", "7"))).toBe(false);
  });

  test("first positive bet starts eight seconds; valid bets do not extend the deadline; clear/undo reset it", () => {
    const { engine, add, elapse } = fixture();
    expect(engine.nextDeadline).toBeNull();
    expect(engine.canChangeSeats()).toBe(true);
    expect(add()).toBe(true);
    expect(engine.nextDeadline).toBe(9_000);
    elapse(1_000);
    expect(add(1, "b", 200)).toBe(true);
    expect(engine.nextDeadline).toBe(9_000);
    expect(engine.bet(0, "a", { kind: "clear" })).toBe(true);
    expect(engine.nextDeadline).toBe(9_000);
    expect(engine.bet(1, "b", { kind: "clear" })).toBe(true);
    expect(engine.nextDeadline).toBeNull();
    expect(engine.bet(1, "b", { kind: "undo" })).toBe(true);
    expect(engine.nextDeadline).toBe(10_000);
    expect(engine.bet(1, "b", { kind: "double" })).toBe(true);
    expect(engine.snapshot().bets[1].amount).toBe(400);
    expect(engine.bet(1, "b", { kind: "undo" })).toBe(true);
    expect(engine.snapshot().bets[1].amount).toBe(200);
  });

  test("only legal denominations and total <=50,000; ownership and per-seat limit are enforced", () => {
    const { engine, add } = fixture();
    expect(add(-1, "a")).toBe(false);
    expect(add(6, "a")).toBe(false);
    expect(add(0, "")).toBe(false);
    for (const amount of [0, -100, 50, 50_000, 1.5, NaN, Infinity]) expect(add(0, "a", amount)).toBe(false);
    for (const amount of betDenominations) expect(add(0, "a", amount)).toBe(true);
    expect(add(0, "b", 100)).toBe(false);
    expect(add(2, "a", 100)).toBe(true);
    expect(engine.depart(2, "a")).toBe(true);
    expect(engine.bet(0, "b", { kind: "undo" })).toBe(false);
    expect(engine.bet(0, "a", { kind: "clear" })).toBe(true);
    for (let i = 0; i < 10; i++) expect(add(0, "a", 5000)).toBe(true);
    expect(engine.snapshot().bets[0].amount).toBe(50_000);
    expect(add(0, "a", 100)).toBe(false);
    expect(engine.bet(0, "a", { kind: "double" })).toBe(false);
    expect(engine.snapshot().bets[0].amount).toBe(50_000);
  });

  test("any bet received at the exact deadline locks all bets and is rejected before a delayed timer", () => {
    const { engine, add, elapse, drainDeal } = fixture("10", "9", "8", "7");
    expect(add()).toBe(true);
    elapse(7_999);
    expect(add()).toBe(true);
    elapse(1);
    expect(engine.canChangeSeats()).toBe(false);
    expect(add(1, "b", 200)).toBe(false);
    expect(engine.snapshot().phase).toBe("dealing");
    expect(engine.snapshot().players.map(player => player.userId)).toEqual(["a"]);
    expect(engine.snapshot().players[0].hands[0].bet).toBe(200);
    expect(engine.tick()).toBe(false);
    drainDeal();
    expect(engine.deal()).toBe(false);
    expect(add()).toBe(false);
  });

  test("public shuffle sequence advances only when the actual shoe is replaced", () => {
    const {engine, add, lock, drainDeal}=fixture("9","10","8","7");
    expect(engine.snapshot().shuffleSequence).toBe(0);
    add(); lock();
    expect(engine.snapshot().shuffleSequence).toBe(0);
    engine.deal();
    expect(engine.snapshot().shuffleSequence).toBe(1);
    drainDeal();
    expect(engine.snapshot().shuffleSequence).toBe(1);
  });

  test("initial deal alternates all six wagering seats and dealer, omits non-wagering seats", () => {
    const { engine, add, deal } = fixture("2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A", "2");
    for (const seat of [...blackjackSeats].reverse()) expect(add(seat, `p${seat}`)).toBe(true);
    deal();
    const view = engine.snapshot();
    expect(view.players.map(p => p.seat)).toEqual(blackjackPlayOrder);
    expect(view.players.map(p => p.hands[0].cards.map(c => c.rank)))
      .toEqual([["2", "9"], ["3", "10"], ["4", "J"], ["5", "Q"], ["6", "K"], ["7", "A"]]);
    expect(view.dealer.cards.map(c => c.rank)).toEqual(["8"]);
    expect(view.dealer.hiddenCards).toBe(1);
    expect(view.dealer.value).toBeNull();
    expect(view.activeTurn?.seat).toBe(5);
    expect(engine.canChangeSeats()).toBe(false);
  });

  test("five seats owned by one player deal right-to-left regardless of bet insertion order", () => {
    const { engine, add, lock, act } = fixture("2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K");
    // Visual seats 2, 4, 6, 3, 5, requested in this exact wager order.
    for (const seat of [1, 3, 5, 2, 4]) expect(add(seat, "a")).toBe(true);
    lock();
    const dealt = [];
    while (engine.snapshot().phase === "dealing") {
      expect(engine.deal()).toBe(true);
      dealt.push(engine.snapshot().lastDeal!.seat);
    }
    expect(dealt).toEqual([5, 3, 1, 2, 4, null, 5, 3, 1, 2, 4, null]);
    expect(engine.checkDealer()).toBe(true);
    const actions = [];
    while (engine.snapshot().activeTurn) {
      actions.push(engine.snapshot().activeTurn!.seat);
      expect(act("stand")).toBe(true);
    }
    expect(actions).toEqual([5, 3, 1, 2, 4]);
  });

  test("public snapshots hide dealer hole card and shoe, and cannot mutate internal state", () => {
    const { engine, add, deal } = fixture("9", "7", "8", "K", "Q");
    add(); deal();
    const view = engine.snapshot();
    expect(view.dealer.cards).toEqual([cards("9", "7")[1]]);
    expect(JSON.stringify(view)).not.toContain('"rank":"K"');
    expect(JSON.stringify(view)).not.toContain('"rank":"Q"');
    expect(JSON.stringify(engine)).not.toContain('"rank"');
    view.dealer.cards[0].rank = "A";
    view.players[0].hands[0].cards[0].rank = "A";
    view.activeTurn!.actions.length = 0;
    expect(engine.snapshot().dealer.cards[0].rank).toBe("7");
    expect(engine.snapshot().players[0].hands[0].cards[0].rank).toBe("9");
    expect(engine.snapshot().activeTurn!.actions).toContain("hit");
  });

  test.each([["A", "K"], ["10", "A"]] as const)("dealer natural on %s/%s peeks before decisions; player natural pushes", (up, hole) => {
    const { engine, add, deal } = fixture("A", "10", up, "K", "8", hole);
    add(0, "a"); add(2, "b"); deal();
    const view = engine.snapshot();
    expect(view.phase).toBe("settlement");
    expect(view.activeTurn).toBeNull();
    expect(view.dealer.hiddenCards).toBe(0);
    expect(view.settlement!.entries.map(entry => [entry.userId, entry.netPoints, entry.hands[0].outcome]))
      .toEqual([["a", "0", "push"], ["b", "-100", "loss"]]);
    expect(engine.stepDealer()).toBe(false);
  });

  test("natural Blackjack pays net 3:2 rather than returning the stake", () => {
    const { engine, add, deal, finish } = fixture("A", "9", "Q", "7");
    add(); deal();
    expect(engine.snapshot().activeTurn).toBeNull();
    expect(finish().entries[0]).toMatchObject({ netPoints: "150", hands: [{ outcome: "blackjack", bet: 100, netPoints: "150" }] });
  });

  test("dealer stands on soft 17 and ordinary equal totals push", () => {
    const { engine, add, deal, act, finish } = fixture("9", "A", "8", "6", "K");
    add(); deal();
    expect(act("stand")).toBe(true);
    expect(engine.snapshot().dealer.value).toEqual({ total: 17, soft: true, bust: false });
    expect(finish().entries[0].netPoints).toBe("0");
    expect(engine.snapshot().dealer.cards).toHaveLength(2);
  });

  test("dealer draws on soft 16, then loses to a higher live total; no further draws after 17", () => {
    const { engine, add, deal, act, finish } = fixture("10", "A", "9", "5", "2", "K");
    add(); deal(); expect(act("stand")).toBe(true);
    expect(engine.stepDealer()).toBe(true);
    expect(engine.snapshot().dealer.value!.total).toBe(18);
    expect(finish().entries[0].netPoints).toBe("100");
    expect(engine.snapshot().dealer.cards).toHaveLength(3);
  });

  test("Hit to 21 auto-stands for ordinary 1:1; dealer bust loses against surviving hand", () => {
    const { engine, add, deal, act, finish } = fixture("10", "9", "5", "7", "6", "10");
    add(); deal();
    expect(act("hit")).toBe(true);
    expect(engine.snapshot().phase).toBe("dealerTurn");
    expect(finish().entries[0]).toMatchObject({ netPoints: "100", hands: [{ outcome: "win" }] });
    expect(engine.snapshot().dealer.value!.bust).toBe(true);
  });

  test("player bust loses even if dealer would bust; dealer need not draw when all players bust", () => {
    const { engine, add, deal, act, finish } = fixture("10", "9", "9", "6", "5", "K");
    add(); deal(); expect(act("hit")).toBe(true);
    expect(finish().entries[0]).toMatchObject({ netPoints: "-100", hands: [{ outcome: "bust" }] });
    expect(engine.snapshot().dealer.cards).toHaveLength(2);
  });

  test("Double is one card, forces Stand and may exceed initial 50k limit", () => {
    const { engine, add, deal, act, finish } = fixture("5", "10", "6", "8", "10");
    for (let i = 0; i < 10; i++) expect(add(0, "a", 5000)).toBe(true);
    deal();
    expect(act("double")).toBe(true);
    expect(engine.snapshot().players[0].hands[0]).toMatchObject({ bet: 100_000, status: "stood", value: { total: 21 } });
    expect(finish().entries[0].netPoints).toBe("100000");
  });

  test("only accepted actions publish a public per-hand indicator", () => {
    const { engine, add, deal, act, elapse } = fixture("4", "10", "4", "7", "2");
    add(); deal();
    const first = engine.snapshot().activeTurn!;
    expect(engine.act(0, "wrong-user", first.turnId, "hit")).toBe(false);
    expect(engine.snapshot().players[0].hands[0].lastAction).toBeUndefined();
    expect(act("hit")).toBe(true);
    expect(engine.snapshot().players[0].hands[0].lastAction).toEqual({ action: "hit", at: 9000 });
    elapse(200);
    expect(act("stand")).toBe(true);
    expect(engine.snapshot().players[0].hands[0]).toMatchObject({ status: "stood", lastAction: { action: "stand", at: 9200 } });
  });

  test("Hit disables Double and Split on the same hand; only the current user and turn token may act", () => {
    const { engine, add, deal, act } = fixture("4", "10", "4", "7", "2");
    add(); deal();
    const previous = engine.snapshot().activeTurn!;
    expect(engine.act(0, "b", previous.turnId, "split")).toBe(false);
    expect(engine.act(1, "a", previous.turnId, "stand")).toBe(false);
    expect(act("hit")).toBe(true);
    const current = engine.snapshot().activeTurn!;
    expect(current.actions).toEqual(["hit", "stand"]);
    expect(current.turnId).not.toBe(previous.turnId);
    expect(engine.act(0, "a", previous.turnId, "hit")).toBe(false);
    expect(act("double")).toBe(false);
    expect(act("split")).toBe(false);
  });

  test("Split accepts equal-value different ranks; no re-split; second hand receives its next card after first hand ends", () => {
    const { engine, add, deal, act, finish } = fixture("J", "10", "K", "7", "Q", "A");
    add(); deal();
    expect(act("split")).toBe(true);
    let view = engine.snapshot();
    expect(view.players[0].hands.map(hand => hand.cards.map(c => c.rank))).toEqual([["J", "Q"], ["K"]]);
    expect(view.activeTurn!.actions).not.toContain("split");
    expect(act("split")).toBe(false);
    expect(act("stand")).toBe(true);
    view = engine.snapshot();
    expect(view.players[0].hands[1]).toMatchObject({ status: "stood", value: { total: 21 }, bet: 100 });
    expect(view.phase).toBe("dealerTurn");
    expect(finish().entries[0]).toMatchObject({ netPoints: "200", hands: [{ outcome: "win" }, { outcome: "win" }] });
  });

  test("split Aces each get one card, cannot Hit/Double and win ordinary 1:1", () => {
    const { engine, add, deal, act, finish } = fixture("A", "10", "A", "7", "K", "Q");
    add(); deal(); expect(act("split")).toBe(true);
    expect(engine.snapshot().activeTurn).toBeNull();
    expect(engine.snapshot().players[0].hands).toEqual([
      expect.objectContaining({ status: "stood", bet: 100, value: { total: 21, soft: true, bust: false } }),
      expect.objectContaining({ status: "stood", bet: 100, value: { total: 21, soft: true, bust: false } }),
    ]);
    expect(finish().entries[0].netPoints).toBe("200");
  });

  test("Double after split is allowed for both original 50,000 hands, with exact independent settlements", () => {
    const { engine, add, deal, act, finish } = fixture("8", "10", "8", "8", "3", "10", "2", "7");
    for (let i = 0; i < 10; i++) expect(add(0, "a", 5000)).toBe(true);
    deal();
    expect(act("split")).toBe(true);
    expect(act("double")).toBe(true);
    expect(engine.snapshot().activeTurn?.handIndex).toBe(1);
    expect(act("double")).toBe(true);
    expect(finish().entries[0]).toMatchObject({
      netPoints: "0", hands: [{ bet: 100_000, netPoints: "100000" }, { bet: 100_000, netPoints: "-100000" }],
    });
  });

  test("15-second decision expiry stands; a late action cannot act on the next player", () => {
    const { engine, add, deal, elapse } = fixture("9", "8", "10", "7", "8", "7");
    add(1, "a"); add(0, "b"); deal();
    const first = engine.snapshot().activeTurn!;
    expect(first.deadline).toBe(24_000);
    elapse(15_000);
    expect(engine.act(1, "a", first.turnId, "hit")).toBe(false);
    expect(engine.snapshot().players[0].hands[0].status).toBe("stood");
    expect(engine.snapshot().activeTurn).toMatchObject({ seat: 0, userId: "b", deadline: 39_000 });
    elapse(15_000);
    expect(engine.tick()).toBe(true);
    expect(engine.snapshot().phase).toBe("dealerTurn");
    expect(engine.nextDeadline).toBeNull();
  });

  test("depart in betting removes only that user's wager, cancelling countdown if it was the last", () => {
    const { engine, add } = fixture();
    add(0, "a"); add(1, "b");
    expect(engine.depart(0, "b")).toBe(false);
    expect(engine.depart(0, "a")).toBe(true);
    expect(engine.nextDeadline).toBe(9000);
    expect(add(0, "c")).toBe(true);
    expect(engine.depart(0, "c")).toBe(true);
    expect(engine.depart(1, "b")).toBe(true);
    expect(engine.nextDeadline).toBeNull();
    expect(engine.snapshot().bets).toEqual([]);
  });

  test("depart after closing preserves the original identity and synchronously settles if all bettors left", () => {
    const { engine, add, lock } = fixture("10", "9", "8", "8", "5", "7", "2");
    add(0, "a"); add(2, "b"); lock();
    expect(engine.depart(2, "b")).toBe(true);
    expect(engine.snapshot().phase).toBe("dealing");
    expect(engine.depart(0, "a")).toBe(true);
    expect(engine.snapshot().phase).toBe("settlement");
    expect(engine.snapshot().settlement!.entries.map(entry => [entry.userId, entry.netPoints]))
      .toEqual([["a", "100"], ["b", "-100"]]);
    expect(engine.depart(0, "a")).toBe(false);
    expect(engine.collect()).toBe(true);
    expect(engine.nextRound()).toBe(true);
    expect(engine.snapshot()).toMatchObject({ roundId: "fixture:2", phase: "betting", bets: [], players: [], settlement: null });
    expect(engine.nextRound()).toBe(false);
    expect(add(0, "replacement")).toBe(true);
  });

  test("depart while a split hand is pending auto-Stands both hands, preserves settlement for the departed user", () => {
    const { engine, add, deal, act, arrive, finish } = fixture("8", "10", "10", "8", "7", "7", "3", "9");
    add(1, "a"); add(0, "b"); deal();
    expect(act("split")).toBe(true);
    expect(engine.depart(1, "a")).toBe(true);
    arrive();
    expect(engine.snapshot().players[0].hands.map(hand => hand.status)).toEqual(["stood", "stood"]);
    expect(engine.snapshot().activeTurn?.seat).toBe(0);
    expect(act("stand")).toBe(true);
    expect(finish().entries[0]).toMatchObject({ userId: "a", netPoints: "-100", hands: [{ netPoints: "-100" }, { netPoints: "0" }] });
  });

  test("all departed during a dealer draw phase settle before runtime disposal", () => {
    const { engine, add, deal, act } = fixture("10", "4", "8", "6", "K");
    add(); deal(); expect(act("stand")).toBe(true);
    expect(engine.depart(0, "a")).toBe(true);
    expect(engine.snapshot().phase).toBe("settlement");
    expect(engine.snapshot().settlement!.entries[0]).toMatchObject({ userId: "a", netPoints: "-100" });
  });

  test("settlement snapshots are detached, immutable from caller perspective, and serializable", () => {
    const { engine, add, deal, finish } = fixture("A", "7", "K", "10");
    add(); deal();
    const first = finish();
    first.entries[0].netPoints = "-999";
    first.entries[0].hands[0].netPoints = "-999";
    expect(engine.snapshot().settlement!.entries[0].netPoints).toBe("150");
    expect(engine.snapshot().settlement!.entries[0].hands[0].netPoints).toBe("150");
    expect(JSON.stringify(engine.snapshot())).toContain('"roundId":"fixture:1"');
  });
  test("each deal event delivers one card in physical order, with a distinct hidden dealer check before decisions", () => {
    const { engine, add, lock, elapse } = fixture("2", "3", "4", "5", "6", "7", "8", "9");
    add(0, "a"); add(5, "b"); add(2, "c"); lock();
    const order = [5, 0, 2, null, 5, 0, 2, null];
    for (let i = 0; i < order.length; i++) {
      expect(engine.deal()).toBe(true);
      const view = engine.snapshot();
      expect(view.lastDeal).toMatchObject({ sequence: i + 1, seat: order[i], cardIndex: i < 4 ? 0 : 1 });
      expect(view.activeTurn).toBeNull();
      expect(view.dealer.hiddenCards).toBe(i === 7 ? 1 : 0);
    }
    expect(engine.snapshot().phase).toBe("dealerCheck");
    expect(engine.snapshot().lastDeal?.faceUp).toBe(false);
    expect(JSON.stringify(engine.snapshot())).not.toContain('"rank":"9"');
    expect(engine.deal()).toBe(false);
    elapse(250);
    expect(engine.checkDealer()).toBe(true);
    expect(engine.snapshot().activeTurn).toMatchObject({ seat: 5, deadline: 24_250 });
  });

  test("all six players act in physical right-to-left order before dealer reveal", () => {
    const { engine, add, deal, act, finish } = fixture(
      "2", "2", "2", "2", "2", "2", "10", "3", "3", "3", "3", "3", "3", "7");
    for (const seat of blackjackSeats) add(seat, "p" + seat);
    deal();
    for (const seat of blackjackPlayOrder) {
      expect(engine.snapshot().activeTurn?.seat).toBe(seat);
      expect(engine.snapshot().dealer.hiddenCards).toBe(1);
      expect(act("stand")).toBe(true);
    }
    expect(engine.snapshot().phase).toBe("dealerTurn");
    expect(engine.snapshot().dealer.value?.total).toBe(17);
    expect(finish().entries.map(entry => entry.seat)).toEqual(blackjackPlayOrder);
  });

  test("dealer natural is checked only after all cards arrive, reveals without ever offering a player turn", () => {
    const { engine, add, lock } = fixture("8", "A", "8", "K");
    add(); lock();
    for (let i=0;i<4;i++) expect(engine.deal()).toBe(true);
    expect(engine.snapshot()).toMatchObject({
      phase: "dealerCheck", activeTurn: null, dealer: {hiddenCards: 1, value: null},
      lastDeal: {seat: null, cardIndex: 1, faceUp: false}
    });
    expect(JSON.stringify(engine.snapshot())).not.toContain('"rank":"K"');
    expect(engine.checkDealer()).toBe(true);
    expect(engine.snapshot().phase).toBe("insurance");
    expect(engine.insure(0,"a","decline")).toBe(true);
    expect(engine.checkDealer()).toBe(true);
    expect(engine.snapshot()).toMatchObject({
      phase: "dealerTurn", activeTurn: null, settlement: null,
      dealer: {hiddenCards: 0, value: {total: 21}}
    });
    expect(engine.act(0,"a",1,"split")).toBe(false);
    expect(engine.stepDealer()).toBe(true);
    expect(engine.snapshot().settlement?.entries[0].netPoints).toBe("-100");
  });

  test("hit and split draw events lock action until card arrival and issue a fresh token", () => {
    const { engine, add, deal, elapse } = fixture("8", "10", "8", "7", "2", "3", "4");
    add(); deal();
    const first = engine.snapshot().activeTurn!;
    expect(engine.act(0, "a", first.turnId, "split")).toBe(true);
    let view = engine.snapshot();
    expect(view.activeTurn).toBeNull();
    expect(view.lastDeal).toMatchObject({ seat: 0, handIndex: 0, cardIndex: 1, sequence: 5 });
    expect(engine.act(0, "a", first.turnId, "hit")).toBe(false);
    elapse(250);
    expect(engine.stepPlayer()).toBe(true);
    const second = engine.snapshot().activeTurn!;
    expect(second.deadline).toBe(24_250);
    expect(second.turnId).not.toEqual(first.turnId);
    expect(engine.act(0, "a", second.turnId, "hit")).toBe(true);
    view = engine.snapshot();
    expect(view.activeTurn).toBeNull();
    expect(view.lastDeal).toMatchObject({ seat: 0, handIndex: 0, cardIndex: 2, sequence: 6 });
    elapse(250);
    expect(engine.stepPlayer()).toBe(true);
    expect(engine.snapshot().activeTurn?.deadline).toBe(24_500);
  });

  test("rebet preserves only immediately prior initial locked wager, never doubling from gameplay; resets if seat/round is skipped", () => {
    const { engine, add, deal, act, finish } = fixture("5", "10", "6", "7", "10");
    expect(engine.bet(0, "a", {kind: "rebet"})).toBe(false);
    add(0, "a", 200); add(0, "a", 100); deal();
    expect(act("double")).toBe(true);
    finish();
    expect(engine.rebetAmount(0, "a")).toBe(0);
    expect(engine.collect()).toBe(true);
    expect(engine.snapshot().phase).toBe("collecting");
    expect(engine.nextRound()).toBe(true);
    expect(engine.rebetAmount(0, "a")).toBe(300);
    expect(engine.rebetAmount(0, "b")).toBe(0);
    expect(engine.bet(0, "a", {kind: "rebet"})).toBe(true);
    expect(engine.nextDeadline).not.toBeNull();
    expect(engine.snapshot().bets[0].amount).toBe(300);
    expect(engine.bet(0, "a", {kind: "rebet"})).toBe(false);
    expect(engine.bet(0, "a", {kind: "undo"})).toBe(true);
    expect(engine.snapshot().bets[0].amount).toBe(0);
    // Another participant plays while a sits out.
    add(1, "b", 100); deal(); act("stand"); finish();
    engine.collect(); engine.nextRound();
    expect(engine.rebetAmount(0, "a")).toBe(0);
    expect(engine.rebetAmount(1, "b")).toBe(100);
    expect(engine.depart(1, "b")).toBe(true);
    expect(engine.rebetAmount(1, "b")).toBe(0);
    expect(engine.rebetAmount(2, "b")).toBe(0);
  });

  function startInsurance(ranks: Rank[], seats: Array<[number, string, number]> = [[0,"a",100]]) {
    const f = fixture(...ranks);
    for (const [seat, userId, amount] of seats) expect(f.add(seat,userId,amount)).toBe(true);
    f.lock();
    while (f.engine.snapshot().phase === "dealing") expect(f.engine.deal()).toBe(true);
    expect(f.engine.snapshot().phase).toBe("dealerCheck");
    expect(f.engine.checkDealer()).toBe(true);
    expect(f.engine.snapshot().phase).toBe("insurance");
    return f;
  }

  test.each([["K","push","0"],["7","blackjack","300"]] as const)(
    "disabled insurance skips Even Money on natural hand with dealer hole %s and retains normal payout", (hole,outcome,netPoints) => {
      let now=1000;
      const engine=new BlackjackEngine({now:()=>now,insuranceEnabled:false,shoeFactory:()=>cards("A","A","K",hole)});
      expect(engine.bet(0,"a",{kind:"add",amount:200})).toBe(true);
      now+=8000;expect(engine.tick()).toBe(true);
      while(engine.snapshot().phase==="dealing") expect(engine.deal()).toBe(true);
      expect(engine.snapshot()).toMatchObject({phase:"dealerCheck",insuranceEnabled:false,insurance:[],insuranceDeadline:null,dealer:{hiddenCards:1}});
      expect(engine.checkDealer()).toBe(true);
      expect(engine.snapshot().phase).toBe("dealerTurn");
      expect(engine.insure(0,"a","evenMoney")).toBe(false);
      expect(engine.insure(0,"a","insurance")).toBe(false);
      while(engine.snapshot().phase==="dealerTurn") expect(engine.stepDealer()).toBe(true);
      const result=engine.snapshot().settlement!.entries[0];
      expect(result).toMatchObject({netPoints,hands:[{outcome,netPoints}]});
      expect(result.insurance).toBeUndefined();
    },
  );

  test("disabled insurance permits normal turns immediately for a non-natural dealer and protects the hole card", () => {
    let now=1000;
    const engine=new BlackjackEngine({now:()=>now,insuranceEnabled:false,shoeFactory:()=>cards("10","A","9","7")});
    expect(engine.bet(0,"a",{kind:"add",amount:200})).toBe(true);
    now+=8000;expect(engine.tick()).toBe(true);
    while(engine.snapshot().phase==="dealing") expect(engine.deal()).toBe(true);
    expect(engine.checkDealer()).toBe(true);
    expect(engine.snapshot()).toMatchObject({phase:"playerTurns",insurance:[],insuranceDeadline:null,activeTurn:{seat:0},dealer:{hiddenCards:1,value:null}});
    expect(engine.insure(0,"a","insurance")).toBe(false);
    const turn=engine.snapshot().activeTurn!;
    expect(engine.act(0,"a",turn.turnId,"stand")).toBe(true);
    while(engine.snapshot().phase==="dealerTurn") expect(engine.stepDealer()).toBe(true);
    expect(engine.snapshot().settlement!.entries[0]).toMatchObject({netPoints:"200",hands:[{outcome:"win",netPoints:"200"}]});
    expect(engine.snapshot().settlement!.entries[0].insurance).toBeUndefined();
  });

  test("Ace offers eight seconds of simultaneous insurance; hole stays private, late choices decline", () => {
    const {engine,elapse} = startInsurance(["8","9","A","9","8","K"],[[0,"a",100],[1,"b",100]]);
    expect(engine.nextDeadline).toBe(17_000);
    expect(engine.snapshot()).toMatchObject({insuranceDeadline:17_000,activeTurn:null,
      dealer:{cards:[{rank:"A"}],hiddenCards:1,value:null}});
    expect(JSON.stringify(engine.snapshot())).not.toContain('"rank":"K"');
    expect(engine.insure(1,"a","insurance")).toBe(false);
    expect(engine.insure(0,"a","evenMoney")).toBe(false);
    expect(engine.insure(0,"a","insurance")).toBe(true);
    expect(engine.insure(0,"a","decline")).toBe(false);
    expect(engine.snapshot().insurance?.find(entry => entry.seat===0)).toMatchObject({choice:"insurance",amount:50});
    elapse(7_999);
    expect(engine.tick()).toBe(false);
    elapse(1);
    expect(engine.insure(1,"b","insurance")).toBe(false);
    expect(engine.snapshot()).toMatchObject({phase:"dealerCheck", insuranceDeadline:null, dealer:{hiddenCards:1}});
    expect(engine.snapshot().insurance?.find(entry=>entry.seat===1)?.choice).toBe("decline");
    expect(engine.checkDealer()).toBe(true);
    expect(engine.stepDealer()).toBe(true);
    expect(engine.snapshot().settlement!.entries.find(entry=>entry.userId==="a")).toMatchObject({
      netPoints:"0",hands:[{netPoints:"-100"}],insurance:{choice:"insurance",amount:50,netPoints:"100"}});
    expect(engine.snapshot().settlement!.entries.find(entry=>entry.userId==="b")).toMatchObject({
      netPoints:"-100",insurance:{choice:"decline",amount:0,netPoints:"0"}});
  });

  test("insurance against non-natural loses half initial stake, main result stays independent, early decisions close immediately", () => {
    const {engine,act,finish} = startInsurance(["10","A","9","7"],[[0,"a",200]]);
    expect(engine.insure(0,"a","insurance")).toBe(true);
    expect(engine.snapshot()).toMatchObject({phase:"dealerCheck",insuranceDeadline:null,activeTurn:null});
    expect(engine.checkDealer()).toBe(true);
    expect(engine.snapshot().dealer.hiddenCards).toBe(1);
    act("stand");
    expect(finish().entries[0]).toMatchObject({netPoints:"100",hands:[{outcome:"win",netPoints:"200"}],
      insurance:{choice:"insurance",amount:100,netPoints:"-100"}});
  });

  test.each(["K","7"] as const)("even money pays exactly 1:1 against dealer hole %s and no additional side wager", hole => {
    const {engine,finish} = startInsurance(["A","A","K",hole],[[0,"a",200]]);
    expect(engine.snapshot().insurance![0].canEvenMoney).toBe(true);
    expect(engine.insure(0,"a","evenMoney")).toBe(true);
    expect(engine.insure(0,"a","insurance")).toBe(false);
    expect(engine.checkDealer()).toBe(true);
    expect(engine.snapshot().activeTurn).toBeNull();
    expect(finish().entries[0]).toMatchObject({
      netPoints:"200",hands:[{outcome:"blackjack",netPoints:"200"}],
      insurance:{choice:"evenMoney",amount:0,netPoints:"0"}});
  });

  test("multiple seats under one user settle independently and locked insurance remains liable on departure", () => {
    const {engine} = startInsurance(["A","8","A","K","9","K"],[[0,"a",100],[1,"a",200]]);
    expect(engine.insure(1,"a","evenMoney")).toBe(true);
    expect(engine.insure(0,"a","insurance")).toBe(true);
    expect(engine.depart(0,"a")).toBe(true);
    expect(engine.depart(1,"a")).toBe(true);
    expect(engine.snapshot().settlement!.entries).toMatchObject([
      {seat:1,userId:"a",netPoints:"200",insurance:{choice:"evenMoney",amount:0,netPoints:"0"}},
      {seat:0,userId:"a",netPoints:"0",insurance:{choice:"insurance",amount:50,netPoints:"100"}}
    ]);
  });

  test("departure declines unchosen insurance but doesn't undo another seat's accepted choice", () => {
    const {engine} = startInsurance(["8","9","A","9","8","K"],[[0,"a",100],[1,"a",100]]);
    expect(engine.insure(0,"a","insurance")).toBe(true);
    expect(engine.depart(1,"a")).toBe(true);
    expect(engine.snapshot().phase).toBe("dealerCheck");
    expect(engine.snapshot().insurance).toMatchObject([
      {seat:1,choice:"decline",amount:0},{seat:0,choice:"insurance",amount:50}]);
    expect(engine.checkDealer()).toBe(true);
    expect(engine.stepDealer()).toBe(true);
    expect(engine.snapshot().settlement!.entries.map(entry=>entry.netPoints)).toEqual(["-100","0"]);
  });

  test("all locked bettor departures before an Ace offer synchronously decline and settle", () => {
    const {engine,add,lock} = fixture("8","9","A","9","8","K");
    add(0,"a"); add(1,"a"); lock();
    expect(engine.depart(0,"a")).toBe(true);
    expect(engine.depart(1,"a")).toBe(true);
    expect(engine.snapshot()).toMatchObject({phase:"settlement",insuranceDeadline:null,
      insurance:[{seat:1,choice:"decline"},{seat:0,choice:"decline"}],
      settlement:{entries:[{seat:1,netPoints:"-100"},{seat:0,netPoints:"-100"}]}});
    expect(engine.nextDeadline).toBeNull();
  });

});
