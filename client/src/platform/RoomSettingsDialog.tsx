import { useState } from "react";
import { BOT_LEVELS } from "../../../shared/games/big-two/v2BigTwo";
import { isBotLevel } from "../../../shared/platform/types";
import { blackjackDeckCounts, defaultBlackjackDeckCount, isBlackjackDeckCount } from "../../../shared/games/blackjack/types";
import { MahjongConfigFields } from "../games/mahjong/MahjongSettings";
import { normalizeMahjongConfiguration } from "../games/mahjong/mahjongRoomConfig";
import { useMessages } from "../shared/i18n/locale";
import { zhHK } from "../shared/i18n/messages";
import { GameSelector, Modal, RadioGroup } from "./GameDialogs";
import { gameName } from "./gameName";
import type { V2GameDefinitionSnapshot, V2JsonValue } from "./types";
import styles from "./V2Platform.module.css";

export type RoomConfiguration = Record<string,V2JsonValue>;
function normalizeConfiguration(game:V2GameDefinitionSnapshot, configuration?:Readonly<Record<string,unknown>>):RoomConfiguration {
  const source=configuration??game.defaultConfiguration??{};
  if(game.gameId==="mahjong")return normalizeMahjongConfiguration(source);
  if(game.gameId==="blackjack")return {deckCount:isBlackjackDeckCount(source.deckCount)?source.deckCount:defaultBlackjackDeckCount,sideBets:source.sideBets!==false,insurance:source.insurance!==false};
  if(game.gameId==="big-two")return {botLevel:isBotLevel(source.botLevel)?source.botLevel:"easy"};
  return {...game.defaultConfiguration};
}

export function RoomSettingsDialog({games,initialGame,initialConfiguration,initialName,disabled,canSelectGame=true,busy,save,close}:{
  games:readonly V2GameDefinitionSnapshot[];
  initialGame:V2GameDefinitionSnapshot;
  initialConfiguration?:Readonly<Record<string,unknown>>;
  /** Supplied only for creation; existing rooms cannot be renamed here. */
  initialName?:string;
  disabled?:boolean;
  canSelectGame?:boolean;
  busy:boolean;
  save:(gameId:string,configuration:RoomConfiguration,name:string)=>Promise<boolean|void>|boolean|void;
  close:()=>void;
}) {
  const t=useMessages(), hk=t===zhHK, creating=initialName!==undefined;
  const [gameId,setGameId]=useState(initialGame.gameId);
  const [name,setName]=useState(initialName??"");
  const [drafts,setDrafts]=useState<Record<string,RoomConfiguration>>(()=>({[initialGame.gameId]:normalizeConfiguration(initialGame,initialConfiguration)}));
  const [picking,setPicking]=useState(false),[pending,setPending]=useState(false),[failed,setFailed]=useState(false);
  const selected=games.find(game=>game.gameId===gameId)??initialGame;
  const config=drafts[gameId]??normalizeConfiguration(selected);
  const locked=!!disabled||busy||pending;
  const change=(value:RoomConfiguration)=>setDrafts(old=>({...old,[gameId]:value}));
  const cancel=()=>{if(!pending)close();};
  if(picking)return <GameSelector games={games} selected={gameId} choose={id=>{
    if(locked)return;
    const game=games.find(g=>g.gameId===id);if(!game)return;
    setDrafts(old=>old[id]?old:{...old,[id]:normalizeConfiguration(game)});
    setGameId(id);
  }} close={()=>setPicking(false)}/>;
  return <Modal variant="room-settings" title={creating?t.create:hk?"房間設定":"Room settings"} close={cancel}>
    <form className={styles.roomConfigForm} onSubmit={async event=>{
      event.preventDefault();if(locked||(creating&&!name.trim()))return;
      setPending(true);setFailed(false);
      try {if(await save(gameId,config,name.trim())===false)setFailed(true);else close();}
      catch {setFailed(true);} finally {setPending(false);}
    }}>
      <div className={styles.roomConfigScroll}>
        {creating&&<label className={styles.fieldLabel+" "+styles.roomConfigName} htmlFor="v2-room-name">{t.roomName}
          <input id="v2-room-name" value={name} onChange={e=>setName(e.target.value)} maxLength={48} placeholder={t.placeholder} disabled={locked} required/>
        </label>}
        <div className={styles.currentGameRow}><span>{hk?"目前遊戲":"Current game"}:</span>
          <button type="button" data-room-game-picker disabled={locked||!canSelectGame||!games.length} className={styles.secondaryButton} onClick={()=>setPicking(true)}>{gameName(selected,t)} <span aria-hidden="true">▾</span></button>
        </div>
        <div className={styles.roomSpecificConfig} data-draft-game={gameId}>
          {gameId==="mahjong"?<MahjongConfigFields config={config} change={change} disabled={locked}/>:gameId==="blackjack"?<>
            <RadioGroup title={hk?"副牌數量":"Number of decks"} value={isBlackjackDeckCount(config.deckCount)?config.deckCount:defaultBlackjackDeckCount}
              options={blackjackDeckCounts.map(count=>[count,hk?count+" 副":count+" decks"] as const)} onChange={deckCount=>change({...config,deckCount})} disabled={locked}/>
            <label className={styles.roomConfigCheck}><input type="checkbox" checked={config.sideBets!==false} onChange={e=>change({...config,sideBets:e.target.checked})} disabled={locked}/>{hk?"開啟額外下注 (Side Bets)":"Enable Side Bets"}</label>
            <label className={styles.roomConfigCheck}><input type="checkbox" name="insurance" checked={config.insurance!==false} onChange={e=>change({...config,insurance:e.target.checked})} disabled={locked}/>{hk?"開啟保險 / 即時一賠一":"Enable Insurance / Even Money"}</label>
          </>:gameId==="big-two"?<RadioGroup title={t.difficulty} value={isBotLevel(config.botLevel)?config.botLevel:"easy"} options={BOT_LEVELS.map(level=>[level,t.levels[level]] as const)} onChange={botLevel=>change({...config,botLevel})} disabled={locked}/>:null}
          {failed&&<p role="alert">{hk?"未能儲存設定":"Could not save settings"}</p>}
        </div>
      </div>
      <div className={styles.modalActions+" "+styles.roomConfigActions}><button type="button" className={styles.secondaryButton} onClick={cancel} disabled={pending}>{disabled?(hk?"關閉":"Close"):(hk?"取消":"Cancel")}</button>
        {!disabled&&<button type="submit" className={styles.primaryButton} disabled={locked||(creating&&!name.trim())}>{creating?t.create:hk?"儲存設定":"Save settings"}</button>}
      </div>
    </form>
  </Modal>;
}
