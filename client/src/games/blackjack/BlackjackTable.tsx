import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { Card } from "../../shared/components/Card";
import { useMessages } from "../../shared/i18n/locale";
import { zhHK } from "../../shared/i18n/messages";
import { WaitingTotalScore } from "../../platform/WaitingTotalScore";
import { V2Avatar } from "../../platform/V2Avatar";
import type { V2RoomSnapshot } from "../../platform/types";
import {
  betDenominations,
  maximumBet,
  decisionTimeMs,
  type BlackjackAction,
  type BlackjackBetAction,
  type BlackjackGameSnapshot,
  type BlackjackSettlementHand,
  type BlackjackPublicHand,
  type BlackjackEquipment,
} from "../../../../shared/games/blackjack/types";
import { formatAccountScore } from "../../../../shared/platform/scoreUnits";
import { chipDenomination } from "./chipDenomination";
import styles from "./BlackjackTable.module.css";
import { blackjackCardTarget, useBlackjackMotion } from "./useBlackjackMotion";

export type BlackjackTableSnapshot = BlackjackGameSnapshot;

type Props = {
  room: V2RoomSnapshot<unknown>;
  game?: BlackjackTableSnapshot;
  userId: string;
  busy: boolean;
  addingChips?: boolean;
  onTakeSeat: (seat: number) => Promise<void>;
  onSpectate: () => Promise<void>;
  onReady: (ready: boolean) => Promise<void>;
  onBet: (action: BlackjackBetAction) => Promise<void>;
  onAct: (turnId: number, action: BlackjackAction) => Promise<void>;
};

type Denomination = (typeof betDenominations)[number];
// Seat numbers start at the two centre positions, then alternate outward.
const positions = [
  [42, 3],
  [58, 3],
  [26, 11],
  [74, 11],
  [10, 28],
  [90, 28],
] as const;
const actionSeconds = decisionTimeMs / 1000;
const actions = {
  double: ["加倍", "Double"],
  hit: ["要牌", "Hit"],
  stand: ["停牌", "Stand"],
  split: ["分牌", "Split"],
} as const;
const actionOrder = Object.keys(actions) as BlackjackAction[];
const outcomes = {
  blackjack: ["Blackjack", "Blackjack"],
  win: ["勝", "Win"],
  push: ["和", "Push"],
  loss: ["負", "Lose"],
  bust: ["爆煲", "Bust"],
} as const;

function format(value: string | number | bigint) {
  // Round bets/deltas are integers; avoid converting an exact signed value to a float.
  return BigInt(value).toLocaleString("en-US");
}

function signed(value: string) {
  // Bets and settlement units stay in chips. Net/session display uses the
  // same shared point conversion as the lobby, with no floating-point loss.
  const units=BigInt(value);
  const [whole,fraction]=formatAccountScore(units).split(".");
  const grouped=whole.replace(/\B(?=(\d{3})+(?!\d))/g,",");
  return (units>0n?"+":"")+grouped+(fraction?"."+fraction:"");
}

// A new server sample already accounts for elapsed time since the last snapshot.
function useSecondsLeft(deadline: number | null, serverTime?: number) {
  const [initial] = useState(Date.now);
  const [sample, setSample] = useState({ deadline, serverTime, now: serverTime ?? initial });
  useEffect(() => {
    if (deadline == null) return;
    const received = Date.now();
    const offset = (serverTime ?? received) - received;
    const timer = window.setInterval(() => {
      const now = Date.now() + offset;
      setSample((previous) =>
        previous.deadline === deadline &&
        previous.serverTime === serverTime &&
        Math.ceil((deadline - previous.now) / 1000) === Math.ceil((deadline - now) / 1000)
          ? previous
          : { deadline, serverTime, now },
      );
      if (now >= deadline) window.clearInterval(timer);
    }, 200);
    return () => window.clearInterval(timer);
  }, [deadline, serverTime]);
  const now =
    sample.deadline === deadline && sample.serverTime === serverTime ? sample.now : (serverTime ?? initial);
  return deadline == null ? null : Math.max(0, Math.ceil((deadline - now) / 1000));
}

