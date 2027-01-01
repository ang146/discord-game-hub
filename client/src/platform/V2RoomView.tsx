import { BlackjackTable } from "../games/blackjack/BlackjackTable";
import { blackjackDeckCounts, defaultBlackjackDeckCount, isBlackjackDeckCount, type BlackjackDeckCount, type BlackjackCommand, type BlackjackGameSnapshot } from "../../../shared/games/blackjack/types";
import { MahjongSettings } from "../games/mahjong/MahjongSettings";
import type { createMahjongSocketClient } from "./v2SocketClient";
import type { MahjongSnapshot } from "../../../shared/games/mahjong/v2Mahjong";
import { MahjongTable } from "../games/mahjong/MahjongTable";
import { V2Avatar } from "./V2Avatar";
import { AudioControls } from "./audio/AudioControls";
import { BOT_LEVELS, type BigTwoAction } from "../../../shared/games/big-two/v2BigTwo";
import { isBotLevel, type BotLevel } from "../../../shared/platform/types";
import { V2BigTwo } from "../games/big-two/V2BigTwo";
import { BigTwoViewport } from "../games/big-two/BigTwoViewport";
import type { OrientationClient } from "../games/big-two/bigTwoOrientation";
import { SpeakingUsers, useRoomVoice, type VoiceSource } from "./useVoiceState";
import { useState } from "react";
import type { ReactNode } from "react";
import type { V2RoomSnapshot } from "./types";
import { ScoreVisibilityPreference } from "./ScoreVisibilityPreference";
import { WaitingTotalScore } from "./WaitingTotalScore";
import { V2RoomPreview } from "./V2RoomPreview";
import { GameSelector, Modal, RadioGroup, RulesDialog } from "./GameDialogs";
import { CreditsDialog, CreditsLink } from "./CreditsDialog";
import { gameName } from "./gameName";
import { zhHK } from "../shared/i18n/messages";
import type { V2GameDefinitionSnapshot } from "./types";
import { useMessages } from "../shared/i18n/locale";
import { LanguageSelect } from "../shared/i18n/Language";
import { LegalLinks } from "../shared/LegalLinks";
import type { OpenExternalLink } from "../shared/policyLinks";
import styles from "./V2Platform.module.css";

type Props = Readonly<{
  games?: readonly V2GameDefinitionSnapshot[];
  onChangeGame?: (id:string)=>Promise<void>;
  sdk?: OrientationClient & VoiceSource;
  openExternalLink?: OpenExternalLink;
  userId: string;
  isBusy: boolean;
  onLeave: () => Promise<void>;
  onTakeSeat: (seatNumber?: number) => Promise<void>;
  onBecomeSpectator: () => Promise<void>;
  onSetReady: (ready: boolean) => Promise<void>;
  onSetSpectatorSharing: (enabled: boolean) => Promise<void>;
  onSetScoreVisibility?: (scorePublic: boolean) => Promise<{scorePublic:boolean}>;
  onTransferHost: (newHostUserId: string) => Promise<void>;
}> & ({
  blackjack: true;
  addingChips: boolean;
  onLeaveSeat: (seatNumber: number) => Promise<void>;
  onBlackjack: (command: BlackjackCommand) => Promise<void>;
  onSetBlackjackDeckCount: (deckCount: BlackjackDeckCount, sideBets?: boolean, insurance?: boolean) => Promise<void>;
  room: V2RoomSnapshot<BlackjackGameSnapshot>;
  mahjong?: never;
  mahjongClient?: never;
  onPlay?: never;
  onSetBotLevel?: never;
} | {
  blackjack?: false;
  onBlackjack?: never;
  onLeaveSeat?: never;
  onSetBlackjackDeckCount?: never;
  addingChips?: never;
  mahjong: true;
  mahjongClient: Pick<ReturnType<typeof createMahjongSocketClient>, "mahjong" | "updatePreGameConfig">;
  room: V2RoomSnapshot<MahjongSnapshot>;
  onPlay?: never;
  onSetBotLevel?: never;
} | {
  blackjack?: false;
  onBlackjack?: never;
  onLeaveSeat?: never;
  onSetBlackjackDeckCount?: never;
  addingChips?: never;
  mahjong?: false;
  mahjongClient?: never;
  room: V2RoomSnapshot;
  onPlay: (action: BigTwoAction) => Promise<void>;
  onSetBotLevel: (level: BotLevel) => Promise<void>;
});

