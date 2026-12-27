import { useEffect, useState } from "react";
import type { MahjongSnapshot } from "../../../../shared/games/mahjong/v2Mahjong";
import styles from "./MahjongWall.module.css";
import { physicalWallStackIndex } from "../../../../shared/games/mahjong/wallGeometry";

type Wall = NonNullable<MahjongSnapshot["wall"]>;
const directions = ["bottom","right","top","left"];
const dealMs = 2400;

export function MahjongWall({wall, viewer, serverTime, hk}: {
  wall: Wall; viewer: number; serverTime?: number; hk: boolean;
}) {
  const [offset] = useState(()=> (serverTime ?? Date.now()) - Date.now());
  const [now,setNow] = useState(Date.now);
  useEffect(()=>{
    if (wall.readyAt === null) return;
    const timer = window.setInterval(()=>setNow(Date.now()),40);
    return ()=>window.clearInterval(timer);
  },[wall.readyAt]);
  const elapsed = wall.readyAt === null ? dealMs : Math.max(0,dealMs - (wall.readyAt - now - offset));
  const group = Math.min(17, Math.max(0, Math.floor((elapsed-360)/105)+1));
  const dealt = group < 12 ? group*4 : 48+group-12;
  const front = wall.readyAt === null ? wall.front : dealt;
  const back = wall.readyAt === null ? wall.back : 0;
  const stacks = wall.total / 8;
  const counts = [0,0,0,0];
  for(let i=0;i<group;i++) counts[(wall.dealer + i%4)%4] += i < 12 ? 4 : 1;
  const next = (wall.dealer + Math.max(0,group-1)%4 - viewer + 4)%4;
  return <div className={styles.wall} data-opening={wall.readyAt !== null}
    data-front={front} data-tail={back} data-deal-counts={counts.join(",")}
    aria-label={hk ? "牌牆" : "Tile wall"}>
    {directions.map((_,seat)=>{
      const direction = directions[(seat-viewer+4)%4];
      return <div key={seat} className={styles[direction]} data-wall-side={direction}>
        {Array.from({length:stacks},(_,index)=>{
          const distance = (((physicalWallStackIndex(seat, direction, index, stacks) * 2 - wall.start + wall.total) % wall.total) + wall.total) % wall.total;
          const height = [distance,distance+1].filter(n=>n>=front && n<wall.total-back).length;
          return <span key={index} data-height={height} data-break={distance===0} />;
        })}
      </div>;
    })}
    {wall.readyAt !== null && <div className={styles.dice}>
      <span>{hk ? "骰仔" : "Dice"} {wall.dice.join(" + ")}</span>
      <span>{hk ? "派牌" : "Dealing"} {dealt}/53</span>
    </div>}
    {wall.readyAt !== null && group > 0 && <div key={group}
      className={styles.packet} data-direction={directions[next]} aria-hidden="true">
      {Array.from({length:group<=12 ? 4 : 1}, (_,i)=><i key={i}/>)}
    </div>}
  </div>;
}