function Chips({ amount }: { amount: number }) {
  return (
    <span className={`${styles.chip} ${styles.wagerChip}`} data-value={chipDenomination(amount)} data-wager={amount}>
      <span>{format(amount)}</span>
    </span>
  );
}

function Hand({
  hand,
  seat,
  handIndex,
  current,
  result,
  hk,
  serverTime,
}: {
  hand: BlackjackPublicHand;
  seat: number;
  handIndex: number;
  current: boolean;
  result?: BlackjackSettlementHand;
  hk: boolean;
  serverTime: number;
}) {
  if (!hand.cards.length) return null;
  const event = hand.lastAction;
  const recent = event && event.action !== "stand" && serverTime - event.at < 1600 ? event : undefined;
  return (
    <div className={styles.hand} data-active={current} data-status={hand.status}>
      <div className={styles.cardFan} data-stack="" style={{ "--steps": hand.cards.length - 1 } as CSSProperties}>
        {hand.cards.map((card, index) => (
          <span key={index} data-card-target={blackjackCardTarget(seat, handIndex, index)} style={{ "--index": index } as CSSProperties}>
            <Card card={card} stacked />
          </span>
        ))}
      </div>
      <div className={styles.handValue} data-bust={hand.value.bust}>
        {hand.value.total}
        {hand.value.soft && hand.value.total !== 21 && "/" + (hand.value.total - 10)}
        {!result && hand.status === "stood" && hand.value.total < 21 && (
          <span role="img" aria-label={actions.stand[hk ? 0 : 1]} className={styles.standIndicator} data-indicator="stand">
            <span className={styles.stood} aria-hidden="true" />{actions.stand[hk ? 0 : 1]}
          </span>
        )}
        {!result && recent && (
          <span key={recent.at + ":" + hand.cards.length} className={styles.actionIndicator}
            data-indicator={recent.action} role="img" aria-label={actions[recent.action][hk ? 0 : 1]}
            style={{ animationDuration: Math.max(100, 1600 - Math.max(0, serverTime - recent.at)) + "ms" }}>
            {recent.action === "hit" ? "+ " : recent.action === "double" ? "×2 " : ""}{actions[recent.action][hk ? 0 : 1]}
          </span>
        )}
      </div>
      {result && <span className={styles.outcome} data-outcome={result.outcome}>{outcomes[result.outcome][hk ? 0 : 1]} {signed(result.netPoints)}</span>}
    </div>
  );
}


function TableSurface() {
  const id = useId();
  // The short rear rail and expanding sides give a shallow, player-facing
  // perspective. Keep screen-space cards and controls outside this projection.
  const outline = "M160 19 Q500 7 840 19 Q879 21 898 66 L978 278 C1024 439 843 573 500 573 C157 573 -24 439 22 278 L102 66 Q121 21 160 19 Z";
  const felt = "M170 37 Q500 25 830 37 Q862 39 880 80 L953 281 C991 416 813 547 500 547 C187 547 9 416 47 281 L120 80 Q138 39 170 37 Z";
  return (
    <svg className={styles.tableSurface} viewBox="0 0 1000 600" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={id + "-rail"} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d3a66e" />
          <stop offset=".12" stopColor="#855131" />
          <stop offset=".52" stopColor="#563523" />
          <stop offset=".86" stopColor="#9b6742" />
          <stop offset="1" stopColor="#c08b54" />
        </linearGradient>
        <linearGradient id={id + "-edge"} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6a412d" />
          <stop offset="1" stopColor="#2b160f" />
        </linearGradient>
        <radialGradient id={id + "-felt"} cx=".5" cy=".28" r=".8">
          <stop offset="0" stopColor="#2c704a" />
          <stop offset=".63" stopColor="#155139" />
          <stop offset="1" stopColor="#08342b" />
        </radialGradient>
        <pattern id={id + "-weave"} width="4" height="4" patternUnits="userSpaceOnUse">
          <path d="M0 0L4 4M4 0L0 4" stroke="#e7ebca" strokeOpacity=".055" strokeWidth=".6" />
        </pattern>
      </defs>
      <path d={outline} fill={`url(#${id}-edge)`} transform="translate(0 15)" />
      <path d={outline} fill={`url(#${id}-rail)`} stroke="#3b2019" strokeWidth="3" />
      <path d={felt} fill={`url(#${id}-felt)`} stroke="#d2ad70" strokeWidth="2" />
      <path d={felt} fill={`url(#${id}-weave)`} stroke="#112f24" strokeOpacity=".4" />
    </svg>
  );
}


