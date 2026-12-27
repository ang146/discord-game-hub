import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { MahjongSnapshot } from "../../../../shared/games/mahjong/v2Mahjong";
import { physicalWallStackIndex } from "../../../../shared/games/mahjong/wallGeometry";
import { MAHJONG_DEAL_AT_MS, MAHJONG_OPENING_MS, MAHJONG_PACKET_MS, openingPackets, wallOffset, replacementFlights, MAHJONG_REPLACEMENT_FLIGHT_MS } from "../../../../shared/games/mahjong/opening";
import styles from "./MahjongWall.module.css";

export type WallMotion = { runtimeId: string; handNumber: number; revision: number; back: number };

type Wall = NonNullable<MahjongSnapshot["wall"]>;
const directions = ["bottom", "right", "top", "left"];
const pipPatterns = [[4], [0,8], [0,4,8], [0,2,6,8], [0,2,4,6,8], [0,2,3,5,6,8]];

export function MahjongWall({wall, viewer, serverTime, hk, previousRef, runtimeId, handNumber, revision}: {
  wall: Wall; viewer: number; serverTime?: number; hk: boolean;
  previousRef: RefObject<WallMotion | undefined>; runtimeId: string; handNumber: number; revision: number;
}) {
  const wallRef = useRef<HTMLDivElement>(null);
  const [offset] = useState(() => (serverTime ?? Date.now()) - Date.now());
  const [now,setNow] = useState(Date.now);
  useEffect(() => {
    if (wall.readyAt === null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 25);
    return () => window.clearInterval(timer);
  }, [wall.readyAt]);
  const elapsed = wall.readyAt === null ? MAHJONG_OPENING_MS
    : Math.max(0, MAHJONG_OPENING_MS - (wall.readyAt - now - offset));
  const opening = wall.readyAt !== null;
  const rolling = elapsed < 560;
  const packets = useMemo(() => openingPackets(wall.dealer), [wall.dealer]);
  const group = Math.min(packets.length, Math.max(0, Math.floor((elapsed - MAHJONG_DEAL_AT_MS) / MAHJONG_PACKET_MS) + 1));
  const consumed = new Set(packets.slice(0,group).flatMap(packet => packet.offsets));
  const packet = opening && group > 0 && elapsed < MAHJONG_DEAL_AT_MS + group * MAHJONG_PACKET_MS ? packets[group-1] : undefined;
  const stacks = wall.total / 8;
  const counts = [0,0,0,0];
  packets.slice(0,group).forEach(p => { counts[p.seat] += p.offsets.length; });
  useEffect(() => {
    const layer = wallRef.current;
    if (!layer || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const before = previousRef.current;
    previousRef.current = { runtimeId, handNumber, revision, back: wall.back };
    const moves = packet ? [{seat:packet.seat, offsets:packet.offsets, delay:0}] : [];
    if (!opening && before?.runtimeId === runtimeId && before.handNumber === handNumber &&
        revision === before.revision + 1 && wall.back > before.back) {
      moves.push(...replacementFlights(wall.replacementSeats ?? [],before.back,wall.back,wall.total));
    }
    const bounds=layer.getBoundingClientRect();
    const tiles: HTMLElement[] = [];
    for (const move of moves) {
      const direction = (move.seat-viewer+4)%4;
      const [tx,ty] = [[.50,.79],[.78,.49],[.50,.19],[.22,.49]][direction];
      for (const offset of move.offsets) {
        const source = layer.querySelector<HTMLElement>(`[data-wall-offset="${offset - offset%2}"]`);
        if (!source) continue;
        const box = source.getBoundingClientRect();
        const tile = document.createElement("i");
        tile.className=styles.flight;
        tile.dataset.flight=String(offset);
        tile.setAttribute("aria-hidden", "true");
        tile.style.left=(box.x-bounds.x+box.width/2)+"px";
        tile.style.top=(box.y-bounds.y+box.height/2)+"px";
        layer.append(tile);
        if (packet) tiles.push(tile);
        else tile.style.opacity="0";
        const dx=bounds.width*tx-(box.x-bounds.x+box.width/2);
        const dy=bounds.height*ty-(box.y-bounds.y+box.height/2);
        const animation=tile.animate([
          {transform:"translate(-50%,-50%)",opacity:1},
          {transform:`translate(calc(-50% + ${dx}px),calc(-50% + ${dy}px))`,opacity:0},
        ], { duration:packet ? MAHJONG_PACKET_MS : MAHJONG_REPLACEMENT_FLIGHT_MS,delay:move.delay,easing:"ease-out",fill:"forwards" });
        if(!packet) animation.finished.then(()=>tile.remove(),()=>tile.remove());
      }
    }
    return () => tiles.forEach(tile=>tile.remove());
  }, [packet, opening, previousRef, runtimeId, handNumber, revision, viewer, wall.back, wall.total, wall.replacementSeats]);
  return <div ref={wallRef} className={styles.wall} data-opening={opening}
    data-front={opening ? consumed.size : wall.front} data-tail={opening ? 0 : wall.back}
    data-deal-counts={counts.join(",")} aria-label={hk ? "牌牆" : "Tile wall"}>
    {directions.map((_,seat) => {
      const direction = directions[(seat-viewer+4)%4];
      return <div key={seat} className={styles[direction]} data-wall-side={direction}>
        {Array.from({length:stacks},(_,index) => {
          const distance = wallOffset(physicalWallStackIndex(seat,direction,index,stacks),wall.start,wall.total);
          const height = [distance,distance+1].filter(n => opening
            ? !consumed.has(n) : n >= wall.front && n < wall.total - wall.back).length;
          return <span key={index} data-height={height} data-wall-offset={distance}
            data-break={!rolling && distance === 0} />;
        })}
      </div>;
    })}
    {opening && <div className={styles.dice} data-rolling={rolling}>
      <div className={styles.diceFaces} aria-hidden={rolling}>
        {wall.dice.map((value,i) => {
          const face = rolling ? 1 + (Math.floor(elapsed / 85) * (i + 1) + i) % 6 : value;
          return <span key={i} className={styles.die} data-face={face}>
            {pipPatterns[face-1].map(pip => <i key={pip} style={{gridArea: `${Math.floor(pip/3)+1} / ${pip%3+1}`}} />)}
          </span>;
        })}
      </div>
      <span>{rolling ? (hk ? "擲骰" : "Rolling dice") : (hk ? "骰仔" : "Dice") + " " + wall.dice.join(" + ")}</span>
    </div>}
  </div>;
}
