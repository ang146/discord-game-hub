import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Card } from "../../shared/components/Card";
import { useMessages } from "../../shared/i18n/locale";
import { zhHK } from "../../shared/i18n/messages";
import { WaitingTotalScore } from "../../platform/WaitingTotalScore";
import { V2Avatar } from "../../platform/V2Avatar";
import type { V2RoomSnapshot } from "../../platform/types";
import {
  betDenominations,
  blackjackPlayOrder,
  type BlackjackSeat,
  type BlackjackInsuranceChoice,
  blackjackCanAdd, blackjackCanDouble, blackjackWagerTotal, blackjackSideBetKinds,
  type BlackjackSideBetKind, type BlackjackSideResult, type BlackjackWagerAmounts, type BlackjackBetArea,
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
import { useBlackjackAudio } from "./useBlackjackAudio";

export type BlackjackTableSnapshot = BlackjackGameSnapshot;

type Props = {
  room: V2RoomSnapshot<unknown>;
  game?: BlackjackTableSnapshot;
  userId: string;
  busy: boolean;
  addingChips?: boolean;
  waitingOverlay?: ReactNode;
  onTakeSeat: (seat: number) => Promise<void>;
  onLeaveSeat: (seat: number) => Promise<void>;
  onSpectate: () => Promise<void>;
  onReady: (ready: boolean) => Promise<void>;
  onBet: (seat: BlackjackSeat, action: BlackjackBetAction) => Promise<void>;
  onAct: (seat: BlackjackSeat, turnId: number, action: BlackjackAction) => Promise<void>;
  onInsurance: (seat: BlackjackSeat, action: BlackjackInsuranceChoice) => Promise<void>;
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
  const [whole,fraction]=formatAccountScore(BigInt(value)).split(".");
  const grouped=whole.replace(/\B(?=(\d{3})+(?!\d))/g,",");
  return grouped+(fraction?"."+fraction:"");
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

const sideLabels: Record<BlackjackSideBetKind,string> = { playerPair:"PP", twentyOnePlusThree:"21+3", buster:"Buster" };
const sideTitle: Record<BlackjackSideBetKind,string> = {
  playerPair:"Player Pair: perfect 25:1, coloured 12:1, mixed 6:1",
  twentyOnePlusThree:"21+3: suited three 100:1, straight flush 40:1, three 30:1, straight 10:1, flush 5:1",
  buster:"Banker Buster: dealer bust, 3–4 cards 2:1, 5 cards 4:1, 6 cards 18:1, 7 cards 50:1, 8+ cards 250:1"
};
function sideOutcomeLabel(result:BlackjackSideResult,hk:boolean,short=false) {
  const labels: Record<BlackjackSideResult["outcome"], readonly [string,string,string]> = {
    perfectPair:["Perfect pair","同款對子","Perfect"],
    coloredPair:["Coloured pair","同色對子","Colour"],
    mixedPair:["Mixed pair","異色對子","Mixed"],
    suitedThree:["Suited three","同花三條","Suited 3"],
    straightFlush:["Straight flush","同花順","Str. flush"],
    threeKind:["Three of a kind","三條","3 of kind"],
    straight:["Straight","順","Straight"],
    flush:["Flush","同花","Flush"],
    dealerBust:[result.dealerCards+"-card bust",result.dealerCards+" 張爆牌",result.dealerCards+" bust"],
    loss:["Lose","輸","Lose"]
  };
  return labels[result.outcome][hk?1:short?2:0];
}

function SideBetZone({ wager, mainAmount, results, enabled, chip, hk, onAdd }: {
  wager: BlackjackWagerAmounts | undefined; mainAmount:number; results: BlackjackSideResult[];
  enabled:boolean; chip:number; hk:boolean; onAdd?: (area:BlackjackBetArea)=>void;
}) {
  const renderArea = (area:BlackjackBetArea) => {
    const isMain=area==="main";
    const amount=isMain?mainAmount:wager?.sideBets?.[area]??0;
    const result=isMain?undefined:results.find(r=>r.kind===area);
    const title=isMain?(hk?"主注":"Main Bet"):sideTitle[area];
    const label=isMain?(hk?"主注":"Main"):sideLabels[area];
    const aria=isMain? (hk?"下注 "+format(chip)+"分":"Place bet "+format(chip)) : "Place "+area+" side bet "+format(chip);
    const contents=<>
      <span className={styles.zoneLabel}>{label}</span>
      {amount>0 && !result && <Chips amount={amount}/>}
      {result && <span className={styles.sideOutcome} data-side-result={result.kind} data-win={result.multiplier>0}
        title={sideOutcomeLabel(result,hk)+": "+signed(result.netPoints)}>
        <span>{sideOutcomeLabel(result,hk,true)}</span><b>{signed(result.netPoints)}</b>
      </span>}
    </>;
    const zoneProps={className:styles.zoneArea,"data-bet-area":area,title:result?sideOutcomeLabel(result,hk)+": "+signed(result.netPoints):title};
    return onAdd ? <button key={area} type="button" {...zoneProps} aria-label={aria}
      disabled={!enabled || !blackjackCanAdd(wager,area,chip,true)} onClick={()=>onAdd(area)}>{contents}</button>
      : <div key={area} {...zoneProps}>{contents}</div>;
  };
  return <div className={styles.sideBetZone} data-side-bet-zone>
    <svg viewBox="0 0 150 104" preserveAspectRatio="none" className={styles.zoneGeometry} aria-hidden="true">
      <path data-sector="twentyOnePlusThree" d="M14.4 35 A70 50 0 0 1 135.6 35 L100.1 46.5 A29 27 0 0 0 49.9 46.5 Z"/>
      <path data-sector="playerPair" d="M30 98 A70 50 0 0 1 11.6 38.9 L48.7 48.6 A29 27 0 0 0 56.4 80.7 Z"/>
      <path data-sector="buster" d="M138.4 38.9 A70 50 0 0 1 120 98 L93.6 80.7 A29 27 0 0 0 101.3 48.6 Z"/>
      <ellipse data-sector="main" cx="75" cy="60" rx="25" ry="24"/>
    </svg>{renderArea("main")}
    {blackjackSideBetKinds.map(renderArea)}</div>;
}

function Hand({
  hand,
  seat,
  handIndex,
  current,
  focused,
  queuedAction,
  onSelect,
  result,
  hk,
  serverTime,
}: {
  hand: BlackjackPublicHand;
  seat: number;
  handIndex: number;
  current: boolean;
  focused?: boolean;
  queuedAction?: BlackjackAction;
  onSelect?: () => void;
  result?: BlackjackSettlementHand;
  hk: boolean;
  serverTime: number;
}) {
  if (!hand.cards.length) return null;
  const event = hand.lastAction;
  const recent = event && event.action !== "stand" && serverTime - event.at < 1600 ? event : undefined;
  return (
    <div className={styles.hand} data-active={current} data-focused={!!focused} data-status={hand.status}>
      {onSelect && <button type="button" className={styles.handSelect} onClick={onSelect}
        aria-label={(hk ? "選擇座位 " : "Select hand at seat ") + (seat + 1) + " / " + (handIndex + 1)}
        aria-pressed={!!focused} />}
      {queuedAction && <span className={styles.queuedIndicator}>{actions[queuedAction][hk ? 0 : 1]}</span>}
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



function InsuranceChoice({ choice, amount, canEvenMoney, disabled, choose, hk }: {
  choice: BlackjackInsuranceChoice | null;
  amount: number;
  canEvenMoney: boolean;
  disabled: boolean;
  choose?: (action: BlackjackInsuranceChoice) => void;
  hk: boolean;
}) {
  const labels = {
    insurance: hk ? "保險" : "Insurance",
    decline: hk ? "不買保險" : "No Insurance",
    evenMoney: hk ? "即時一賠一" : "Even Money",
  };
  if (choice != null) return <span className={styles.insuranceBadge} data-insurance-choice={choice}>
    {choice === "insurance" ? "🛡" : choice === "decline" ? "×" : "1:1"} {labels[choice]}
    {choice === "insurance" && amount > 0 ? " " + format(amount) : ""}
  </span>;
  if (!choose) return <span className={styles.insuranceBadge}>{hk ? "等待決定" : "Deciding"}</span>;
  return <div className={styles.insurancePanel} role="group" aria-label={hk ? "保險選擇" : "Insurance choices"}>
    {(["insurance", "decline", ...(canEvenMoney ? ["evenMoney"] : [])] as BlackjackInsuranceChoice[]).map(action =>
      <button key={action} type="button" disabled={disabled} data-insurance-action={action}
        aria-label={labels[action]} title={labels[action]} onClick={() => choose(action)}>
        <span aria-hidden="true">{action === "insurance"
          ? <svg viewBox="0 0 20 22"><path d="M10 1 18 4V10C18 15 14 19 10 21 6 19 2 15 2 10V4Z" fill="currentColor"/><path d="m6 10 3 3 5-6" fill="none" stroke="#143b32" strokeWidth="2"/></svg>
          : action === "decline" ? "×" : "1:1"}</span>
        <small>{labels[action]}{action === "insurance" && amount > 0 ? " " + format(amount) : ""}</small>
      </button>
    )}
  </div>;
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
  waitingOverlay,
  onTakeSeat,
  onLeaveSeat,
  onSpectate,
  onReady,
  onBet,
  onAct,
  onInsurance,
}: Props) {
  const t = useMessages(),
    hk = t === zhHK;
  const [chip, setChip] = useState<Denomination>(100);
  const [queued, setQueued] = useState<Record<string, BlackjackAction>>({});
  const [selectedHand, setSelectedHand] = useState<{seat: BlackjackSeat; handIndex: number} | null>(null);
  const [pendingInsurance, setPendingInsurance] = useState<Partial<Record<BlackjackSeat, boolean>>>({});
  const consumed = useRef<string | null>(null);
  const insuranceInFlight = useRef(new Set<BlackjackSeat>());
  const chipRow = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const me = room.members.find((member) => member.userId === userId);
  useBlackjackMotion(game, !!me?.disconnected, tableRef, layerRef);
  const ownSeats = room.seats.filter(seat => seat.userId === userId).map(seat => (seat.seatNumber - 1) as BlackjackSeat);
  const seated = ownSeats.length > 0;
  const waiting = !game && room.status === "WAITING";
  const phase = game?.phase;
  const betting = phase === "betting";
  const insuring = phase === "insurance";
  const offer = phase === "playerTurns" ? game?.activeTurn : null;
  const deadline = waiting ? room.startsAt : betting ? game?.bettingDeadline : insuring ? game?.insuranceDeadline : offer?.deadline;
  const seconds = useSecondsLeft(deadline ?? null, game?.serverTime ?? room.serverTime);
  const canChange = waiting || (!!betting && !!game?.canChangeSeats && seconds !== 0);
  const canMove = canChange && !busy;
  const owns = (seat: BlackjackSeat) => ownSeats.includes(seat) &&
    (game ? game.mySeats ?? (game.mySeat == null ? [] : [game.mySeat]) : ownSeats).includes(seat);
  const amount = game?.bets.filter(wager => wager.userId === userId).reduce((sum, wager) => sum + blackjackWagerTotal(wager), 0) ?? 0;
  const sideBetsEnabled=game?.sideBetsEnabled ?? (room.preGameConfiguration.sideBets !== false);
  const personal = phase === "settlement" && !game?.settlementPending
    ? game?.settlement?.entries.filter(entry => entry.userId === userId && entry.hands.length)
    : undefined;
  const personalNet = personal?.reduce((sum, entry) => sum + BigInt(entry.netPoints), 0n);
  const returned = personal?.reduce((sum, entry) =>
    entry.hands.reduce((n, hand) => n + BigInt(hand.bet), sum + BigInt(entry.netPoints)) +
    BigInt(entry.insurance?.choice === "insurance" ? entry.insurance.amount : 0) +
    (entry.sideBetResults??[]).reduce((n,r)=>n+BigInt(r.amount),0n), 0n);
  const upcard = game?.dealer.cards[0]?.rank;
  const dealerTotal = game?.dealer.hiddenCards
    ? upcard && (upcard === "A" ? "11/1" : Number(upcard) || 10)
    : game?.dealer.value?.total;
  const bettingOpen = !!betting && !!game?.canBet && seated && seconds !== 0;
  const canBet = bettingOpen && (!busy || addingChips);
  const canAdd = canBet;
  const turn = offer && owns(offer.seat) && offer.userId === userId ? offer : null;
  const needsInsurance = insuring && game?.insurance?.some(o =>
    o.userId === userId && owns(o.seat) && o.choice === null && !pendingInsurance[o.seat]);
  const actionKey = game && turn && !busy ? game.runtimeId + ":" + game.roundId + ":turn:" + turn.turnId
    : game && needsInsurance ? game.runtimeId + ":" + game.roundId + ":insurance" : null;
  useBlackjackAudio(game, !!me?.disconnected, userId, actionKey, seconds);
  // Each fully dealt own hand has its own immutable fingerprint and local queue.
  // Never send without the matching authoritative seat, hand and turn token.
  const candidates = phase === "playerTurns" && game && !me?.disconnected
    ? blackjackPlayOrder.flatMap(seat => {
      const player = game.players.find(p => p.seat === seat && p.userId === userId && !p.departed && owns(seat));
      return player ? player.hands.flatMap((hand, handIndex) =>
        hand.cards.length >= 2 && !hand.value.bust && hand.value.total < 21 &&
        (hand.status === "pending" || (hand.status === "playing" && turn?.seat === seat && turn.handIndex === handIndex))
          ? [{ seat, handIndex, hand, handsCount: player.hands.length,
              key: JSON.stringify([game.runtimeId, game.roundId, seat, userId, handIndex, hand.cards]) }]
          : []) : [];
    })
    : [];
  const active = candidates.find(c => c.seat === turn?.seat && c.handIndex === turn.handIndex);
  const focus = active ?? candidates.find(c => c.seat === selectedHand?.seat && c.handIndex === selectedHand.handIndex) ?? candidates[0];
  const selectionKey = focus?.key ?? null;
  const preselect = !turn && !!focus && focus.hand.status === "pending";
  const pip = (rank: string) => ["J", "Q", "K"].includes(rank) ? "10" : rank;
  const allowed: BlackjackAction[] = turn?.actions ?? (preselect && focus
    ? ["hit", "stand", ...(focus.hand.cards.length === 2 && !(focus.hand.split && focus.hand.cards[0].rank === "A")
        ? ["double" as const] : []),
      ...(focus.handsCount === 1 && !focus.hand.split && focus.hand.cards.length === 2 &&
        pip(focus.hand.cards[0].rank) === pip(focus.hand.cards[1].rank) ? ["split" as const] : [])]
    : []);
  const selected = selectionKey ? queued[selectionKey] : undefined;
  const validKeys = JSON.stringify(candidates.map(c => c.key));
  const activeKey = active?.key;
  const queuedAction = activeKey ? queued[activeKey] : undefined;
  const roundKey = game ? game.runtimeId + ":" + game.roundId : "";
  useEffect(() => {
    const keys = new Set<string>(JSON.parse(validKeys));
    if (Object.keys(queued).some(key => !keys.has(key))) {
      const timer = window.setTimeout(() => setQueued(previous =>
        Object.fromEntries(Object.entries(previous).filter(([key]) => keys.has(key)))), 0);
      return () => window.clearTimeout(timer);
    }
    if (!activeKey || !queuedAction || !turn || busy || seconds === 0) return;
    const token = roundKey + ":" + turn.turnId;
    if (consumed.current === token) return;
    if (!turn.actions.includes(queuedAction)) {
      const timer = window.setTimeout(() => setQueued(previous =>
        Object.fromEntries(Object.entries(previous).filter(([key]) => key !== activeKey))), 0);
      return () => window.clearTimeout(timer);
    }
    const timer = window.setTimeout(() => {
      if (consumed.current === token) return;
      consumed.current = token;
      setQueued(previous => Object.fromEntries(Object.entries(previous).filter(([key]) => key !== activeKey)));
      void onAct(turn.seat, turn.turnId, queuedAction);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [queued, validKeys, activeKey, queuedAction, turn, busy, seconds, roundKey, onAct]);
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
            : insuring
              ? hk ? "保險" : "INSURANCE"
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
    <div className={styles.status} data-betting={betting} data-table-countdown={waiting || betting} aria-live="polite">
      <span data-status-title>{heading}</span>
      {seconds != null && (
        <span className={styles.countdown} role="timer">
          {seconds}
        </span>
      )}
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
          const seatKey = index as BlackjackSeat;
          const seat = room.seats.find((candidate) => candidate.seatNumber === seatNumber);
          const member = room.members.find((candidate) => candidate.userId === seat?.userId);
          const player = game?.players.find((candidate) => candidate.seat === index);
          const wager = game?.bets.find((candidate) => candidate.seat === index);
          const result = game?.settlement?.entries.find((candidate) => candidate.seat === index);
          const self = seat?.userId === userId;
          const rebetAmount = game?.rebetAmounts?.[seatKey] ?? (game?.mySeat === seatKey ? game.rebetAmount ?? 0 : 0);
          const rebetTotal=blackjackWagerTotal({amount:rebetAmount,sideBets:game?.rebetSideBets?.[seatKey]});
          const sideResults=result?.sideBetResults ?? player?.sideBetResults ?? [];
          const insurance = game?.insurance?.find(item => item.seat === seatKey);
          const insurancePending = !!pendingInsurance[seatKey];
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
              data-ready={!!member?.ready}
              role="group"
              aria-label={member ? (hk?"座位 ":"Seat ")+seatNumber+" · "+member.displayName+(self?(hk?" · 自己":" · You"):"") : (hk?"座位 ":"Seat ")+seatNumber}
              title={member?.displayName}
            >
              {waiting && member && <span className={styles.compactReady} aria-label={member.ready?t.readyStatus:t.notReady}>{member.ready?"✓":"○"}</span>}
              {self && canChange && <button type="button" className={styles.leaveSeat} data-leave-seat={seatNumber}
                aria-label={(hk ? "離開座位 " : "Leave seat ") + seatNumber} title={hk ? "離開座位" : "Leave seat"}
                disabled={busy} onClick={() => void onLeaveSeat(seatNumber)}>×</button>}
              {!member && !player ? (
                <button
                  type="button"
                  className={styles.betRing+(sideBetsEnabled?" "+styles.vacantSideRing:"")}
                  aria-label={t.chooseSeat(seatNumber)}
                  disabled={!seat || seat.userId != null || !canMove}
                  onClick={() => void onTakeSeat(seatNumber)}
                >
                  {seat && seat.userId == null && canMove && <span className={styles.plus}>+</span>}
                </button>
              ) : sideBetsEnabled ? (
                <SideBetZone wager={wager} mainAmount={total} results={sideResults}
                  enabled={canAdd} chip={chip} hk={hk}
                  onAdd={self&&owns(seatKey)&&betting?area=>void onBet(seatKey,{kind:"add",amount:chip,...(area==="main"?{}:{area})}):undefined}/>
              ) : self && owns(seatKey) && betting ? (
                <button
                  type="button"
                  className={styles.betRing}
                  aria-label={hk ? "落注 " + format(chip) + "分" : "Place bet " + format(chip)}
                  disabled={!canAdd || !blackjackCanAdd(wager,"main",chip,false)}
                  onClick={() => void onBet(seatKey, { kind: "add", amount: chip })}
                >
                  {chips || (hk ? "落注" : "PLACE BET")}
                </button>
              ) : (
                <div className={styles.betRing}>{chips}</div>
              )}
              {self && betting && <div className={styles.seatTools} data-seat-tools={seatNumber}>
                {([
                  ["undo", "↶", hk ? "復原" : "Undo", !wager?.canUndo],
                  ["clear", "×", hk ? "清除" : "Clear", !wager?.amount],
                  ["rebet", "↻", hk ? "重複下注" : "Rebet", !rebetAmount || !!wager?.amount],
                  ["double", "×2", hk ? "加倍" : "Double bet", !blackjackCanDouble(wager)],
                ] as const).map(([kind, icon, label, unavailable]) => <button key={kind} type="button"
                  data-bet-action={kind} aria-label={label} title={label + (kind === "rebet" && rebetAmount ? " " + format(rebetTotal) : "")}
                  disabled={!canBet || unavailable} onClick={() => void onBet(seatKey, { kind })}>
                  <span aria-hidden="true">{icon}</span>
                </button>)}
              </div>}
              {player?.hands.some(hand => hand.cards.length) ? (
                <div className={styles.hands}>
                  {insurance && insuring && <InsuranceChoice choice={insurance.choice} amount={insurance.amount || Math.floor(total / 2)}
                    canEvenMoney={insurance.canEvenMoney} hk={hk} disabled={insurancePending || seconds === 0}
                    choose={self && owns(seatKey) ? action => {
                      if (insuranceInFlight.current.has(seatKey)) return;
                      insuranceInFlight.current.add(seatKey);
                      setPendingInsurance(prev => ({ ...prev, [seatKey]: true }));
                      void onInsurance(seatKey, action).finally(() => {
                        insuranceInFlight.current.delete(seatKey);
                        setPendingInsurance(prev => ({ ...prev, [seatKey]: false }));
                      });
                    } : undefined} /> }
                  {insurance && !insuring && !result && insurance.choice && insurance.choice !== "decline" &&
                    <span className={styles.insuranceSummary} data-insurance-choice={insurance.choice}>
                      {insurance.choice === "evenMoney" ? "1:1" : "🛡 " + format(insurance.amount)}
                    </span>}
                  {result?.insurance && result.insurance.choice !== "decline" &&
                    <span className={styles.insuranceSummary} data-insurance-result={result.insurance.choice}>
                      {result.insurance.choice === "evenMoney" ? (hk ? "即時一賠一" : "Even Money") : "🛡 " + signed(result.insurance.netPoints)}
                    </span>}
                  {player.hands.map((hand, i) => (
                    <Hand
                      key={i}
                      hand={hand}
                      seat={index}
                      handIndex={i}
                      hk={hk}
                      serverTime={game?.serverTime ?? 0}
                      current={active && offer?.handIndex === i}
                      focused={focus?.seat === seatKey && focus.handIndex === i}
                      queuedAction={queued[candidates.find(c => c.seat === seatKey && c.handIndex === i)?.key ?? ""]}
                      onSelect={(!turn && candidates.some(c => c.seat === seatKey && c.handIndex === i))
                        ? () => setSelectedHand({seat: seatKey, handIndex: i}) : undefined}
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
                <div className={`${styles.badge}${waiting ? ` ${styles.waitingBadge}` : ""}`} data-player-banner data-waiting-banner={waiting || undefined}>
                  <V2Avatar
                    userId={member.userId}
                    className={styles.avatar}
                    displayName={member.displayName}
                    src={member.avatarUrl}
                  />
                  {waiting ? (
                    <>
                      <span className={styles.waitingIdentity} title={member.displayName} data-waiting-identity>
                        <span className={styles.name}>{member.displayName}</span>
                        <WaitingTotalScore score={member.permanentScore} compact />
                      </span>
                      <small className={styles.waitingStatus} data-waiting-status>
                        {member.disconnected ? t.reconnecting : member.ready ? t.readyStatus : t.notReady}
                      </small>
                    </>
                  ) : (
                    <span className={styles.name} title={member.displayName}>{member.displayName}</span>
                  )}
                  {session}
                  {game && member.disconnected && <small>{t.reconnecting}</small>}
                </div>
              ) : player ? (
                <div className={styles.badge} data-player-banner>
                  {session}
                  <small>{hk ? "已離座" : "Left seat"}</small>
                </div>
              ) : null}
            </div>
          );
        })}
        <div ref={layerRef} className={styles.flightLayer} aria-hidden="true" />
      </div>
      {waiting && waitingOverlay && <div className={styles.waitingOverlay}>{waitingOverlay}</div>}
      <div data-blackjack-action-bar className={styles.controls}>
        {!waiting && !betting && !insuring && !personal?.length && status}
        {!!personal?.length && returned != null && personalNet != null && (
          <div className={styles.banner} data-win={personalNet > 0n} role="status">
            <strong className={styles.netResult}>{hk ? "淨分數" : "Net points"} {signed(String(personalNet))}</strong>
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
                onClick={() => void onReady(!me?.ready)}
              >
                {me?.ready ? t.unready : t.ready}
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
                  {hk ? "注碼" : "Bet"} {format(amount)}
                </strong>
              </div>
              <div className={styles.chipBar}>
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
                <button type="button" disabled={!canMove} onClick={() => void onSpectate()}>
                  {t.spectate}
                </button>
              </div>
            </div>
          ) : (
            <span>{hk ? "撳空位入座落注" : "Choose a vacant seat to bet"}</span>
          )
        ) : insuring ? (
          <div className={styles.insuranceControl}>{status}<small>{hk ? "每個座位獨立決定保險" : "Choose insurance separately for each seat"}</small></div>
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
                  aria-pressed={!!preselect && selected === action}
                  disabled={busy || (!!turn && (seconds === 0 || !!selected))}
                  onClick={() => {
                    if (turn) void onAct(turn.seat, turn.turnId, action);
                    else if (selectionKey) setQueued(previous => previous[selectionKey] === action
                      ? Object.fromEntries(Object.entries(previous).filter(([key]) => key !== selectionKey))
                      : { ...previous, [selectionKey]: action });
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