/** Fixed physical equipment with four coarse pile stages. */
function CardEquipment({ equipment }: { equipment: BlackjackEquipment }) {
  const id = useId();
  const { shoe, discard, cutReached } = equipment;
  const fraction = shoe / 100;
  const rearRight = [75+(134-75)*fraction,57+(18-57)*fraction];
  const rearLeft = [20+(79-20)*fraction,40+(2-40)*fraction];
  const shoeTop = "M20 40 L75 57 L"+rearRight.join(" ")+" L"+rearLeft.join(" ")+" Z";
  const stackHeight = discard === 0 ? 0 : 3 + discard / 100 * 16;
  const rackTop = "M20 "+(35-stackHeight)+" L61 "+(58-stackHeight)+" L101 "+(37-stackHeight)+" L61 "+(20-stackHeight)+" Z";
  return (
    <>
      <svg className={styles.shoe} data-blackjack-shoe data-pile-level={shoe} viewBox="0 0 154 94" aria-hidden="true">
        <defs>
          <linearGradient id={id + "-side"} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#b6ccbd" stopOpacity=".8" />
            <stop offset="1" stopColor="#5e776e" stopOpacity=".68" />
          </linearGradient>
          <linearGradient id={id + "-base"} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#b59766" />
            <stop offset=".5" stopColor="#705739" />
            <stop offset="1" stopColor="#d4b787" />
          </linearGradient>
          <pattern id={id + "-edges"} width="3.5" height="3.5" patternUnits="userSpaceOnUse" patternTransform="rotate(18)">
            <path d="M0 1 H3.5" stroke="#928a71" strokeOpacity=".66" strokeWidth=".5" />
          </pattern>
        </defs>
        <path d="M5 67 L76 91 L148 41 L148 31 L77 10 L5 58 Z" fill="#041d1a" opacity=".6" />
        <path d="M8 58 L77 82 L147 32 L77 9 L8 48 Z" fill={`url(#${id}-base)`} stroke="#e1c28b" strokeWidth="1.2" />
        <path d="M8 46 L77 70 L147 20 L78 0 L8 36 Z" fill="#18342d" stroke="#d4ded0" strokeOpacity=".65" />
        <path d={shoeTop} fill="#f2e8cd" stroke="#b4ac96" />
        <path d={shoeTop} fill={`url(#${id}-edges)`} />
        <path d="M20 40 L75 57 L75 65 L20 48 Z" fill="#d4cbb0" stroke="#9c967e" strokeWidth=".8" />
        <path d="M8 36 L8 60 L77 84 L77 65 L22 46 L22 39 Z" fill={`url(#${id}-side)`} stroke="#dcf1e6" strokeOpacity=".72" strokeWidth="1.5" />
        <path d="M77 65 L77 84 L147 34 L147 20 L134 18 L75 58 Z" fill={`url(#${id}-side)`} stroke="#dcefe5" strokeOpacity=".7" strokeWidth="1.5" />
        <path d="M18 46 L64 62 L55 74 L28 64 L23 67 L14 63 Z" fill="#332e24" stroke="#d0b487" strokeWidth=".9" />
        <path d="M22 48 L61 61 L52 69 L20 58 Z" fill="#6e1424" stroke="#eee2ce" strokeWidth=".9" />
        <path d="M28 52 L55 61 L50 66 L25 57 Z" fill="none" stroke="#f1e5d1" strokeOpacity=".72" strokeWidth=".7" />
        {cutReached && <g data-cut-card="">
          <path d="M20 43 L66 57 L62 67 L16 53 Z" fill="#f6c537" stroke="#fff0a2" strokeWidth="1.4" />
          <path d="M25 48 L60 59" stroke="#785719" strokeWidth="1.2" />
        </g>}
        <circle data-shoe-origin cx="32" cy="63" r="1" fill="transparent" />
      </svg>
      <svg className={styles.discardRack} data-blackjack-discard data-pile-level={discard} viewBox="0 0 121 80" aria-hidden="true">
        <defs>
          <linearGradient id={id + "-rack"} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#bdcfc2" stopOpacity=".88" />
            <stop offset="1" stopColor="#4a6d60" stopOpacity=".62" />
          </linearGradient>
        </defs>
        <path d="M2 43 L59 78 L119 49 L119 43 L60 10 L2 36 Z" fill="#051e1b" opacity=".5" />
        <path d="M5 34 L60 67 L115 40 L59 7 Z" fill="#9b8b6c" stroke="#d6b77c" strokeWidth="1.2" />
        <path d="M15 35 L61 61 L105 39 L59 14 Z" fill="#193a31" stroke="#b3c4ac" />
        {discard > 0 && (
          <g stroke="#cfc4aa" strokeWidth=".8">
            <path d={"M20 "+(35-stackHeight)+" L61 "+(58-stackHeight)+" L101 "+(37-stackHeight)+" L101 37 L61 58 L20 35 Z"} fill="#e1dac2" />
            {Array.from({length: discard / 25}, (_, i) => {
              const y = (i+1)*stackHeight/(discard/25+1);
              return <path key={i} d={"M20 "+(35-y)+" L61 "+(58-y)+" L101 "+(37-y)} fill="none" stroke="#9f9077" strokeWidth=".8" />;
            })}
            <path d={rackTop} fill="#691b27" />
            <path d={"M28 "+(35-stackHeight)+" L61 "+(52-stackHeight)+" L93 "+(37-stackHeight)+" L61 "+(25-stackHeight)+" Z"} fill="none" stroke="#f3dfc3" strokeWidth="1.1" />
          </g>
        )}
        <path d="M5 34 L5 43 L60 76 L60 67 Z M60 67 L60 76 L115 49 L115 40 Z" fill={`url(#${id}-rack)`} stroke="#c9e5d5" strokeOpacity=".8" />
        <path d="M5 33 L5 18 L59 2 L60 7 L15 35 L15 42 Z M59 2 L115 24 L115 40 L105 45 L105 38 L59 14 Z" fill={`url(#${id}-rack)`} stroke="#e2f0dc" strokeOpacity=".62" />
        <circle data-discard-origin cx="62" cy="35" r="1" fill="transparent" />
      </svg>
    </>
  );
}

