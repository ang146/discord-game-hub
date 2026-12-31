import { useLayoutEffect, useRef, type RefObject } from "react";
import { blackjackCollectMs, blackjackDealMs, type BlackjackGameSnapshot } from "../../../../shared/games/blackjack/types";
import styles from "./BlackjackTable.module.css";

/** Address the visible slot, not the card face (several decks can share a face). */
export function blackjackCardTarget(seat: number | null, hand: number, index: number) {
  return seat == null ? `dealer:${index}` : `${seat}:${hand}:${index}`;
}

type Flight = { cancel: () => void };
type Kind = "deal" | "reveal" | "collect";
type Previous = {
  runtimeId: string;
  roundId: string;
  phase: BlackjackGameSnapshot["phase"];
  sequence: number | null;
  hiddenCards: number;
  disconnected: boolean;
};

function center(box: DOMRect) {
  return [box.left + box.width / 2, box.top + box.height / 2] as const;
}

/** Animate a separate, non-interactive visual copy so the real card slot and
 * hit boxes retain their authoritative layout, even during a flight. */
function fly(slot: HTMLElement, layer: HTMLDivElement, point: Element | null, kind: Kind, delay: number): Flight | undefined {
  const card = slot.firstElementChild as HTMLElement | null;
  if (!card || (kind !== "reveal" && !point)) return undefined;
  const box = card.getBoundingClientRect();
  const layerBox = layer.getBoundingClientRect();
  if (!box.width || !box.height || !layerBox.width) return undefined;
  const destination = point ? center(point.getBoundingClientRect()) : center(box);
  const source = center(box);
  const dx = destination[0] - source[0], dy = destination[1] - source[1];

  const visual = document.createElement("div");
  visual.className = styles.flyingCard;
  visual.dataset.animation = kind;
  visual.setAttribute("aria-hidden", "true");
  Object.assign(visual.style, {
    left: `${box.left - layerBox.left}px`, top: `${box.top - layerBox.top}px`,
    width: `${box.width}px`, height: `${box.height}px`,
  });
  const face = card.cloneNode(true) as HTMLElement;
  Object.assign(face.style, { width: "100%", height: "100%", visibility: "visible" });
  const appearance = getComputedStyle(card);
  for (const property of ["--pip-size", "--stack-center-display", "--stack-index-display",
    "--stack-index-direction", "--stack-index-left"]) {
    const value = appearance.getPropertyValue(property);
    if (value) face.style.setProperty(property, value);
  }
  if (kind === "reveal") {
    visual.classList.add(styles.flippingCard);
    const back = document.createElement("span");
    back.className = styles.flipBack;
    visual.append(face, back);
  } else {
    visual.append(face);
  }
  layer.append(visual);
  const originalVisibility = slot.style.visibility;
  slot.style.visibility = "hidden";
  const frames: Keyframe[] = kind === "deal"
    ? [
      { transform: `translate(${dx}px,${dy}px) scale(.52) rotate(-18deg)`, opacity: .92 },
      { transform: "translate(0,0) scale(1) rotate(0)", opacity: 1 },
    ]
    : kind === "reveal"
      ? [{ transform: "perspective(300px) rotateY(180deg)" }, { transform: "perspective(300px) rotateY(0deg)" }]
      : [
        { transform: "translate(0,0) scale(1) rotate(0)", opacity: 1 },
        { transform: `translate(${dx}px,${dy}px) scale(.35) rotate(14deg)`, opacity: .25 },
      ];
  const animation = visual.animate(frames, {
    delay, duration: kind === "collect" ? blackjackCollectMs - 110 : blackjackDealMs - 20,
    fill: "both", easing: kind === "collect" ? "ease-in-out" : "cubic-bezier(.22,.7,.2,1)",
  });
  let cancelled = false;
  const dispose = () => {
    if (cancelled) return;
    cancelled = true;
    animation.cancel();
    visual.remove();
    slot.style.visibility = originalVisibility;
  };
  animation.finished.then(() => {
    visual.remove();
    // The retained collecting snapshot must not make the original card pop back.
    if (kind !== "collect") dispose();
  }, dispose);
  return { cancel: dispose };
}

/** Every move is triggered only by a contiguous fresh public event. A fresh
 * mount/reconnection or skipped event renders the current snapshot immediately. */
export function useBlackjackMotion(
  game: BlackjackGameSnapshot | undefined,
  disconnected: boolean,
  tableRef: RefObject<HTMLDivElement | null>,
  layerRef: RefObject<HTMLDivElement | null>,
) {
  const previous = useRef<Previous | null>(null);
  const flights = useRef(new Map<HTMLElement, Flight>());
  const clear = () => {
    for (const flight of flights.current.values()) flight.cancel();
    flights.current.clear();
  };

  useLayoutEffect(() => {
    const old = previous.current;
    const sequence = game?.lastDeal?.sequence ?? (old?.runtimeId === game?.runtimeId ? old?.sequence ?? null : null);
    previous.current = game ? {
      runtimeId: game.runtimeId, roundId: game.roundId, phase: game.phase, sequence,
      hiddenCards: game.dealer.hiddenCards, disconnected,
    } : null;
    const table = tableRef.current, layer = layerRef.current;
    if (!game || !table || !layer || !old || old.runtimeId !== game.runtimeId ||
      old.roundId !== game.roundId || disconnected || old.disconnected ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      clear();
      return;
    }

    if (game.lastDeal && old.sequence != null && game.lastDeal.sequence > old.sequence + 1) {
      clear();
      return;
    }

    // Cancelling an old flight on the same slot is safe when split changes DOM.
    const start = (slot: HTMLElement | null, point: Element | null, kind: Kind, delay = 0) => {
      if (!slot) return;
      flights.current.get(slot)?.cancel();
      const flight = fly(slot, layer, point, kind, delay);
      if (flight) flights.current.set(slot, flight);
    };
    if (old.phase === "collecting" && game.phase !== "collecting") clear();
    if (game.phase === "collecting" && old.phase === "settlement") {
      clear();
      const discard = table.querySelector("[data-discard-origin]");
      table.querySelectorAll<HTMLElement>("[data-card-target]").forEach((slot, index) =>
        start(slot, discard, "collect", Math.min(index * 7, 90)));
      return;
    }
    const holeRevealed = old.hiddenCards > 0 && game.dealer.hiddenCards === 0 && game.dealer.cards.length > 1;
    if (holeRevealed) {
      start(table.querySelector<HTMLElement>('[data-card-target="dealer:1"]'), null, "reveal");
    }
    const event = game.lastDeal;
    const contiguous = event && (old.sequence == null
      ? (old.phase === "betting" || old.phase === "dealing") && game.phase === "dealing"
      : event.sequence === old.sequence + 1);
    if (event && contiguous && !(holeRevealed && event.seat == null && event.cardIndex === 1)) {
      const address = blackjackCardTarget(event.seat, event.handIndex, event.cardIndex);
      start(table.querySelector<HTMLElement>(`[data-card-target="${address}"]`),
        table.querySelector("[data-shoe-origin]"), "deal");
    }
    // Drop references to removed card slots after split/collection.
    for (const [slot, flight] of flights.current) {
      if (!slot.isConnected) { flight.cancel(); flights.current.delete(slot); }
    }
  }, [game, disconnected, tableRef, layerRef]);

  useLayoutEffect(() => {
    const active = flights.current;
    return () => {
      for (const flight of active.values()) flight.cancel();
      active.clear();
      previous.current = null;
    };
  }, []);
}
