// Offline browser fixture. Render public snapshots and capture commands without a transport.
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { BlackjackTable, type BlackjackTableSnapshot } from "../../client/src/games/blackjack/BlackjackTable";
import { room, betting, playing } from "./tableFixture";
import type { BlackjackBetAction, BlackjackSeat } from "../../shared/games/blackjack/types";

// Headless Chrome may resize its initial window after the first script runs.
const container = document.getElementById("root")!;
const [width, height] = location.search.slice(1).split("x").map(Number);
container.style.width = width + "px";
container.style.height = height + "px";
const root = createRoot(container);
const noop = async () => {};
const commands: string[] = [];
let amount = 0;
const history: number[] = [];
async function onBet(_seat: BlackjackSeat, action: BlackjackBetAction) {
  if (action.kind === "undo") amount = history.pop()!;
  else {
    history.push(amount);
    amount = action.kind === "add" ? amount + action.amount : action.kind === "double" ? amount * 2 : 0;
  }
  show(betting(amount));
}
function show(game?: BlackjackTableSnapshot, userId = "2", table = room) {
  flushSync(() =>
    root.render(
      <BlackjackTable
        room={game ? { ...table, status: "IN_PLAY" } : table}
        game={game}
        userId={userId}
        busy={false}
        onAct={async (_seat, id, action) => {
          commands.push(id + "-" + action);
        }}
        onBet={onBet}
        onReady={async () => {
          commands.push("ready");
        }}
        onSpectate={noop}
        onLeaveSeat={noop}
        onInsurance={noop}
        onTakeSeat={async (seat) => {
          commands.push("seat" + seat);
        }}
      />,
    ),
  );
}
function check(ok: unknown, message: string) {
  if (!ok) throw Error(message);
}
function click(label: string) {
  const button = Array.from(document.querySelectorAll("button")).find(
    (el) => el.textContent === label || el.ariaLabel === label,
  );
  check(button && !button.disabled, label);
  flushSync(() => button!.click());
}
function verify() {
  show();
  const felt = document.querySelector("[data-phase]");
  check(felt && felt.querySelectorAll("[data-seat]").length === 6, "seats");
  click("Ready");
  show(betting());
  check(felt === document.querySelector("[data-phase]"), "table replaced");
  click("200");
  for (let i = 0; i < 3; i++) click("Place bet 200");
  check(document.body.textContent?.includes("Bet 600 / 50,000"), "wager");
  click("Double bet");
  check(amount === 1200, "double");
  click("Undo");
  check(amount === 600, "undo");
  click("Clear");
  check(amount === 0, "clear");
  const vacant = {
    ...room,
    members: room.members.slice(0, 5),
    seats: room.seats.map((s) => (s.seatNumber === 6 ? { ...s, userId: null } : s)),
  };
  show(betting(), "2", vacant);
  const seat = document.querySelector<HTMLButtonElement>('[data-seat="6"] button')!;
  seat.click();
  show({ ...betting(), canChangeSeats: false }, "2", vacant);
  check(seat.disabled, "seats locked");
  show(playing());
  check(document.querySelectorAll('[aria-label="Hole card"]').length === 1, "hole");
  click("Stand");
  click("Double");
  click("Split");
  show(playing(true));
  check(!document.body.textContent?.includes("Split"), "resplit");
  click("Hit");
  show(playing(), "0");
  check(!document.querySelector("button:enabled"), "other turn");
  check(commands.join() === "ready,seat6,7-stand,7-double,7-split,8-hit", "turn tokens");
  const stage = location.hash.slice(1);
  show(stage === "waiting" ? undefined : stage === "betting" ? betting(600) : playing(stage === "split"));
  for (const el of document.querySelectorAll("[data-seat],button:not([data-value])")) {
    const box = el.getBoundingClientRect();
    check(
      box.top >= 0 && box.bottom <= height && box.left >= 0 && box.right <= width,
      "overflow " + el.textContent + JSON.stringify(box),
    );
  }
}
try {
  verify();
  document.body.dataset.check = "passed";
} catch (error) {
  document.body.dataset.check = String(error);
  throw error;
}
