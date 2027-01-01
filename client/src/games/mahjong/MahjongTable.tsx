import { botSeatName } from "../../../../shared/platform/botSeatNames";
import { MahjongWall, type WallMotion } from "./MahjongWall";
import { useCue } from "../../platform/audio/audio";
import { mahjongCues, mahjongCueDelay } from "./mahjongAudio";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { MAHJONG_COLLECTION_MS, MAHJONG_CLAIM_WINDOW_MS, MAHJONG_FAN_HINT_MS, type MahjongAction, type MahjongRequest, type MahjongSnapshot } from "../../../../shared/games/mahjong/v2Mahjong";
import { zhHK } from "../../shared/i18n/messages";
import { WinnerConfetti, type WinnerDirection } from "../../platform/WinnerConfetti";
import { V2Avatar } from "../../platform/V2Avatar";
import type { V2RoomSnapshot } from "../../platform/types";
import { useMessages } from "../../shared/i18n/locale";
import styles from "./MahjongTable.module.css";
import { displayHand } from "./handDisplay";
import { fitDiscardRivers } from "./riverLayout";
import { mahjongCalloutLabel, type MahjongCallout } from "./actionCallouts";
import { useMahjongActionCallouts } from "./useMahjongActionCallouts";
import { useDiscardHeartbeat } from "./discardHeartbeat";

const winds = "東南西北";
const directions: readonly WinnerDirection[] = ["bottom", "right", "top", "left"];
const numbers = "一二三四五六七八九";
const special = "東南西北中發白春夏秋冬梅蘭竹菊";
const ink = ["#152f47", "#b3262e", "#08704d"];

function Pips({ rank, bamboo }: { rank: number; bamboo: boolean }) {
  if (bamboo && rank === 1) return <svg viewBox="0 0 36 48" aria-hidden="true">
    <path fill="#096954" d="M8 14C3 24 12 33 21 29L31 44L28 26Q28 15 17 14L13 8Z"/>
    <path fill="#185381" d="M12 18Q23 13 27 29Q14 28 12 18M20 31L24 44L17 32"/>
    <circle cx="12" cy="11" r="6" fill="#b3262e"/>
    <circle cx="10" cy="10" r="1.6" fill="white"/>
    <path fill="#b58937" d="M6 10L1 14H7M3 36H20V38H3"/>
  </svg>;
  const rows = [[1],[1,1],[1,1,1],[2,2],[2,1,2],[2,2,2],[1,3,3],[2,2,2,2],[3,3,3]][rank-1];
  return <svg viewBox="0 0 36 48" aria-hidden="true">
    {rows.map((count,y) => Array.from({ length: count }, (_,x) => {
      const cx = rank === 3 ? 7+y*11 : 18+(x-(count-1)/2)*(count === 3 ? 11 : 16);
      const cy = (y+0.5)*48/rows.length;
      const color = ink[(bamboo ? 2 : rank+y+x)%3];
      return bamboo
        ? <g key={x} strokeLinecap="round" stroke={rank === 7 && !y ? ink[1] : color}
            transform={`translate(${cx} ${cy}) scale(${rank === 8 ? 0.78 : 1})`}>
            <path d="M0 -5V5" strokeWidth="5"/><path d="M-3 -4H3M-3 4H3M-3 0H3" strokeWidth="2"/>
          </g>
        : <g key={x} transform={`translate(${cx} ${cy}) scale(${rank === 1 ? 2.7 : count === 3 ? 0.88 : 1.12})`}>
            <circle r="5" fill={color}/><circle r="3.2" stroke="ivory" strokeWidth=".8" fill="none"/>
            <circle r="1.4" fill="ivory"/>
          </g>;
    }))}
  </svg>;
}

function Tile({ id }: { id: number | null }) {
  const hk = useMessages() === zhHK;
  if (id === null) return <span className={styles.back} aria-hidden="true" />;
  const rank = id%9 + 1;
  const label = !hk ? (id < 27 ? rank + " " + ["Characters","Dots","Bamboo"][Math.floor(id/9)]
    : ["East","South","West","North","Red dragon","Green dragon","White dragon","Spring","Summer","Autumn","Winter","Plum","Orchid","Bamboo flower","Chrysanthemum"][id-27])
    : id < 27 ? numbers[rank-1] + "萬筒索"[Math.floor(id/9)] : special[id-27];
  return <span className={styles.tile} role="img" aria-label={label} title={label}>
    {id < 9 ? <><b>{numbers[id]}</b><b>萬</b></>
      : id < 27 ? <Pips rank={rank} bamboo={id >= 18} />
      : id === 33 ? <i /> : <strong style={{ color: ink[id === 31 ? 1 : id === 32 ? 2 : 0] }}>
        {id >= 34 && <small>{id < 38 ? numbers[id-34] : id-37}</small>}{special[id-27]}
      </strong>}
  </span>;
}

