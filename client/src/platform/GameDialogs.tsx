import { useEffect, useRef, type ReactNode } from "react";
import { useMessages } from "../shared/i18n/locale";
import { zhHK } from "../shared/i18n/messages";
import type { V2GameDefinitionSnapshot } from "./types";
import { gameName } from "./gameName";
import styles from "./V2Platform.module.css";
import bigTwoArtwork from "./assets/game-bigtwo.jpg";
import mahjongArtwork from "./assets/game-mahjong.jpg";
import blackjackArtwork from "./assets/game-blackjack.jpg";

export function Modal({ title, close, children, variant }: { title: string; close: () => void; children: ReactNode; variant?: "game-selector" | "personal-settings" | "room-settings" }) {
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
  return <dialog ref={ref} className={styles.modal + (variant === "game-selector" ? " " + styles.gameSelectorModal : variant === "personal-settings" ? " " + styles.personalSettingsModal : variant === "room-settings" ? " " + styles.roomConfigModal : "")} aria-label={title}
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

function SideBetPayoutTable({ hk, title, description, rows }: {
  hk: boolean; title: string; description: string; rows: ReadonlyArray<readonly [string, string, number]>;
}) {
  return <section className={styles.sideBetPayout}>
    <h4>{title}</h4>
    <p>{description}</p>
    <table aria-label={title} className={styles.sideBetPayoutTable}>
      <thead><tr><th scope="col">{hk?"組合":"Combination"}</th><th scope="col">{hk?"賠率":"Payout"}</th></tr></thead>
      <tbody>{rows.map(([chinese, english, ratio])=><tr key={english}><th scope="row">{hk?chinese:english}</th><td>{ratio}:1</td></tr>)}</tbody>
    </table>
  </section>;
}

export function RulesDialog({ mahjong, blackjack = false, close }: { mahjong:boolean; blackjack?:boolean; close:()=>void }) {
  const t = useMessages(), hk = t === zhHK;
  if (blackjack) return <Modal title={hk?"Blackjack 遊戲規則":"Blackjack rules"} close={close}>
    <p>{hk?"目標係令手牌點數接近 21 而唔超過 21，並高過莊家。2–10 按牌面計，J、Q、K 為 10，A 為 1 或 11。所有分數只屬虛擬積分。":"Get closer to 21 than the dealer without going over. Cards 2–10 count at face value, J/Q/K count as 10, and A as 1 or 11. All points are virtual."}</p>
    <h3>{hk?"入座及下注":"Seats and betting"}</h3>
    <p>{hk?"可以同時坐多個座位。選擇 1、2、5、10 或 50 籌碼，再點擊各座位嘅下注區。主注最多 500 分，每項額外注碼最多 50 分，額外下注必須有主注。第一個下注開始 8 秒倒數。":"You can occupy multiple seats. Select a 1, 2, 5, 10 or 50 chip, then tap a seat's betting zone. Main bet maximum 500 points, each side bet maximum 50; side bets require a main bet. The first wager starts an eight-second countdown."}</p>
    <dl className={styles.ruleRows+" "+styles.blackjackRuleRows}>
      <div><dt>↶ {hk?"復原":"Undo"}</dt><dd>{hk?"復原該座位上一次下注操作，包括額外下注。":"Undo the last betting action for this seat, including side bets."}</dd></div>
      <div><dt>✕ {hk?"清除":"Clear"}</dt><dd>{hk?"清除該座位所有下注。":"Clear every wager on this seat."}</dd></div>
      <div><dt>↻ {hk?"重複下注":"Rebet"}</dt><dd>{hk?"無下注時，重複同一玩家同一座位上一局嘅原始下注（包括額外下注）。":"When empty, repeat the preceding round's initial wagers for the same player and seat, including side bets."}</dd></div>
      <div><dt>×2 {hk?"加倍":"Double"}</dt><dd>{hk?"將該座位所有下注加倍；超出任何上限就唔可以加倍。":"Double all wagers for this seat, provided none exceeds its limit."}</dd></div>
      <div><dt>✕ {hk?"離座":"Leave seat"}</dt><dd>{hk?"下注區上方嘅掣會離開該座位並清除未鎖定注碼。":"The button above the betting zone leaves that seat and clears its unlocked wagers."}</dd></div>
    </dl>
    <h3>{hk?"牌局及賠率":"Playing and payouts"}</h3>
    <p>{hk?"由右至左派牌及行動。Hit 摸牌；Stand 停牌；Double 加倍主注後只摸一張；Split 將兩張同點數牌分成兩手，只可分一次，分 A 每手只摸一張。每次行動限 15 秒，超時自動 Stand。":"Cards and turns proceed right to left. Hit draws a card; Stand ends your hand; Double doubles the main wager and draws exactly one card; Split separates two equal-value cards into two hands once, with one further card per split Ace. Each turn has 15 seconds before automatic Stand."}</p>
    <p>{hk?"莊家 16 或以下摸牌，任何 17 停牌。兩張牌 21 為 Blackjack，淨賠 3:2；普通勝出 1:1；同點數退回原注；超過 21 即輸。分牌後嘅 21 唔算 Blackjack。":"The dealer hits below 17 and stands on all 17s. A natural Blackjack pays 3:2 net; a normal win pays 1:1; a push returns the stake; going over 21 loses. A split 21 is not a natural Blackjack."}</p>
    <h3>{hk?"保險 / 即時一賠一":"Insurance / Even Money"}</h3>
    <p>{hk?"房間設定預設開啟保險；關閉時會跳過保險同即時一賠一，莊家仍然會檢查 Blackjack。開啟時，莊家明牌為 A，每個有主注嘅座位有 8 秒獨立選擇。保險為原主注一半，莊家 Blackjack 賠 2:1，否則輸。自己有 Blackjack 可以揀即時一賠一，保證淨贏原主注 1:1。無選擇即拒絕。":"Insurance is enabled by default in room settings. Disabling it skips Insurance and Even Money, but the dealer still checks for Blackjack. When enabled and the dealer shows an Ace, each wagering seat has eight seconds to choose. Insurance costs half the initial main bet and pays 2:1 if the dealer has a natural, otherwise it loses. A player natural may instead choose Even Money for a guaranteed 1:1 net win. No response declines."}</p>
    <h3>{hk?"額外下注":"Side bets"}</h3>
    <SideBetPayoutTable hk={hk} title="PP" description={hk?"玩家首兩張牌成對":"Player's first two cards form a pair"} rows={[
      ["同點數同花色", "Same rank and suit", 25],
      ["同點數同色不同花", "Same rank and colour, different suits", 12],
      ["同點數不同色", "Same rank, different colours", 6],
    ]}/>
    <SideBetPayoutTable hk={hk} title="21+3" description={hk?"玩家首兩張牌加莊家明牌":"Player's first two cards plus dealer upcard"} rows={[
      ["同花三條", "Suited triple", 100],
      ["同花順", "Straight flush", 40],
      ["三條", "Three of a kind", 30],
      ["順子", "Straight", 10],
      ["同花", "Flush", 5],
    ]}/>
    <SideBetPayoutTable hk={hk} title="Buster" description={hk?"莊家爆牌":"Dealer busts"} rows={[
      ["8 張或以上", "8 or more cards", 250],
      ["7 張", "7 cards", 50],
      ["6 張", "6 cards", 18],
      ["5 張", "5 cards", 4],
      ["3–4 張", "3 or 4 cards", 2],
    ]}/>
  </Modal>;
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
