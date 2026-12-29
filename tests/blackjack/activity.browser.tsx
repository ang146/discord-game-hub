import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { V2PlatformPage } from "../../client/src/platform/V2PlatformPage";
import { V2_SNAPSHOT_EVENT, V2_SOCKET_EVENTS as events } from "../../shared/platform/v2SocketEvents";
import { BLACKJACK_ACTION, type BlackjackGameSnapshot } from "../../shared/games/blackjack/types";
import { betting, playing, room } from "./tableFixture";

const games = [
  { ...room.selectedGame, gameId: "big-two", displayName: "Big Two", maxPlayers: 4 },
  room.selectedGame,
];
const lobby = { guildId: "offline", rooms: [] };
const waiting = {
  ...room, hostUserId: "2",
  members: room.members.map(m => ({ ...m, permanentScore: m.userId === "2" ? "123456" : undefined })),
};
const live = (game: BlackjackGameSnapshot) => ({
  ...room, hostUserId: "2", game, status: "IN_PLAY", hasActiveGame: true, activeGameGameId: "blackjack",
});
const requests: { event: string; payload: unknown; ack: (data: unknown) => void }[] = [];
const listeners = new Set<(snapshot: unknown) => void>();
// Only the offline bundle aliases socket.io-client to this module.
export function io() {
  return {
    connected: true,
    io: { on() {}, off() {} },
    on(event: string, fn: (value: unknown) => void) {
      if (event === V2_SNAPSHOT_EVENT) listeners.add(fn);
    },
    off(_event: string, fn: (value: unknown) => void) { listeners.delete(fn); },
    emit(event: string, payload: unknown, ack?: (data: unknown) => void) {
      if (ack) requests.push({ event, payload, ack });
    },
  };
}

const tick = () => new Promise(resolve => setTimeout(resolve, 20));
const find = (selector: string) => document.querySelector<HTMLElement>(selector);
function check(condition: unknown, label: string): asserts condition {
  if (!condition) throw Error(label);
}
function click(label: string) {
  const button = Array.from(document.querySelectorAll("button")).find(b =>
    b.ariaLabel === label || b.textContent === label || b.textContent === label + " ▾");
  check(button && !button.disabled, label);
  flushSync(() => button.click());
}
function push(next: unknown) {
  flushSync(() => listeners.forEach(fn => fn({ games, lobby, room: next })));
}
async function reply(event: string, data: unknown, expected?: object) {
  check(requests.length === 1, event + " pending " + requests.length);
  const request = requests.shift()!;
  check(request.event === event, request.event);
  if (expected) check(JSON.stringify(expected) === JSON.stringify(request.payload), event + " payload");
  request.ack({ ok: true, data });
  await tick();
}
const target = { roomId: "room", runtimeId: "runtime", roundId: "round" };
const split = playing(true);
const settled = {
  ...split, phase: "settlement" as const, activeTurn: null,
  dealer: { cards: [...split.dealer.cards, { rank: "9" as const, suit: "♣" as const }], hiddenCards: 0,
    value: { total: 19, soft: false, bust: false } },
  players: split.players.map(player => ({
    ...player, hands: player.hands.map((hand, index) => ({
      ...hand, status: "stood" as const,
      ...(index === 1 && {
        cards: [...hand.cards, { rank: "2" as const, suit: "♦" as const }, { rank: "K" as const, suit: "♣" as const }],
        value: { ...hand.value, total: 20 },
      }),
    })),
  })),
  settlement: { roundId: "round", entries: [{ seat: 2 as const, userId: "2", netPoints: "0", hands: [
    { handIndex: 0, outcome: "loss" as const, bet: 600, netPoints: "-600" },
    { handIndex: 1, outcome: "win" as const, bet: 600, netPoints: "600" },
  ] }] },
};
function checkLayout(felt: Element) {
  const rect = (el: Element) => el.getBoundingClientRect();
  const boxes = Array.from(document.querySelectorAll(
    "header > *, [data-seat] > *, [data-dealer-cards], [data-dealer-cards] + span, [aria-live=polite], [role=progressbar]",
  )).filter(el => rect(el).height && rect(el).width);
  for (const [i, el] of boxes.entries()) {
    const a = rect(el);
    for (const other of boxes.slice(i + 1)) {
      const b = rect(other);
      check(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top,
        "collision " + el.className + "/" + other.className + JSON.stringify([a,b]));
    }
  }
  for (const stack of felt.querySelectorAll("[data-stack]")) {
    const next = stack.parentElement!.nextElementSibling?.querySelector("[data-stack]");
    if (next) check(rect(stack).right < rect(next).left, "split collision");
    const cards = Array.from(stack.children);
    for (const [i, wrapper] of cards.entries()) {
      const card = wrapper.firstElementChild!;
      const corner = card.lastElementChild!;
      const box = rect(card);
      check(box.width >= (felt.clientWidth >= 1200 ? 65 : 32), "small card " + box.width);
      check(corner.children.length === 2 && rect(corner).left >= box.left && rect(corner).bottom <= box.bottom,
        "missing index");
      if (cards[i + 1]) {
        const above = rect(cards[i + 1]);
        check(above.top < box.top && above.bottom > box.top && above.bottom <= rect(corner).top,
          "covered index " + JSON.stringify([above, rect(corner)]));
      }
    }
  }
}