const englishAwards: Record<string, string> = {
  七花糊: "Seven flowers", 八大花糊: "Eight flowers", 天糊: "Heavenly hand", 地糊: "Earthly hand", 人糊: "Human hand",
  字一色: "All honours", 清么九: "All terminals", 混一色: "Half flush", 清一色: "Full flush",
  九子連環: "Nine gates", 十八羅漢: "Four kongs", 無花: "No flowers", 一台花: "Flower set", 靚花: "Seat flowers",
  門前清: "Concealed hand", 槓上槓自摸: "Double kong draw", 自摸: "Self-draw", 槓上自摸: "Kong draw",
  搶槓: "Robbing a kong", 海底撈月: "Last draw", 河底撈魚: "Last discard", 十三么: "Thirteen orphans",
  七對子: "Seven pairs", 平糊: "All chows", 坎坎糊: "Four concealed pungs", 花么九: "Mixed terminals",
  混么九: "Mixed terminals", 對對糊: "All pungs", 大三元: "Big three dragons", 小三元: "Little three dragons",
  中: "Red dragon", 發: "Green dragon", 白: "White dragon", 大四喜: "Big four winds", 小四喜: "Little four winds",
  門風: "Seat wind", 圈風: "Round wind",
};

function SettlementCard({ result, winner, name, avatar, flowers, sourceName }: {
  result: NonNullable<MahjongSnapshot["result"]>;
  winner: number;
  name: string;
  avatar?: string;
  flowers: boolean;
  sourceName?: string;
}) {
  const hk = useMessages() === zhHK;
  const hand = result.revealedHands.find(h => h.seat === winner);
  const method = flowers ? (hk ? "花糊" : "Flower win")
    : result.kind === "selfDraw" ? (hk ? "自摸" : "Self-draw")
    : result.kind === "robKong" ? (hk ? `搶槓${sourceName ? `（${sourceName} 被搶槓）` : ""}` : `Robbing a kong${sourceName ? ` (${sourceName})` : ""}`)
    : (hk ? `食糊（${sourceName ? `${sourceName} ` : ""}出銃）` : `Win by discard${sourceName ? ` (${sourceName} discarded)` : ""}`);
  const fan = hk ? " 番" : " fan";
  const capped = result.intrinsic !== result.fan;
  const points = result.deltas[winner];
  return <article className={styles.scorecard} role="status" data-winner={winner}>
    <div className={styles.scoreHeader}>
      <V2Avatar className={styles.avatar} displayName={name} src={avatar}/>
      <div><strong title={name}>{name}</strong><span title={method} data-settlement-method>{method}</span></div>
      <b>+{points}{hk ? " 分" : " pts"}</b>
    </div>
    {hand && <div className={styles.winningHand}>
      {hand.tiles.length > 0 && <div className={styles.tileGroup}>
        {displayHand(hand.tiles, hand.winningTileIndex).map(({tile, drawn}, i) =>
          <span key={i} data-winning-tile={drawn || undefined}><Tile id={tile}/></span>)}
      </div>}
      {hand.melds.map((meld, i) => <div className={styles.tileGroup} key={i} data-meld={meld.kind}>
        {meld.tiles.map((tile, j) => <Tile key={j} id={tile}/>)}
      </div>)}
      {hand.flowers.length > 0 && <div className={styles.tileGroup} data-flowers>
        {hand.flowers.map(tile => <Tile key={tile} id={tile}/>)}
      </div>}
    </div>}
    <div className={styles.awards}>
      {result.awards.map(({name, fan: value}, i) =>
        <div key={i}><span>{hk ? name : englishAwards[name] ?? name}</span><b>{value}{fan}</b></div>)}
      {result.intrinsic === 0 && <div>{hk ? "雞糊" : "Chicken hand"}</div>}
    </div>
    <div className={styles.scoreTotal}>
      <span>{hk ? "合計" : "Total"} {result.intrinsic}{fan}</span>
      {capped && <strong>{hk ? "封頂計" : "Capped at"} {result.fan}{fan}</strong>}
    </div>
  </article>;
}

