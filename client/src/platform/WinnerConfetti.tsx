import type { CSSProperties, ReactNode } from "react";
import styles from "./WinnerConfetti.module.css";

export type WinnerDirection = "bottom" | "right" | "top" | "left";
export function WinnerConfetti({children,active,direction,celebrationKey}: {
  children: ReactNode; active: boolean; direction: WinnerDirection; celebrationKey: number | string;
}) {
  return <div className={styles.anchor} data-winner-direction={direction}>
    {children}
    {active && <span key={celebrationKey} className={styles.confetti} data-confetti aria-hidden="true">
      {Array.from({length:32}, (_, i) => <i key={i} data-particle={i%5===0?"star":i%3===0?"dot":"strip"} style={{
                  "--burst-spread": (-68 + (i*47)%137) + "deg",
                  "--burst-distance": .48 + ((i*29)%53)/100,
                  "--burst-delay": ((i*13)%12)*12 + "ms",
                  "--burst-spin": (i%2===0?1:-1)*(130+i*11) + "deg",
                  color: ["#ffd166","#ff7499","#8cf3cc","#fff1cd","#75b6ff","#e3a2ff"][i%6],
                } as CSSProperties}/>)}
    </span>}
  </div>;
}