function FeltRules() {
  const id = useId();
  return (
    <svg className={styles.feltRules} viewBox="0 0 600 134" aria-hidden="true">
      <defs>
        <path id={id + "-pay"} d="M45 9 Q300 139 555 9" />
        <path id={id + "-draw"} d="M25 35 Q300 183 575 35" />
      </defs>
      <g fill="none" stroke="currentColor">
        <path d="M104 4 Q300 88 496 4" />
        <path d="M18 44 Q300 206 582 44" strokeWidth="2" />
        <path d="M19 51 Q300 211 581 51" />
      </g>
      <text textAnchor="middle" fill="currentColor" fontSize="25" fontWeight="bold" letterSpacing="2">
        <textPath href={"#" + id + "-pay"} startOffset="50%">♦ BLACKJACK PAYS 3 TO 2 ♦</textPath>
      </text>
      <text textAnchor="middle" fill="currentColor" fontSize="19" letterSpacing="0.7">
        <textPath href={"#" + id + "-draw"} startOffset="50%">Dealer must draw to 16 and stand on all 17s</textPath>
      </text>
    </svg>
  );
}

/** The same six-seat felt table remains mounted from waiting through settlement. */
export function BlackjackTable({
  room,
  game,
  userId,
  busy,
  addingChips = false,
  onTakeSeat,
  onSpectate,
  onReady,
  onBet,
  onAct,
}: Props) {
  const t = useMessages(),
    hk = t === zhHK;
  const [chip, setChip] = useState<Denomination>(100);
  const [queued, setQueued] = useState<{ key: string; action: BlackjackAction } | null>(null);
  const consumed = useRef<typeof queued>(null);
  const chipRow = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const me = room.members.find((member) => member.userId === userId);
  useBlackjackMotion(game, !!me?.disconnected, tableRef, layerRef);
  const seated =
    me?.role === "SEATED_PLAYER" &&
    me.seatNumber != null &&
    room.seats.some((seat) => seat.seatNumber === me.seatNumber && seat.userId === userId);
  const waiting = !game && room.status === "WAITING";
  const phase = game?.phase;
  const betting = game?.phase === "betting";
  const offer = game?.phase === "playerTurns" ? game.activeTurn : null;
  const deadline = waiting ? room.startsAt : betting ? game.bettingDeadline : offer?.deadline;
  const seconds = useSecondsLeft(deadline ?? null, game?.serverTime ?? room.serverTime);
  const canChange = waiting || (betting && game.canChangeSeats && seconds !== 0);
  // Room seats are one-based. The engine and runtime use zero-based indices.
  const mine = seated && game?.mySeat === me.seatNumber - 1;
  const myBet = game?.bets.find((wager) => wager.userId === userId && wager.seat === game.mySeat);
  const amount = myBet?.amount ?? 0;
  // A pre-lock seat change cancels the wager on the server. Require explicit Clear.
  const canMove = canChange && !busy && amount === 0;
  const personal = phase === "settlement" && !game?.settlementPending
    ? game?.settlement?.entries.find(entry => entry.userId === userId && entry.hands.length)
    : undefined;
  const returned = personal?.hands.reduce(
    (sum, hand) => sum + BigInt(hand.bet), BigInt(personal.netPoints),
  );
  const upcard = game?.dealer.cards[0]?.rank;
  const dealerTotal = game?.dealer.hiddenCards
    ? upcard && (upcard === "A" ? "11/1" : Number(upcard) || 10)
    : game?.dealer.value?.total;
  const bettingOpen = betting && game.canBet && mine && seconds !== 0;
  const canBet = bettingOpen && !busy;
  const canAdd = bettingOpen && (!busy || addingChips);
  const rebetAmount = game?.rebetAmount ?? 0;
  const turn = mine && offer?.userId === userId && offer.seat === game.mySeat ? offer : null;
  // Preselect only the player's fully dealt, not-yet-offered initial hand.
  // No socket request is sent until a real, matching server turn arrives.
  const ownPlayer = mine && !me?.disconnected && game?.players.find(p => p.seat === game.mySeat && p.userId === userId && !p.departed);
  const handIndex = turn?.handIndex ?? 0;
  const ownHand = ownPlayer ? ownPlayer.hands[handIndex] : undefined;
  const selectionKey = phase === "playerTurns" && ownHand && game && ownHand.cards.length >= 2 &&
    !ownHand.value.bust && ownHand.value.total < 21 &&
    (ownHand.status === "pending" || ownHand.status === "playing")
    ? JSON.stringify([game.runtimeId, game.roundId, game.mySeat, userId, handIndex, ownHand.cards])
    : null;
  const preselect = !turn && selectionKey !== null && ownHand?.status === "pending" && ownPlayer && ownPlayer.hands.length === 1 && ownHand.cards.length === 2;
  const pip = (rank: string) => ["J", "Q", "K"].includes(rank) ? "10" : rank;
  const allowed: BlackjackAction[] = turn?.actions ?? (preselect && ownHand
    ? ["hit", "stand", "double", ...(pip(ownHand.cards[0].rank) === pip(ownHand.cards[1].rank) ? ["split" as const] : [])]
    : []);
  const selected = queued?.key === selectionKey ? queued : null;
  useEffect(() => {
    if (!queued) return;
    // An asynchronous callback avoids setting state during the effect itself;
    // cleanup cancels it if a newer snapshot or selection supersedes this one.
    if (!selectionKey || queued.key !== selectionKey || (turn && !turn.actions.includes(queued.action))) {
      const timer = window.setTimeout(() => setQueued(previous => previous === queued ? null : previous), 0);
      return () => window.clearTimeout(timer);
    }
    if (!turn || busy || seconds === 0 || consumed.current === queued) return;
    const timer = window.setTimeout(() => {
      if (consumed.current === queued) return;
      consumed.current = queued;
      setQueued(previous => previous === queued ? null : previous);
      void onAct(turn.turnId, queued.action);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [queued, selectionKey, turn, busy, seconds, onAct]);
  const heading =
    !game && !waiting
      ? hk
        ? "載入中"
        : "Loading"
      : !game
        ? hk
          ? "等待開局"
          : "Waiting for players"
        : betting
          ? hk
            ? "請落注"
            : "PLACE YOUR BETS"
          : phase === "dealing"
            ? hk
              ? "買定離手 · 派牌"
              : "NO MORE BETS · DEALING"
            : phase === "dealerCheck"
              ? hk ? "莊家檢查 Blackjack" : "Checking for Blackjack"
              : phase === "collecting"
                ? hk ? "收牌" : "Collecting cards"
                : phase === "playerTurns" && !offer
                  ? hk ? "派牌" : "Dealing"
                  : phase === "dealerTurn"
              ? hk
                ? "莊家回合"
                : "Dealer's turn"
              : phase === "settlement"
                ? hk
                  ? "結算"
                  : "Settlement"
                : turn
                  ? hk
                    ? "輪到你"
                    : "YOUR TURN"
                  : hk
                    ? "等候玩家"
                    : "Player's turn";
  const names = offer && room.members.find((member) => member.userId === offer.userId)?.displayName;
  const status = (
    <div className={styles.status} data-betting={betting} aria-live="polite">
      <span>{heading}</span>
      {seconds != null && (
        <span className={styles.countdown} role="timer">
          {seconds}
        </span>
      )}
      {betting && amount > 0 && <small>{hk ? "先清除注碼才可離座" : "Clear to move or spectate"}</small>}
      {!turn && names && <small>{names}</small>}
      {preselect && <small>{selected ? (hk ? "已預選：再撳取消" : "Queued · tap again to cancel") : (hk ? "可預選操作" : "Preselect action")}</small>}
    </div>
  );
  return (
    <section className={styles.shell} aria-label={hk ? "Blackjack 枱" : "Blackjack table"}>
      <div ref={tableRef} className={styles.table} data-phase={phase ?? "waiting"}>
        <TableSurface />
        <FeltRules />
        <CardEquipment equipment={game?.equipment ?? { shoe: 100, discard: 0, cutReached: false }} />
        <div className={styles.dealer}>
          <div className={styles.dealerName}>{hk ? "莊家" : "DEALER"}</div>
          {game && (
            <div className={styles.dealerCards} data-dealer-cards="" style={{ "--dealer-count": game.dealer.cards.length + game.dealer.hiddenCards } as CSSProperties}>
              {game.dealer.cards.slice(0, game.dealer.hiddenCards ? 1 : undefined).map((card, index) => (
                <span key={index} data-card-target={blackjackCardTarget(null, 0, index)}>
                  <Card card={card} stacked />
                </span>
              ))}
              {Array.from({ length: game.dealer.hiddenCards }, (_, index) => {
                const slot = game.dealer.cards.length + index;
                return (
                  <span key={slot} data-card-target={blackjackCardTarget(null, 0, slot)}
                    role="img" aria-label={hk ? "暗牌" : "Hole card"}>
                    <Card faceUp={false} />
                  </span>
                );
              })}
            </div>
          )}
          {dealerTotal != null && (
            <span className={styles.dealerTotal}>
              {dealerTotal}
              {!game?.dealer.hiddenCards && game?.dealer.value?.bust ? (hk ? " · 爆煲" : " · BUST") : ""}
            </span>
          )}
        </div>
        {game?.equipment?.cutReached && <span className={styles.cutNotice}>{hk ? "到達 Cut Card · 下局洗牌" : "CUT CARD · Shuffle next round"}</span>}
        {(waiting || betting) && status}
        {positions.map(([x, y], index) => {
          const seatNumber = index + 1;
          const seat = room.seats.find((candidate) => candidate.seatNumber === seatNumber);
          const member = room.members.find((candidate) => candidate.userId === seat?.userId);
          const player = game?.players.find((candidate) => candidate.seat === index);
          const wager = game?.bets.find((candidate) => candidate.seat === index);
          const result = game?.settlement?.entries.find((candidate) => candidate.seat === index);
          const self = member?.userId === userId;
          const active = offer?.seat === index;
          const points = result?.hands.length ? undefined : result?.netPoints;
          const participant = player?.userId ?? member?.userId;
          const session = game && participant && (
            <small className={styles.session} aria-label={hk ? "本局積分" : "Session score"}>
              {signed(game.sessionScores[participant] ?? "0")}
            </small>
          );
          const total = player?.hands.length
            ? player.hands.reduce((sum, hand) => sum + hand.bet, 0)
            : wager?.amount ?? 0;
          const chips = total > 0 && <Chips amount={total} />;
          return (
            <div
              className={styles.seat}
              key={seatNumber}
              style={{ "--seat-x": x + "%", "--seat-y": y + "cqh" } as CSSProperties}
              data-seat={seatNumber}
              data-self={self}
              data-active={active}
            >
              {!member && !player ? (
                <button
                  type="button"
                  className={styles.betRing}
                  aria-label={t.chooseSeat(seatNumber)}
                  disabled={!seat || seat.userId != null || !canMove}
                  onClick={() => void onTakeSeat(seatNumber)}
                >
                  {seat && seat.userId == null && canMove && <span className={styles.plus}>+</span>}
                </button>
              ) : self && mine && game.mySeat === index && betting ? (
                <button
                  type="button"
                  className={styles.betRing}
                  aria-label={hk ? "落注 " + chip + "分" : "Place bet " + chip}
                  disabled={!canAdd || amount + chip > maximumBet}
                  onClick={() => void onBet({ kind: "add", amount: chip })}
                >
                  {chips || (hk ? "落注" : "PLACE BET")}
                </button>
              ) : (
                <div className={styles.betRing}>{chips}</div>
              )}
              {player?.hands.some(hand => hand.cards.length) ? (
                <div className={styles.hands}>
                  {player.hands.map((hand, i) => (
                    <Hand
                      key={i}
                      hand={hand}
                      seat={index}
                      handIndex={i}
                      hk={hk}
                      serverTime={game?.serverTime ?? 0}
                      current={active && offer?.handIndex === i}
                      result={result?.hands.find((entry) => entry.handIndex === i)}
                    />
                  ))}
                </div>
              ) : null}
              {points !== undefined && (
                <strong className={styles.result} data-negative={BigInt(points) < 0n}>
                  {signed(points)}
                </strong>
              )}
              {member && (!player || member.userId === player.userId) ? (
                <div className={styles.badge}>
                  <V2Avatar
                    userId={member.userId}
                    className={styles.avatar}
                    displayName={member.displayName}
                    src={member.avatarUrl}
                  />
                  <span className={styles.name} title={member.displayName}>
                    {member.displayName}
                  </span>
                  {waiting && (
                    <small>
                      {member.disconnected ? t.reconnecting : member.ready ? t.readyStatus : t.notReady}
                    </small>
                  )}
                  {waiting && <WaitingTotalScore score={member.permanentScore} />}
                  {session}
                  {game && member.disconnected && <small>{t.reconnecting}</small>}
                </div>
              ) : player ? (
                <div className={styles.badge}>
                  {session}
                  <small>{hk ? "已離座" : "Left seat"}</small>
                </div>
              ) : null}
            </div>
          );
        })}
        <div ref={layerRef} className={styles.flightLayer} aria-hidden="true" />
      </div>
      <div className={styles.controls}>
        {!waiting && !betting && !personal && status}
        {personal && returned != null && (
          <div className={styles.banner} data-win={BigInt(personal.netPoints) > 0n} role="status">
            <strong className={styles.netResult}>{hk ? "淨分數" : "Net points"} {signed(personal.netPoints)}</strong>
            <span>{hk ? "收回籌碼" : "Chips returned"} {format(returned)}</span>
          </div>
        )}
        {waiting ? (
          seated ? (
            <div className={styles.waitControls}>
              <button
                className={styles.primary}
                type="button"
                disabled={busy}
                onClick={() => void onReady(!me.ready)}
              >
                {me.ready ? t.unready : t.ready}
              </button>
              <button type="button" disabled={busy} onClick={() => void onSpectate()}>
                {t.spectate}
              </button>
            </div>
          ) : (
            <span>{hk ? "撳空位入座" : "Choose a vacant seat"}</span>
          )
        ) : betting ? (
          seated ? (
            <div className={styles.bettingControls}>
              <div className={styles.betSummary}>
                <strong>
                  {hk ? "注碼" : "Bet"} {format(amount)} / {format(maximumBet)}
                </strong>
              </div>
              <div className={styles.chipBar}>
                <button
                  type="button"
                  disabled={!canBet || !myBet?.canUndo}
                  onClick={() => void onBet({ kind: "undo" })}
                >
                  {hk ? "復原" : "Undo"}
                </button>
                <button
                  type="button"
                  className={styles.arrow}
                  aria-label={hk ? "向左" : "Scroll chips left"}
                  onClick={() => chipRow.current?.scrollBy({ left: -150, behavior: "smooth" })}
                >
                  ‹
                </button>
                <div
                  ref={chipRow}
                  className={styles.chips}
                  role="group"
                  aria-label={hk ? "選擇籌碼" : "Choose chip"}
                >
                  {betDenominations.map((value) => (
                    <button
                      key={value}
                      type="button"
                      className={styles.chip}
                      data-value={value}
                      aria-pressed={chip === value}
                      disabled={!canAdd}
                      onClick={() => setChip(value)}
                    >
                      {format(value)}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className={styles.arrow}
                  aria-label={hk ? "向右" : "Scroll chips right"}
                  onClick={() => chipRow.current?.scrollBy({ left: 150, behavior: "smooth" })}
                >
                  ›
                </button>
                <button
                  type="button"
                  disabled={!canBet || amount === 0 || amount * 2 > maximumBet}
                  aria-label={hk ? "注碼加倍" : "Double bet"}
                  onClick={() => void onBet({ kind: "double" })}
                >
                  ×2
                </button>
                <button
                  type="button"
                  disabled={!canBet || amount === 0}
                  onClick={() => void onBet({ kind: "clear" })}
                >
                  {hk ? "清除" : "Clear"}
                </button>
                {rebetAmount > 0 && amount === 0 && (
                  <button type="button" className={styles.rebet}
                    disabled={!canBet} aria-label={hk ? "重新下注" : "Rebet"}
                    onClick={() => void onBet({ kind: "rebet" })}>
                    {hk ? "重複下注" : "Rebet"} {format(rebetAmount)}
                  </button>
                )}
                <button type="button" disabled={!canMove} onClick={() => void onSpectate()}>
                  {t.spectate}
                </button>
              </div>
            </div>
          ) : (
            <span>{hk ? "撳空位入座落注" : "Choose a vacant seat to bet"}</span>
          )
        ) : turn || preselect ? (
          <div className={styles.actionPanel} data-preselect={!!preselect}>
            {turn && <div
              className={styles.progressTrack}
              role="progressbar"
              aria-label={hk ? "剩餘秒數" : "Seconds left"}
              aria-valuemin={0}
              aria-valuemax={actionSeconds}
              aria-valuenow={seconds ?? 0}
            >
              <span style={{ width: Math.min(100, ((seconds ?? 0) * 100) / actionSeconds) + "%" }} />
            </div>}
            <div>
              {actionOrder.filter(action => allowed.includes(action)).map((action) => (
                <button
                  data-action={action}
                  aria-label={actions[action][hk ? 0 : 1]}
                  type="button"
                  key={action}
                  aria-pressed={!!preselect && selected?.action === action}
                  disabled={busy || (!!turn && (seconds === 0 || !!selected))}
                  onClick={() => {
                    if (turn) void onAct(turn.turnId, action);
                    else if (selectionKey) setQueued(previous => previous?.key === selectionKey && previous.action === action
                      ? null : { key: selectionKey, action });
                  }}
                >
                  <span aria-hidden="true" />
                  {actions[action][hk ? 0 : 1]}
                </button>
              ))}
            </div>
          </div>
        ) : game?.settlementPending ? (
          <span>{hk ? "正在儲存分數" : "Saving score"}</span>
        ) : null}
      </div>
    </section>
  );
}
