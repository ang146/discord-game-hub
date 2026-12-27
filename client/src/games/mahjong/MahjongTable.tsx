import type { MahjongSnapshot } from "../../../../shared/games/mahjong/v2Mahjong";
import { V2Avatar } from "../../platform/V2Avatar";
import type { V2RoomSnapshot } from "../../platform/types";
import { useMessages } from "../../shared/i18n/locale";
import styles from "./MahjongTable.module.css";

const winds = "東南西北";
const directions = ["bottom", "right", "top", "left"];
const numbers = "一二三四五六七八九";
const special = "東南西北中發白春夏秋冬梅蘭菊竹";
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
  if (id === null) return <span className={styles.back} aria-hidden="true" />;
  const rank = id%9 + 1;
  const label = id < 27 ? numbers[rank-1] + "萬筒索"[Math.floor(id/9)] : special[id-27];
  return <span className={styles.tile} role="img" aria-label={label} title={label}>
    {id < 9 ? <><b>{numbers[id]}</b><b>萬</b></>
      : id < 27 ? <Pips rank={rank} bamboo={id >= 18} />
      : id === 33 ? <i /> : <strong style={{ color: ink[id === 31 ? 1 : id === 32 ? 2 : 0] }}>
        {id >= 34 && <small>{(id-34)%4+1}</small>}{label}
      </strong>}
  </span>;
}

type Props = {
  room: V2RoomSnapshot<MahjongSnapshot> & { game: MahjongSnapshot };
  userId: string;
};

export function MahjongTable({ room, userId }: Props) {
  const { game, seats, members } = room;
  const { hand, result, progress } = game;
  const t = useMessages();
  const own = seats.findIndex(s => s.userId === userId);
  const spectator = members.some(m => m.userId === userId && m.role === "SPECTATOR");
  const active = result ? result.winner : hand.robbing?.from ?? (hand.phase === "claims" ? hand.river.at(-1)?.seat : hand.seat);
  const dealer = progress.dealer;
  const winner = result?.winner;
  const status = result ? (winner == null ? "流局" : `食糊 · ${result.fan} 番`)
    : hand.robbing ? "搶槓" : hand.phase === "claims" ? "等候回應" : hand.phase === "seven" ? "七花"
    : hand.phase === "draw" ? "摸牌" : "打牌";

  return <>
    <div className={styles.board} aria-label="香港麻雀">
      <div className={styles.hub} role="status">
        <span>{progress.finished ? "完場" : result ? "結算" : winds[progress.roundWind ?? 0] + "圈"}</span>
        <strong>{hand.remaining}</strong>
        <span>{status}</span>
        {hand.robbing && <Tile id={hand.robbing.tile} />}
      </div>
      {seats.map(({ userId: id }, seat) => {
        const member = members.find(m => m.userId === id);
        if (!member) return null;
        const direction = directions[(seat-Math.max(0,own)+4)%4];
        const tiles = own === seat ? hand.concealed : spectator
          ? game.sharedHands.find(s => s.seat === seat)?.tiles : undefined;
        const river = hand.river.filter(r => r.seat === seat);
        const count = hand.counts[seat];
        return <section key={seat} className={styles[direction]} data-position={direction} data-seat={seat}>
          <div className={styles.player} data-active={active === seat}>
            <V2Avatar className={styles.avatar} userId={member.userId} displayName={member.displayName} src={member.avatarUrl}/>
            <div><strong>{member.displayName}</strong>
              <span>{member.disconnected ? t.offline : result ? result.deltas[seat] : count + " 張"}</span>
            </div>
            {result ? winner === seat && <b>勝</b> : dealer !== null &&
              <b data-dealer={dealer === seat}>{dealer === seat ? "東莊" : winds[(seat-dealer+4)%4]}</b>}
          </div>
          <div className={styles.rack}>
            <div className={styles.row}>
              {Array.from({ length: count }, (_,i) => <Tile key={i} id={tiles?.[i] ?? null}/>)}
            </div>
            <div className={styles.exposed} data-many={hand.flowers[seat].length + hand.melds[seat].length * 4 > 14}>
              {hand.melds[seat].map((m,i) =>
                <div key={i} className={styles.row}>
                  {m.concealed && own !== seat
                    ? [0,1,2,3].map(k => <Tile key={k} id={null}/>)
                    : m.tiles.map((tile,k) => <Tile key={k} id={tile}/>)}
                </div>)}
              {hand.flowers[seat].map(tile => <Tile key={tile} id={tile}/>)}
            </div>
          </div>
          <div className={styles.river} data-dense={river.length > 18} data-long={river.length > 24}>
            {river.map((r,i) => <div key={i} data-latest={r === hand.river.at(-1)}><Tile id={r.tile}/></div>)}
          </div>
        </section>;
      })}
    </div>
    <div className={styles.guidance} role="status">
      <b>{t.rotate.replace(t.game,room.selectedGame.displayName)}</b>
      <strong>{t.expand.replace(t.game,room.selectedGame.displayName)}</strong>
      <span>{t.continues}</span>
    </div>
  </>;
}