async function verify() {
  localStorage.setItem("v2.audio.2", JSON.stringify({ musicMuted: true, effectsMuted: true }));
  // Anchor the fixed room to the requested size during Chrome's initial resize.
  const container = document.getElementById("root")!;
  const [width, height] = location.search.slice(1).split("x").map(Number);
  Object.assign(container.style, { width: width + "px", height: height + "px", transform: "translateZ(0)" });
  const root = createRoot(container);
  flushSync(() => root.render(<V2PlatformPage sdk={{ channelId: null } as never} userId="2" displayName="Alex" />));
  const bigTwo = { ...waiting, selectedGame: games[0], seats: room.seats.slice(0,4), members: room.members.slice(0,4) };
  await reply(events.SYNC, { games, lobby, room: bigTwo });
  click("Big Two");
  find('[data-category="casino"] button')!.click();
  await reply(events.CHANGE_SELECTED_GAME, waiting, { roomId: "room", gameId: "blackjack" });
  const felt = find("[data-phase]");
  check(felt && felt.textContent.includes("123456") && !document.body.textContent?.includes("Room settings"), "waiting");
  click("Blackjack");
  check(find('[data-category="cards"] button'), "host switch");
  click("Close");
  click("Ready");
  await reply(events.SET_READY, { ...waiting, serverTime: 1000, startsAt: 6000,
    members: waiting.members.map(m => ({ ...m, ready: true })) }, { roomId: "room", ready: true });
  check(find('[role="timer"]')?.textContent === "5", "countdown");
  push(live(betting()));
  check(felt === find("[data-phase]") && !find('[role="timer"]') && !felt.textContent.includes("123456"), "start");
  click("200");
  for (let i = 0; i < 3; i++) { click("Place bet 200"); await tick(); }
  for (const amount of [200,400,600]) {
    if (amount === 400) push(live(betting(amount)));
    await reply(BLACKJACK_ACTION, live(betting(amount === 400 ? 200 : amount)),
      { ...target, kind: "bet", action: { kind: "add", amount: 200 } });
    check(find('[data-seat="3"] button')?.textContent?.includes(String(amount)), "amount " + amount);
  }
  check(find('[role="timer"]')?.textContent === "8", "bet timer");
  for (const [label, kind, amount] of [["Double bet","double",1200],["Undo","undo",600],["Clear","clear",0]] as const) {
    click(label);
    await reply(BLACKJACK_ACTION, live(betting(amount)), { ...target, kind: "bet", action: { kind } });
  }
  click("Spectate");
  const observer = { ...room.members[2], role: "SPECTATOR", seatNumber: null };
  function watching(game: BlackjackGameSnapshot) {
    return { ...live({ ...game, mySeat: null, canBet: false }), spectators: [observer],
      members: room.members.map(m => m.userId === "2" ? observer : m),
      seats: room.seats.map(s => s.userId === "2" ? { ...s, userId: null } : s) };
  }
  await reply(events.BECOME_SPECTATOR, watching(betting()));
  find('[data-seat="3"] button')!.click();
  await reply(events.TAKE_SEAT, live(betting()), { roomId: "room", seatNumber: 3 });
  click("Place bet 200");
  click("Place bet 200");
  push(live({ ...betting(200), phase: "dealing", canBet: false, canChangeSeats: false }));
  await reply(BLACKJACK_ACTION, live(betting(200)));
  check(find('[data-phase="dealing"]'), "late ack");
  push(live(playing()));
  check(find('[aria-label="Hole card"]')?.textContent === "" && find('[role="timer"]')?.textContent === "15", "offer");
  click("Split");
  await reply(BLACKJACK_ACTION, live(split), { ...target, kind: "act", turnId: 7, action: "split" });
  click("Hit");
  await reply(BLACKJACK_ACTION, live(settled), { ...target, kind: "act", turnId: 8, action: "hit" });
  check(felt.textContent.includes("Loss -6") && felt.textContent.includes("Win +6") && !find('[aria-label="Hole card"]'), "results");
  push(watching({ ...playing(), players: playing().players.filter(p => p.seat !== 2) }));
  check(find('[data-seat="3"] button:disabled') && !find('[role="progressbar"]'), "spectator");
  // Stress both outer seats against the header and the centre seats against the dealer.
  const six = settled.players[2].hands[0];
  const seven = { ...six, cards: [...six.cards, six.cards[1]], value: { ...six.value, total: 20 } };
  const longHands = {
    ...settled,
    dealer: { ...settled.dealer, cards: [six.cards[0], ...six.cards.slice(1, 4), { rank: "5" as const, suit: "♦" as const }] },
    players: settled.players.map(player => ({ ...player, hands: [six, seven] })),
  };
  push(live(longHands));
  check(felt.querySelectorAll("[data-stack]").length === 12, "six split pairs");
  checkLayout(felt);
  const stage = location.hash.slice(1);
  push(stage === "waiting" ? waiting : live(stage === "betting" ? betting(600) : stage === "split" ? split : settled));
  check(felt.querySelectorAll("[data-seat]").length === 6 && felt.isConnected, "remount");
  for (const el of document.querySelectorAll("button,[data-seat]")) {
    const b = el.getBoundingClientRect();
    check(b.left >= 0 && b.top >= 0 && b.right <= width && b.bottom <= height, "overflow " + el.textContent + JSON.stringify(b));
  }
  checkLayout(felt);
  document.body.dataset.check = "passed";
}
verify().catch(error => { document.body.dataset.check = String(error); });