function FinalRanking({ totals, name, avatar, canSkip, skip, pending }: {
  totals: string[];
  name: (seat: number) => string;
  avatar: (seat: number) => string | undefined;
  canSkip?: boolean;
  skip?: () => void;
  pending: boolean;
}) {
  const hk = useMessages() === zhHK;
  const ranked = totals.map((total, seat) => ({ seat, total, points: BigInt(total) }))
    .sort((a, b) => a.points === b.points ? a.seat - b.seat : a.points > b.points ? -1 : 1);
  return <article className={styles.finalRanking} role="status" data-final-ranking>
    <h2>{hk ? "全場結算" : "Final standings"}</h2>
    <ol>
      {ranked.map(({seat, total}, index) => <li key={seat} data-ranking-seat={seat}>
        <b className={styles.rankNumber}>{index + 1}</b>
        <V2Avatar className={styles.avatar} displayName={name(seat)} src={avatar(seat)}/>
        <strong title={name(seat)}>{name(seat)}</strong>
        <b className={styles.rankPoints}>{total.startsWith("-") || total === "0" ? total : "+" + total}{hk ? " 分" : " pts"}</b>
      </li>)}
    </ol>
    {skip && canSkip !== undefined && <button type="button" className={styles.finalSkip}
      data-final-skip disabled={!canSkip || pending} onClick={skip}>{hk ? "跳過" : "Skip"}</button>}
  </article>;
}

function actionPreviewTiles(action: MahjongAction, hand: MahjongSnapshot["hand"]): number[] {
  if (action.kind === "chow") {
    const sequence = [action.first, action.first + 1, action.first + 2];
    const claimed = hand.river.at(-1)?.tile;
    return claimed !== undefined && sequence.includes(claimed)
      ? [...sequence.filter(tile => tile !== claimed), claimed]
      : sequence;
  }
  if (action.kind === "declareKong") return [action.tile];
  if (action.kind === "selfDraw") {
    const tile = hand.drawnTileIndex === null ? undefined : hand.concealed[hand.drawnTileIndex];
    return tile === undefined ? [] : [tile];
  }
  if (action.kind === "pung" || action.kind === "kong" || action.kind === "win") {
    const tile = hand.robbing?.tile ?? hand.river.at(-1)?.tile;
    return tile === undefined ? [] : [tile];
  }
  return [];
}

type RiverShape = "normal" | "wide" | "ultra";
function getRiverShape(): RiverShape {
  if (typeof window === "undefined") return "normal";
  const aspect = window.innerWidth / window.innerHeight;
  return aspect >= 2.6 ? "ultra" : aspect >= 2.35 ? "wide" : "normal";
}
type RiverEntry = MahjongSnapshot["hand"]["river"][number];
type RiverFit = { size: number; columns: number; rows: number };
function DiscardRiver({direction,river,latest,shape,fit,pulseLatest}: {direction:string;river:RiverEntry[];latest:RiverEntry|undefined;shape:RiverShape;fit?:RiverFit;pulseLatest:boolean}) {
  const vertical = direction === "left" || direction === "right";
  const perLine = fit?.columns ?? (shape === "normal" ? (vertical ? 6 : 12) : (vertical ? 8 : 18));
  const baseLines = fit?.rows ?? (shape === "normal" ? (vertical ? 6 : 3) : (vertical ? 5 : 2));
  const lines = Math.max(baseLines, Math.ceil(river.length / perLine));
  const overflow = river.length > perLine * baseLines;
  const scroll = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!scroll.current || !overflow) return;
    const element = scroll.current;
    element.scrollTop = element.scrollHeight;
  }, [direction, river.length, overflow, shape, perLine, baseLines, fit?.size]);
  return <div ref={scroll} className={styles.river} data-river={direction} data-river-overflow={overflow} data-river-shape={shape} data-river-fitted={!!fit}
    style={fit ? {fontSize: fit.size} : undefined}>
    <div className={styles.riverGrid} style={{
      gridTemplateColumns: `repeat(${perLine}, 1em)`,
      gridTemplateRows: `repeat(${lines}, 1.24em)`,
    }}>
      {river.map((r,i) => {
        const line = Math.floor(i / perLine), offset = i % perLine;
        const gridRow = line + 1, gridColumn = offset + 1;
        return <div key={i} data-latest={r === latest} data-heartbeat={pulseLatest && r === latest} style={{gridRow,gridColumn}}><Tile id={r.tile}/></div>;
      })}
    </div>
  </div>;
}

