import { useEffect, useId, useRef, useState } from "react";
import styles from "./V2Platform.module.css";

export function HelpTooltip({ label, text }: { label: string; text: string }) {
  const id = useId();
  const wrapper = useRef<HTMLSpanElement>(null);
  const [pinned, setPinned] = useState(false);

  useEffect(() => {
    if (!pinned) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !wrapper.current?.contains(event.target)) setPinned(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [pinned]);

  return <span ref={wrapper} className={styles.helpTooltipAnchor} data-open={pinned}>
    <button type="button" className={styles.helpTooltipButton} aria-label={label} aria-describedby={id}
      onClick={()=>setPinned(value=>!value)} onBlur={()=>setPinned(false)}
      onKeyDown={event=>{
        if(event.key==="Escape") {
          event.preventDefault();
          event.stopPropagation();
          setPinned(false);
          event.currentTarget.blur();
        }
      }}>?</button>
    <span className={styles.helpTooltip} id={id} role="tooltip">{text}</span>
  </span>;
}
