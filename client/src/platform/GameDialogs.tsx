import { useEffect, useRef, type ReactNode } from "react";
import { useMessages } from "../shared/i18n/locale";
import { zhHK } from "../shared/i18n/messages";
import type { V2GameDefinitionSnapshot } from "./types";
import { gameName } from "./gameName";
import styles from "./V2Platform.module.css";
import bigTwoArtwork from "./assets/game-bigtwo.jpg";
import mahjongArtwork from "./assets/game-mahjong.jpg";
import blackjackArtwork from "./assets/game-blackjack.jpg";

export function Modal({ title, close, children, variant }: { title: string; close: () => void; children: ReactNode; variant?: "game-selector" }) {
  const ref = useRef<HTMLDialogElement>(null);
  const backdropDown = useRef(false);
  function outside(event: {currentTarget:HTMLDialogElement;target:EventTarget;clientX:number;clientY:number}) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return event.target === event.currentTarget &&
      (event.clientX < bounds.left || event.clientX > bounds.right ||
       event.clientY < bounds.top || event.clientY > bounds.bottom);
  }
  const hk = useMessages() === zhHK;
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className={styles.modal + (variant === "game-selector" ? " " + styles.gameSelectorModal : "")} aria-label={title}
    onCancel={event => { event.preventDefault(); close(); }}
    onPointerDown={event=>{backdropDown.current=outside(event);}}
    onClick={event=>{if(backdropDown.current && outside(event)) close(); backdropDown.current=false;}}>
    <header><h2>{title}</h2><button type="button" className={styles.secondaryButton} aria-label={hk?"關閉":"Close"} onClick={close}>×</button></header>
    {children}
  </dialog>;
}

type GameCategory = "cards" | "casino" | "other";

function gameCategory(gameId: string): GameCategory {
  if (gameId === "big-two" || gameId === "mahjong") return "cards";
  if (gameId === "blackjack" || gameId === "poker" || gameId === "baccarat") return "casino";
  return "other";
}

// Only known games have artwork; unregistered/future games retain a fixed placeholder.
const gameArtwork: Readonly<Record<string, string | undefined>> = {
  "big-two": bigTwoArtwork,
  mahjong: mahjongArtwork,
  blackjack: blackjackArtwork,
};

export function GameSelector({ games, selected, choose, close }: {
  games: readonly V2GameDefinitionSnapshot[]; selected?: string; choose: (id:string)=>void; close:()=>void;
}) {
  const t = useMessages(), hk = t === zhHK;
  const sections: readonly { id: GameCategory; title: string }[] = [
    { id: "cards", title: hk ? "牌類遊戲" : "Card & tile games" },
    { id: "casino", title: hk ? "賭場類遊戲" : "Casino games" },
    { id: "other", title: hk ? "其他遊戲" : "Other games" },
  ];
  return <Modal title={hk ? "選擇遊戲" : "Choose game"} close={close} variant="game-selector">
    <div className={styles.gameSelectorScroll}>
      {sections.map(({ id, title }) => {
        const options = games.filter(game => gameCategory(game.gameId) === id);
        if (!options.length) return null;
        return <section key={id} aria-label={title} data-category={id} className={styles.gameCategory}>
          <h3>{title}</h3>
          <div className={styles.gameOptions}>
            {options.map(game => <button key={game.gameId} type="button" className={styles.gameOption}
              aria-pressed={selected === game.gameId} onClick={() => { choose(game.gameId); close(); }}>
              <span className={styles.gameOptionArtwork} aria-hidden="true">{gameArtwork[game.gameId] ?
                <img src={gameArtwork[game.gameId]} data-game-artwork={game.gameId} alt="" /> : "?"}</span>
              <span className={styles.gameOptionLabel}>{gameName(game,t)}</span>
            </button>)}
          </div>
        </section>;
      })}
    </div>
  </Modal>;
}

export function RadioGroup<T extends string | number | boolean>({ title, value, options, onChange, disabled }: {
  title:string; value:T; options: readonly (readonly [T,string])[]; onChange:(value:T)=>void; disabled?:boolean;
}) {
  return <fieldset className={styles.radioGroup} disabled={disabled}><legend>{title}</legend>
    <div>{options.map(([option,label])=><label key={String(option)} data-selected={value===option}>
      <input type="radio" name={title} checked={value===option} onChange={()=>onChange(option)} />{label}
    </label>)}</div></fieldset>;
}

export function RulesDialog({ mahjong, close }: { mahjong:boolean; close:()=>void }) {
  const t = useMessages(), hk = t === zhHK;
  const rows = [
    ["1","平糊、門前清、自摸、中發白、門風、圈風、搶槓、槓上自摸、河底撈魚、海底撈月、無花、正花","All chows, concealed hand, self draw, dragon/wind pung or kong, rob kong, kong draw bonus, last tile, no flowers, matching flower"],
    ["2","一台花","Complete flower set"],["3","對對糊、混一色、七花糊","All pungs, half flush, seven flowers"],
    ["4","花么九、七對子","Mixed terminals, seven distinct pairs"],["5","小三元","Little dragons"],["6","小四喜","Little winds"],
    ["7","清一色","Full flush"],["8","大三元、坎坎糊、槓上槓自摸、八大花糊","Big dragons, concealed pungs, double kong draw, eight flowers"],
    ["10","字一色、清么九、九子連環","All honours, pure terminals, nine gates"],
    ["13","天糊、地糊、人糊、大四喜、十八羅漢、十三么","Heavenly/earthly/human win, big winds, four kongs, thirteen orphans"],
  ];
  return <Modal title={(mahjong?t.mahjong:t.game)+(hk?"規則":" rules")} close={close}>
    {mahjong ? <><p>{hk?"四人遊戲，摸牌、打牌，可上、碰、槓、食糊。一般糊牌為四組加一對；截糊按座位順序，過水同一隻牌限制，流局過莊。":"Four players draw and discard, claiming chow, pung, kong or win. A standard win has four sets and a pair. Discard wins follow seat order; passed wins restrict the same tile; a draw passes the dealer."}</p>
      <h3>{hk?"番表":"Fan table"}</h3><dl className={styles.ruleRows}>{rows.map(([fan,h,e])=><div key={fan}><dt>{fan}</dt><dd>{hk?h:e}</dd></div>)}</dl>
      <p>{hk?"一台花已包括同組靚花，七對子必須七款不同牌。按房間起糊及爆棚設定結算。":"A complete flower set includes its matching flower. Seven pairs must be distinct. The room minimum and fan cap apply."}</p></>
    : <><p>{hk?"每人十三張牌，3 最細、2 最大。第一手必須包括方塊 3，之後出相同張數更大嘅牌組，或跳過。所有其他玩家跳過後可自由出牌。先出完手牌者勝。":"Each player has thirteen cards, ranked 3 low to 2 high. The first play must include the three of diamonds. Beat the previous play with the same number of cards or pass. If everyone else passes, lead any legal combination. First player out wins."}</p>
      <p>{hk?"可出單張、一對、三條、五張牌組（順子、同花、葫蘆、四條加一張、同花順）。":"Play singles, pairs, triples or five-card hands (straight, flush, full house, four of a kind plus one, straight flush)."}</p></>}
  </Modal>;
}