type Props = {
  room: V2RoomSnapshot<MahjongSnapshot> & { game: MahjongSnapshot };
  userId: string;
  autoDraw?: boolean;
  busy?: boolean;
  send?: (request: MahjongRequest) => Promise<unknown>;
};

const chinese = {
  discard: "打牌", draw: "摸牌", selfDraw: "自摸", win: "食糊", pass: "過", pung: "碰", kong: "槓",
  takeSeven: "七花糊", replaceSeven: "補花", chow: "上", declareKong: "開槓",
};

export function MahjongTable(props: Props) {
  const { game } = props.room;
  const cue = useCue();
  const previous = useRef<MahjongSnapshot | undefined>(undefined);
  useEffect(() => {
    const cues = mahjongCues(previous.current, game, props.room.serverTime);
    previous.current = game;
    cues.forEach((name, index) => cue?.(name, mahjongCueDelay(cues, index)));
  }, [game, cue, props.room.serverTime]);
  const previousWall = useRef<WallMotion | undefined>(undefined);
  const viewer = props.room.seats.findIndex(seat => seat.userId === props.userId);
  const callouts = useMahjongActionCallouts(game,viewer);
  const pulseLatest = useDiscardHeartbeat(game);
  return <Turn pulseLatest={pulseLatest} callouts={callouts} previousWall={previousWall} key={[game.runtimeId, game.handNumber, game.revision, props.userId].join(":")} {...props} />;
}

function ActionCountdown({ remaining, duration, hk }: { remaining: number; duration: number; hk: boolean }) {
  const fraction = Math.max(0, Math.min(1, remaining / duration));
  const seconds = Math.ceil(fraction * duration / 100) / 10;
  return <div className={styles.actionCountdown} role="progressbar" aria-label={hk ? "倒數" : "Action countdown"}
    aria-valuemin={0} aria-valuemax={duration / 1000} aria-valuenow={seconds}
    aria-valuetext={seconds.toFixed(1) + "s"}>
    <span style={{transform: "scaleX(" + fraction + ")", backgroundColor: "hsl(" + (52 * fraction) + " 95% 52%)"}}/>
  </div>;
}