export function V2RoomView(props: Props) {
  const voice = useRoomVoice(props.sdk);
  return (
    <SpeakingUsers.Provider value={voice.speakers}>
      <RoomContent key={props.userId + props.room.selectedGame.gameId} {...props} />
    </SpeakingUsers.Provider>
  );
}

function RoomContent({
  blackjack, onBlackjack, addingChips, onSetBlackjackDeckCount, onLeaveSeat,
  mahjong,
  mahjongClient,
  games, onChangeGame,
  sdk,
  openExternalLink,
  room,
  userId,
  isBusy,
  onPlay,
  onSetBotLevel,
  onLeave,
  onTakeSeat,
  onBecomeSpectator,
  onSetReady,
  onSetSpectatorSharing,
  onSetScoreVisibility,
  onTransferHost,
}: Props) {
  const t = useMessages();
  const title = gameName(room.selectedGame,t);
  const hk = t === zhHK;
  const [dialog,setDialog] = useState<"game"|"settings"|"rules"|"personal"|"credits"|null>(null);
  const [botLevel,setBotLevelDraft] = useState<BotLevel>("easy");
  const [deckCount,setDeckCountDraft] = useState<BlackjackDeckCount>(defaultBlackjackDeckCount);
  const [sideBets,setSideBetsDraft] = useState(true);
  const [insurance,setInsuranceDraft] = useState(true);
  const drawKey = "v2.mahjong.draw." + userId;
  const [autoDraw, setAutoDraw] = useState(() => {
    try { return !mahjong || localStorage.getItem(drawKey) !== "manual"; }
    catch { return true; }
  });
  const [bySuit, setBySuit] = useState(false);
  const [transferTarget, setTransferTarget] = useState("");
  const currentMember = room.members.find((member) => member.userId === userId);
  const isHost = room.hostUserId === userId;
  const seatedCount = room.seats.filter((seat) => seat.userId !== null).length;
  const availableSeat = room.seats.some((seat) => seat.userId === null);
  const otherMembers = room.members.filter((member) => member.userId !== userId);
  const hostName = room.members.find((member) => member.userId === room.hostUserId)?.displayName
    ?? room.hostUserId
    ?? t.noHost;

  let currentSeatActions: ReactNode = null;
  if (currentMember?.role === "SEATED_PLAYER") {
    currentSeatActions = (
      <>
        <button
          type="button"
          className={currentMember.ready ? styles.secondaryButton : styles.primaryButton}
          onClick={() => void onSetReady(!currentMember.ready)}
          disabled={isBusy || room.status !== "WAITING"}
        >
          {currentMember.ready ? t.unready : t.ready}
        </button>
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={() => void onBecomeSpectator()}
          disabled={isBusy || room.status !== "WAITING"}
        >
          {t.spectate}
        </button>
      </>
    );
  }

  const spectators = (
    <section className={styles.spectatorPanel} aria-label={t.spectators}>
      <div className={styles.sidePanelHeading}>
        <h3>{t.spectators}</h3>
        <span className={styles.countPill}>{room.spectators.length}</span>
      </div>
      {room.spectators.length === 0 ? (
        <p className={styles.mutedText}>{t.noSpectators}</p>
      ) : (
        <ul className={styles.spectatorList}>
          {room.spectators.map((member) => (
            <li key={member.userId}>
              <V2Avatar userId={member.userId} className={styles.spectatorAvatar} displayName={member.displayName} src={member.avatarUrl} />
              <span className={styles.spectatorName}>
                {member.displayName}{member.userId === userId ? ` · ${t.you}` : ""}{member.disconnected ? ` · ${t.offline}` : ""}
              </span>
              {room.status === "WAITING" && <WaitingTotalScore score={member.permanentScore}/>}
              {member.userId === userId && !room.game && (
                <button
                  type="button"
                  className={styles.primaryButton}
                  onClick={() => void onTakeSeat()}
                  disabled={isBusy || !availableSeat}
                >
                  {!availableSeat ? t.full : t.takeSeat}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <section className={blackjack || room.game ? styles.liveRoom : styles.roomView} aria-label={t.room(room.name)}>
      <header className={styles.roomHeading}>
        {blackjack ? (
          <div className={styles.blackjackHeading} data-blackjack-room-info={room.game ? "playing" : "waiting"}>
            <strong className={styles.blackjackRoomName} title={room.name}>{room.name}</strong>
            <div className={styles.blackjackRoomControls}>
              {room.game ? <span className={styles.blackjackRound} title={title + " · " + t.round(room.game.roundNumber)}>{title} · {t.round(room.game.roundNumber)}</span> :
                <button type="button" className={styles.secondaryButton}
                  disabled={isBusy || !isHost || !onChangeGame || room.status !== "WAITING"}
                  aria-label={title} onClick={() => setDialog("game")}>{title} ▾</button>}
              <button type="button" className={styles.secondaryButton + " " + styles.rulesButton}
                aria-label={hk?"遊戲規則":"Game rules"} onClick={()=>setDialog("rules")}><span aria-hidden="true">?</span></button>
            </div>
            {!room.game && room.status === "WAITING" && <button type="button" className={styles.secondaryButton}
              onClick={()=>{setDeckCountDraft(isBlackjackDeckCount(room.preGameConfiguration.deckCount)?room.preGameConfiguration.deckCount:defaultBlackjackDeckCount);setSideBetsDraft(room.preGameConfiguration.sideBets!==false);setInsuranceDraft(room.preGameConfiguration.insurance!==false);setDialog("settings");}}>
              {hk?"房間設定":"Room settings"}</button>}
          </div>
        ) : room.game ? (
          <div className={styles.gameHeading} data-mahjong={mahjong}>
            <div><strong>{mahjong ? title : t.game.toUpperCase()}</strong><span>{room.name}</span> · {t.round(mahjong ? room.game.handNumber : room.game.round)}</div>
          </div>
        ) : (
          <div className={styles.roomIdentity}>
            <h2>{room.name}</h2>
            <span className={styles.gameTag}>{room.selectedGame.gameId === "big-two" ? t.game : title}</span>
          </div>
        )}
        <div className={styles.roomHeaderActions}>
          <button
            type="button"
            className={styles.dangerButton}
            onClick={() => void onLeave()}
            disabled={isBusy}
          >
            {t.leave}
          </button>
          <button type="button" className={styles.secondaryButton + " " + styles.settingsTrigger} onClick={()=>setDialog("personal")}>{t.settings}</button>
        </div>
      </header>
      {dialog === "personal" && <Modal title={t.settings} variant="personal-settings" close={()=>setDialog(null)}>
        <div className={styles.personalSettings}>
              <h3>{hk?"個人設定":"Personal preferences"}</h3>
          <section className={styles.settingsSection} data-settings-section="general">
              <h4>{hk?"通用":"General"}</h4>
              {!blackjack && <label className={styles.sharing}>
                <input type="checkbox" checked={room.spectatorSharing ?? false} disabled={isBusy}
                  onChange={event => void onSetSpectatorSharing(event.target.checked)} />
                {t.sharing}
              </label>}
              {onSetScoreVisibility && <ScoreVisibilityPreference scorePublic={room.scorePublic ?? true}
                disabled={isBusy} onChange={onSetScoreVisibility}/>}
              <label className={styles.fieldLabel}>
                {t.language}
                <LanguageSelect />
              </label>
              <AudioControls />
          </section>
              {mahjong && <section className={styles.settingsSection} data-settings-section="game"><h4>{hk?"遊戲專屬設定":"Game-specific preferences"}: {t.mahjong}</h4>
                <RadioGroup title={t.autoDraw} value={autoDraw} options={[[true,hk?"自動":"Automatic"],[false,hk?"手動":"Manual"]]} onChange={auto=>{
                  setAutoDraw(auto); try {localStorage.setItem(drawKey,auto?"auto":"manual");} catch { /* Session only. */ }
                }}/>
              </section>}
          <section className={styles.settingsSection} data-settings-section="room">
              <h4>{hk?"房間資訊":"Room information"}</h4>
              {(blackjack || room.game) && spectators}
              <dl className={styles.roomDetails}>
                <div><dt>{t.host}</dt><dd>{hostName}</dd></div>
                <div><dt>{t.players}</dt><dd>{seatedCount} / {room.seats.length}</dd></div>
                <div><dt>{t.status}</dt><dd>{room.status === "WAITING" ? t.waiting : t.playing}</dd></div>
              </dl>
              {isHost && otherMembers.length > 0 && (
                <div className={styles.hostControls}>
                  <label className={styles.fieldLabel} htmlFor="v2-host-target">
                    {t.transfer}
                    <select
                      id="v2-host-target"
                      value={transferTarget}
                      onChange={(event) => setTransferTarget(event.target.value)}
                      disabled={isBusy || room.status !== "WAITING"}
                    >
                      <option value="">{t.chooseMember}</option>
                      {otherMembers.map((member) => (
                        <option value={member.userId} key={member.userId}>
                          {member.displayName} · {member.role === "SEATED_PLAYER" ? t.player : t.spectator}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    onClick={() => void onTransferHost(transferTarget)}
                    disabled={isBusy || !transferTarget || room.status !== "WAITING"}
                  >
                    {t.transferButton}
                  </button>
                </div>
              )}
              {isHost && otherMembers.length === 0 && (
                <p className={styles.menuNote}>{t.hostNote}</p>
              )}
          </section>
          <footer className={styles.settingsFooter} data-settings-section="links">
            <LegalLinks openExternalLink={openExternalLink}/>
            <CreditsLink open={()=>setDialog("credits")}/>
          </footer>
        </div>
      </Modal>}
      {dialog === "credits" && <CreditsDialog openExternalLink={openExternalLink} close={()=>setDialog("personal")}/>}
      {room.status === "WAITING" && dialog === "game" && <GameSelector games={games ?? [room.selectedGame]} selected={room.selectedGame.gameId}
        choose={id=>{if(id!==room.selectedGame.gameId) void onChangeGame?.(id);}} close={()=>setDialog(null)}/>}
      {dialog === "rules" && <RulesDialog mahjong={!!mahjong} blackjack={blackjack} close={()=>setDialog(null)}/>}
      {blackjack && room.status === "WAITING" && dialog === "settings" && <Modal title={hk?"房間設定":"Room settings"} close={()=>setDialog(null)}>
        <form onSubmit={async event=>{
          event.preventDefault();
          if(!isHost || isBusy || room.status!=="WAITING")return;
          await onSetBlackjackDeckCount(deckCount,sideBets,insurance);setDialog(null);
        }}>
          <RadioGroup title={hk?"啤牌副數":"Number of decks"} value={deckCount}
            options={blackjackDeckCounts.map(count=>[count,hk?count+" 副":count+" decks"] as const)}
            onChange={setDeckCountDraft} disabled={!isHost || isBusy}/>
          <label style={{display:"flex",alignItems:"center",gap:8,margin:"10px 0"}}>
            <input type="checkbox" checked={sideBets} onChange={e=>setSideBetsDraft(e.target.checked)} disabled={!isHost||isBusy}/>
            {hk?"開啟額外下注 (Side Bets)":"Enable Side Bets"}
          </label>
          <label style={{display:"flex",alignItems:"center",gap:8,margin:"10px 0"}}>
            <input type="checkbox" name="insurance" checked={insurance} onChange={e=>setInsuranceDraft(e.target.checked)} disabled={!isHost||isBusy}/>
            {hk?"開啟保險 (Insurance / Even Money)":"Enable Insurance / Even Money"}
          </label>
          <div className={styles.modalActions}><button type="button" className={styles.secondaryButton} onClick={()=>setDialog(null)}>{hk?"取消":"Cancel"}</button>
            {isHost && <button type="submit" className={styles.primaryButton} disabled={isBusy}>{hk?"儲存設定":"Save settings"}</button>}</div>
        </form>
      </Modal>}
      {!blackjack && dialog === "settings" && <Modal title={hk?"房間設定":"Room settings"} close={()=>setDialog(null)}>
        {mahjong ? <MahjongSettings config={room.preGameConfiguration}
          disabled={!isHost || room.status !== "WAITING" || isBusy} save={value=>mahjongClient.updatePreGameConfig(room.roomId,value)}
          cancel={()=>setDialog(null)}/> : <form onSubmit={async event=>{
            event.preventDefault(); if(!isHost || isBusy || room.status!=="WAITING") return;
            await onSetBotLevel(botLevel); setDialog(null);
          }}>
          <RadioGroup title={t.difficulty} value={botLevel} options={BOT_LEVELS.map(level=>[level,t.levels[level]] as const)}
            onChange={setBotLevelDraft} disabled={!isHost || isBusy || room.status!=="WAITING"}/>
          <div className={styles.modalActions}><button type="button" className={styles.secondaryButton} onClick={()=>setDialog(null)}>{hk?"取消":"Cancel"}</button>
            {isHost && room.status==="WAITING" && <button className={styles.primaryButton} disabled={isBusy}>{hk?"儲存設定":"Save settings"}</button>}</div>
        </form>}
      </Modal>}

      {blackjack ? (
        <BlackjackTable room={room} game={room.game} userId={userId} busy={isBusy} addingChips={addingChips}
          onTakeSeat={onTakeSeat} onLeaveSeat={onLeaveSeat} onSpectate={onBecomeSpectator} onReady={onSetReady}
          onBet={(seat, action) => onBlackjack({ kind: "bet", seat, action })}
          onAct={(seat, turnId, action) => onBlackjack({ kind: "act", seat, turnId, action })}
          onInsurance={(seat, action) => onBlackjack({ kind: "insurance", seat, action })} />
      ) : mahjong && room.game ? <MahjongTable autoDraw={autoDraw} room={{...room,game:room.game}} userId={userId} busy={isBusy}
        send={mahjongClient.mahjong} /> : !mahjong && room.game ? (
        <BigTwoViewport sdk={sdk}>
          <V2BigTwo key={[room.game.runtimeId, room.game.round, userId, currentMember?.role, room.game.hand.length].join(":")}
            room={room} game={room.game}
            userId={userId} busy={isBusy} onPlay={onPlay} onSpectate={onBecomeSpectator}
            onTakeSeat={onTakeSeat} bySuit={bySuit} onToggleSort={() => setBySuit(value => !value)} />
        </BigTwoViewport>
      ) : (
        <div className={styles.roomWorkspace}>
          <div className={styles.tableArea}>
            <div className={styles.roomMode}>
              <div className={styles.modeRow}><span>{hk?"遊戲模式":"Game Mode"}:</span>
              <button type="button" className={styles.secondaryButton} disabled={isBusy || !isHost || !onChangeGame || room.status !== "WAITING"}
                onClick={()=>setDialog("game")}>{title}</button>
              <button type="button" className={styles.secondaryButton + " " + styles.rulesButton} aria-label={hk?"遊戲規則":"Game rules"} onClick={()=>setDialog("rules")}>?</button></div>
              <button type="button" className={styles.secondaryButton} onClick={()=>{setBotLevelDraft(isBotLevel(room.preGameConfiguration.botLevel)?room.preGameConfiguration.botLevel:"easy");setDialog("settings");}}>
                {hk?"房間設定":"Room settings"}</button>
            </div>
            {mahjong || room.selectedGame.gameId === "big-two" ? (
              <V2RoomPreview
                title={mahjong ? title : undefined}
                room={room}
                currentUserId={userId}
                currentSeatActions={currentSeatActions}
                onChooseSeat={room.status === "WAITING" && currentMember
                  ? onTakeSeat : undefined}
                isBusy={isBusy}
              />
            ) : (
              <div className={styles.unsupportedPreview}>
                {t.previewUnavailable(room.selectedGame.displayName)}
              </div>
            )}
          </div>

          <aside className={styles.roomSidePanel}>
            {spectators}

            {!currentMember && (
              <p className={styles.mutedText}>{t.missingMember}</p>
            )}
          </aside>
        </div>
      )}
    </section>
  );
}