function Turn({ room, userId, busy, send, autoDraw, previousWall, callouts, pulseLatest }: Props & {previousWall: React.RefObject<WallMotion | undefined>; callouts: MahjongCallout[]; pulseLatest:boolean}) {
  const { game, seats, members } = room;
  const { hand, result, progress } = game;
  const t = useMessages();
  const hk = t === zhHK;
  const labels = hk ? chinese : {
    discard:"Discard", draw:"Draw", selfDraw:"Self-draw", win:"Win", pass:"Pass", pung:"Pung", kong:"Kong",
    takeSeven:"Win on 7", replaceSeven:"Replace", chow:"Chow", declareKong:"Kong",
  };
  const gameTitle = t.mahjong;
  const own = seats.findIndex(s => s.userId === userId);
  const spectator = members.some(m => m.userId === userId && m.role === "SPECTATOR");
  const canAct = send && own >= 0 && !spectator && !result &&
    members.some(m => m.userId === userId && m.role === "SEATED_PLAYER" && !m.disconnected);
  const actions = canAct ? game.actions : [];
  const buttons = actions.filter(action => action.kind !== "discard");
  const deadline = actions.length ? hand.deadline : null;
  const boardRef = useRef<HTMLDivElement>(null);
  const riverShape = getRiverShape();
  const [riverFits,setRiverFits] = useState<Partial<Record<WinnerDirection, RiverFit>>>({});
  useLayoutEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    const measure = () => {
      const rivers = directions.map(direction => board.querySelector<HTMLElement>("[data-river="+direction+"]"));
      if (rivers.some(r => !r || !r.offsetWidth || !r.offsetHeight)) return;
      const boxes = rivers.map(r => r!.getBoundingClientRect());
      const {size,grids} = fitDiscardRivers(boxes, board.clientHeight * .036);
      const next = Object.fromEntries(directions.map((d,i) => [d, {size,...grids[i]}]));
      setRiverFits(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(board);
    return () => observer.disconnect();
  }, []);
  const [offset] = useState(() => (room.serverTime ?? 0) - Date.now());
  const [now, setNow] = useState(Date.now);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const locked = useRef(false);
  const remaining = deadline === null ? null : Math.max(0, deadline - now - offset);
  const [dismissedSelfDrawHint, setDismissedSelfDrawHint] = useState(false);
  const hint = canAct && game.fanHint && now + offset < game.fanHint.expiresAt &&
    !(game.fanHint.kind === "selfDraw" && dismissedSelfDrawHint) ? game.fanHint : undefined;
  const displayRemaining = remaining ?? (hint ? Math.max(0, hint.expiresAt - now - offset) : null);
  const promptDuration = game.actionWindowMs ?? (deadline !== null ? MAHJONG_CLAIM_WINDOW_MS : MAHJONG_FAN_HINT_MS);
  const refreshUntil = deadline ?? hint?.expiresAt;
  const disabled = busy || pending || remaining === 0;

  useEffect(() => {
    if (refreshUntil === undefined) return;
    const timer = window.setInterval(() => {
      const tick = Date.now();
      setNow(tick);
      if (tick + offset >= refreshUntil) window.clearInterval(timer);
    }, 50);
    return () => window.clearInterval(timer);
  }, [refreshUntil, offset]);

  async function play(action: MahjongRequest["action"], clickedAt: number) {
    if (!send || disabled || locked.current || (deadline !== null && clickedAt+offset >= deadline)) return;
    locked.current = true;
    setPending(true);
    setFailed(false);
    try {
      const { runtimeId, handNumber, revision } = game;
      await send({ roomId: room.roomId, runtimeId, handNumber, revision, action });
      // A successful reply stays locked until the server publishes the next turn.
    } catch {
      locked.current = false;
      setPending(false);
      setFailed(true);
    }
  }

  const draw = actions.find(action => action.kind === "draw");
  const requestDraw = useEffectEvent(() => {
    if (draw) void play(draw, now);
  });
  const shouldDraw = autoDraw && !!draw && !disabled && !failed;
  useEffect(() => {
    if (shouldDraw) requestDraw();
  }, [shouldDraw]);

  const active = result ? result.winner : hand.robbing?.from ?? (hand.phase === "claims" ? hand.river.at(-1)?.seat : hand.seat);
  const dealer = progress.dealer;
  const winner = result?.winner;
  const seatName = (seat: number) => members.find(member => member.userId === seats[seat]?.userId)?.displayName ??
    (game.botSeats?.includes(seat) ? botSeatName(seat) : (hk ? "座位 " : "Seat ") + (seat + 1));
  const seatAvatar = (seat: number) => members.find(m => m.userId === seats[seat]?.userId)?.avatarUrl
    ?? (game.botSeats?.includes(seat) ? "/bot.png" : undefined);
  const winnerAvatar = winner == null ? undefined : seatAvatar(winner);
  const collectingUntil = game.collectingUntil;
  const collecting = collectingUntil != null;
  const collectElapsed = collectingUntil != null && room.serverTime != null
    ? Math.max(0, MAHJONG_COLLECTION_MS - (collectingUntil - room.serverTime))
    : 0;
  const status = collecting ? (hk ? "收牌" : "Clearing tiles") : result ? (hk ? "流局" : "Drawn")
    : hand.robbing ? (hk ? "搶槓" : "Rob kong") : hand.phase === "claims" ? (hk ? "等候回應" : "Claims")
    : hand.phase === "seven" ? (hk ? "七花" : "7 flowers") : hand.phase === "draw" ? labels.draw : labels.discard;
  const turnSeat = !result && !collecting && hand.phase === "discard" ? hand.seat : null;
  const turnName = turnSeat == null ? null : seatName(turnSeat);
  const wind = progress.roundWind ?? 0;
  const stage = progress.finished ? (hk ? "完場" : "Final") : result ? (hk ? "結算" : "Result")
    : hk ? winds[wind] + "圈" : ["East","South","West","North"][wind] + " round";

  return <>
    <div ref={boardRef} className={styles.board} aria-label={gameTitle} data-collecting={collecting}
      style={collecting ? {"--collect-offset": `-${collectElapsed}ms`} as React.CSSProperties : undefined}>
      <div className={styles.tabletop} aria-hidden="true"><span className={styles.felt}/></div>
      {game.wall && <MahjongWall key={game.handNumber} wall={game.wall} viewer={Math.max(0,own)} serverTime={room.serverTime} hk={hk}
        previousRef={previousWall} runtimeId={game.runtimeId} handNumber={game.handNumber}
        revision={game.revision} />}
      <footer className={styles.tableInfo}>
        <span>{t.round(game.handNumber)}</span>
        <span>{stage}</span>
        {own >= 0 && dealer !== null && <span>{hk ? "座風 " : "Seat wind: "}{(hk ? [...winds] : ["East","South","West","North"])[(own-dealer+4)%4]}</span>}
      </footer>
      {game.finalRankingUntil != null
        ? <FinalRanking totals={progress.totals} name={seatName} avatar={seatAvatar}
          canSkip={game.finalRankingCanSkip} pending={!!busy || pending}
          skip={send && own >= 0 && !spectator ? () => void play({kind:"skipFinalRanking"},Date.now()) : undefined}/>
        : !collecting && result && winner != null
        ? <SettlementCard result={result} winner={winner} name={seatName(winner)} avatar={winnerAvatar} flowers={!!hand.flowerScore}
          sourceName={result.from != null && (result.kind === "discard" || result.kind === "robKong") ? seatName(result.from) : undefined}/>
        : <div className={styles.hub} role="status" hidden={game.wall?.readyAt != null}>
          <span>{stage}</span><strong>{hand.remaining}</strong>
          <span className={styles.turnStatus} title={turnName ? turnName + " · " + status : undefined}>{turnName ? turnName + " · " + status : status}</span>
          {hand.robbing && <Tile id={hand.robbing.tile} />}
        </div>}
      {seats.map(({ userId: id }, seat) => {
        const member = members.find(m => m.userId === id) ?? (game.botSeats?.includes(seat)
            ? {displayName:botSeatName(seat),userId:undefined,avatarUrl:"/bot.png",disconnected:false}
            : undefined);
        if (!member) return null;
        const direction = directions[(seat-Math.max(0,own)+4)%4];
        const reveal = result?.revealedHands.find(revealed=>revealed.seat===seat);
        const tiles = reveal?.tiles ?? (own === seat ? hand.concealed : spectator
          ? game.sharedHands.find(s => s.seat === seat)?.tiles : undefined);
        const display = tiles ? displayHand(tiles, reveal ? reveal.winningTileIndex : own === seat ? hand.drawnTileIndex : null) : [];
        // The winner now holds the last claimed discard. Do not draw a second
        // copy of that physical tile in the river during the reveal.
        const river = hand.river.filter((r,i) => r.seat === seat &&
          !(result?.kind === "discard" && i === hand.river.length-1 && r.seat === result.from));
        const count = reveal?.tiles.length ?? hand.counts[seat];
        const total = progress.totals[seat] ?? "0";
        const signedTotal = /^[1-9]/.test(total) ? "+" + total : total;
        const tileLabel = count + (hk ? " 張" : " tiles");
        const pointLabel = signedTotal + (hk ? " 分" : " pts");
        const melds = reveal?.melds ?? hand.melds[seat];
        const flowers = reveal?.flowers ?? hand.flowers[seat];
        const callout = seat !== own ? callouts.find(item => item.seat === seat) : undefined;
        return <section key={seat} className={styles[direction]} data-position={direction} data-seat={seat} data-settled={!!reveal}>
          <div className={styles.player} data-active={active === seat}>
            {callout && <div className={styles.actionBubble} data-action-callout={callout.kind} role="status">
              {mahjongCalloutLabel(callout.kind,hk)}
            </div>}
            <WinnerConfetti active={!collecting && game.finalRankingUntil == null && winner===seat} direction={direction} celebrationKey={game.handNumber}>
              <V2Avatar className={styles.avatar} userId={member.userId} displayName={member.displayName} src={member.avatarUrl}/>
            </WinnerConfetti>
            <div><strong>{member.displayName}</strong>
              {member.disconnected || result ? <span>{member.disconnected ? t.offline : result?.deltas[seat]}</span>
                : <span className={styles.playerStats} title={tileLabel + " · " + pointLabel}>
                    <span aria-label={tileLabel} className={styles.statCount}>{count}<span className={styles.statUnit}>{hk ? " 張" : " tiles"}</span></span>
                    <span aria-hidden="true" className={styles.statDivider}>·</span>
                    <span aria-label={pointLabel} className={styles.statScore} data-player-score={total}>{signedTotal}<span className={styles.statUnit}>{hk ? " 分" : " pts"}</span></span>
                  </span>}
            </div>
            {result ? winner === seat && <b>{hk ? "勝" : "Win"}</b> : dealer !== null &&
              <b data-dealer={dealer === seat}>{dealer === seat ? (hk ? "東莊" : "E · D") : (hk ? winds : "ESWN")[(seat-dealer+4)%4]}</b>}
          </div>
          <div className={styles.rack} data-face-up={tiles !== undefined}>
            <div className={styles.row}>
              {Array.from({ length: count }, (_,i) => {
                const item = display[i];
                const tile = item?.tile ?? null;
                const discard = own === seat && actions.find(a => a.kind === "discard" && a.tile === tile);
                return <span key={i} className={styles.handTile} data-drawn={item?.drawn ?? false} data-tile={tile ?? undefined}>
                  {discard ? <button type="button" className={styles.discard}
                    disabled={disabled} onClick={() => void play(discard, Date.now())}><Tile id={tile}/></button>
                    : <Tile id={tile}/>}
                </span>;
              })}
            </div>
              {own === seat && (buttons.length > 0 || hint || failed) && <div className={styles.actions} data-hand-actions>
                {failed && <span role="alert">{hk ? "操作未完成" : "Action failed"}</span>}
                {displayRemaining !== null && <ActionCountdown remaining={displayRemaining} duration={promptDuration} hk={hk}/>}
                {hint && <span role="status" className={styles.shortfall}>
                  {hk ? `番數不足（${hint.actual} 番，需 ${hint.required} 番）` : `Insufficient fan (${hint.actual} of ${hint.required})`}
                </span>}
                <div className={styles.actionRows} data-action-rows>
                  {hint && <button type="button" disabled data-fan-hint={hint.kind}>
                    {labels[hint.kind]} <Tile id={hint.tile}/>
                  </button>}
                  {buttons.map((action,i) => <button key={i} type="button" data-action-kind={action.kind} disabled={disabled}
                  onClick={() => void play(action, Date.now())}>
                  {action.kind === "declareKong" && action.kongType
                    ? action.kongType === "concealed" ? (hk ? "暗槓" : "Concealed kong") : (hk ? "加槓" : "Added kong")
                    : labels[action.kind]}
                  {actionPreviewTiles(action,hand).map((tile,n) => action.kind === "chow" && n === 2 && tile === hand.river.at(-1)?.tile
                    ? <span key={n} className={styles.claimedPreviewTile} data-claimed-preview><Tile id={tile}/></span>
                    : <Tile key={n} id={tile}/>)}
                </button>)}
                  {hint?.kind === "selfDraw" && <button type="button" data-dismiss-hint disabled={busy || pending}
                    onClick={() => setDismissedSelfDrawHint(true)}>{labels.pass}</button>}
                </div>
              </div>}
          </div>
          <div className={styles.exposed} data-exposed={direction} data-many={flowers.length + melds.length * 4 > 14}>
            {melds.map((m,i) =>
              <div key={i} className={styles.row}>
                {m.concealed && m.tiles.length === 0
                  ? [0,1,2,3].map(k => <Tile key={k} id={null}/>)
                  : m.tiles.map((tile,k) => <Tile key={k} id={tile}/>)}
              </div>)}
            {[34,38].map(first => {
              const group = flowers.filter(tile => tile >= first && tile < first + 4).sort((a,b) => a-b);
              return group.length > 0 && <div key={first} className={styles.row}>
                {group.map(tile => <Tile key={tile} id={tile}/>)}
              </div>;
            })}
          </div>
          <DiscardRiver direction={direction} river={river} latest={hand.river.at(-1)} shape={riverShape} fit={riverFits[direction]} pulseLatest={pulseLatest}/>
        </section>;
      })}
    </div>
    <div className={styles.guidance} role="status">
      <b>{t.rotate.replace(t.game,gameTitle)}</b>
      <strong>{t.expand.replace(t.game,gameTitle)}</strong>
      <span>{t.continues}</span>
    </div>
  </>;
}
