import { useState } from "react";
import type { LobbyPerson } from "../../../shared/platform/v2SocketEvents";
import { V2Avatar } from "./V2Avatar";
import { AudioControls } from "./audio/AudioControls";
import { Modal } from "./GameDialogs";
import { CreditsDialog, CreditsLink } from "./CreditsDialog";
import { gameName } from "./gameName";
import { zhHK } from "../shared/i18n/messages";
import type { V2GameDefinitionSnapshot, V2LobbySnapshot } from "./types";
import { isCreateRoomEnabled } from "./platformState";
import type { AccountScore, V2ConnectionState } from "./v2SocketClient";
import { useMessages } from "../shared/i18n/locale";
import { LanguageSelect } from "../shared/i18n/Language";
import { LegalLinks } from "../shared/LegalLinks";
import type { OpenExternalLink } from "../shared/policyLinks";
import styles from "./V2Platform.module.css";
import { WaitingTotalScore } from "./WaitingTotalScore";
import { LobbyScoreSettings } from "./LobbyScoreSettings";
import { RoomSettingsDialog, type RoomConfiguration } from "./RoomSettingsDialog";

type Props = Readonly<{
  games?: readonly V2GameDefinitionSnapshot[];
  gameId?: string;
  onGameChange?: (id:string)=>void;
  people?: LobbyPerson[];
  lobby: V2LobbySnapshot | null;
  connectionState: V2ConnectionState;
  hasError: boolean;
  isBusy: boolean;
  roomName: string;
  onRoomNameChange?: (value: string) => void;
  onCreateRoom: (name:string,gameId:string,configuration:RoomConfiguration) => Promise<boolean|void>|boolean|void;
  onResetSpectatorSharing?: () => Promise<boolean>;
  accountScore?: AccountScore | null;
  getScore?: () => Promise<AccountScore>;
  onSetScoreVisibility?: (scorePublic: boolean) => Promise<{scorePublic:boolean}>;
  onResetScore?: () => Promise<AccountScore>;
  openExternalLink?: OpenExternalLink;
  onJoin: (roomId: string) => Promise<void>;
  onSpectate: (roomId: string) => Promise<void>;
}>;

export function V2LobbyView({
  gameId, games,
  people = [],
  lobby,
  connectionState,
  hasError,
  isBusy,
  roomName,
  onCreateRoom,
  onResetSpectatorSharing,
  accountScore,
  getScore,
  onSetScoreVisibility,
  onResetScore,
  openExternalLink,
  onJoin,
  onSpectate,
}: Props) {
  const t = useMessages();
  const [creating,setCreating] = useState(false);
  const [settings,setSettings] = useState(false);
  const [credits,setCredits] = useState(false);
  const [sharingReset,setSharingReset] = useState(false);
  const selected = games?.find(game=>game.gameId===gameId) ?? games?.[0] ??
    {gameId:"big-two",displayName:"Big Two",minHumanPlayers:1,maxPlayers:4};


  return (
    <section className={styles.lobbyLayout} aria-label={t.lobby}>
      <div className={styles.lobbyIntro}>
        <div>
          <p className={styles.eyebrow}>{t.guild}</p>
          <h2>{t.findTable}</h2>
          <p>{t.intro}</p>
        </div>
        <div className={styles.lobbyControls}>
          {accountScore && <WaitingTotalScore score={accountScore.score}/>}
          <span className={styles.statusPill} role="status">
            {connectionState === "READY" ? t.live : connectionState === "CONNECTING" ? t.connecting : t.offline}
          </span>
          <button type="button" className={styles.secondaryButton} onClick={()=>{setSharingReset(false);setSettings(true);}}>{t.settings}</button>
        </div>
      </div>

      {settings && <Modal title={t.settings} variant="personal-settings" close={()=>setSettings(false)}>
        <div className={styles.personalSettings}>
          <h3>{t===zhHK?"個人設定":"Personal preferences"}</h3>
          <section className={styles.settingsSection} data-settings-section="general">
          <h4>{t===zhHK?"通用":"General"}</h4>
          <label className={styles.fieldLabel}>{t.language}<LanguageSelect/></label>
          <AudioControls/>
          {onResetSpectatorSharing && <div className={styles.fieldLabel}>
            <button type="button" className={styles.secondaryButton}
              disabled={isBusy || connectionState !== "READY"}
              onClick={async () => setSharingReset(await onResetSpectatorSharing())}>
              {t===zhHK?"刪除旁觀手牌分享設定":"Delete saved hand-sharing preference"}
            </button>
            {sharingReset && <span role="status">
              {t===zhHK?"已刪除分享設定，手牌將保持私密。":"Preference deleted. Your concealed hand stays private."}
            </span>}
          </div>}
          </section>
          {getScore && onResetScore && <section className={styles.settingsSection} data-settings-section="score"><LobbyScoreSettings getScore={getScore} resetScore={onResetScore}
            liveAccount={accountScore} setScoreVisibility={onSetScoreVisibility}
            disabled={isBusy || connectionState !== "READY"}/></section>}
          <footer className={styles.settingsFooter} data-settings-section="links">
            <LegalLinks openExternalLink={openExternalLink}/>
            <CreditsLink open={()=>{setSettings(false);setCredits(true);}}/>
          </footer>
        </div>
      </Modal>}
      {credits && <CreditsDialog openExternalLink={openExternalLink} close={()=>{setCredits(false);setSettings(true);}}/>}
      {people.length > 1 && (
        <div className={styles.lobbyPeople}>
          {people.map(person => (
            <V2Avatar key={person.userId} userId={person.userId} displayName={person.displayName}
              src={person.avatarUrl} className={styles.spectatorAvatar} />
          ))}
        </div>
      )}
      {creating && <RoomSettingsDialog games={games?.length?games:[selected]} initialGame={selected} initialName={roomName}
        busy={isBusy||connectionState!=="READY"} save={(id,configuration,name)=>onCreateRoom(name,id,configuration)} close={()=>setCreating(false)}/>}
      <div className={styles.roomListSection}>
        <div className={styles.sectionHeading}>
          <div>
            <p className={styles.eyebrow}>{t.openTables}</p>
            <div className={styles.roomListHeading}><h3>{t.rooms}</h3>{lobby && <span className={styles.countPill}>{lobby.rooms.length}</span>}</div>
          </div>
          <button className={styles.primaryButton} type="button" data-create-room
            disabled={!isCreateRoomEnabled(connectionState,isBusy,roomName)} onClick={()=>setCreating(true)}>{t.create}</button>
        </div>

        {lobby === null && hasError ? (
          <div className={styles.emptyState}>
            <span className={styles.emptyIcon}>!</span>
            <h4>{t.unavailable}</h4>
            <p>{t.retryLobby}</p>
          </div>
        ) : lobby === null ? (
          <div className={styles.emptyState}>
            <span className={styles.emptyIcon}>⌕</span>
            <h4>{t.loadingRooms}</h4>
            <p>
              {connectionState === "CONNECTING"
                ? t.connectingServer
                : t.loadingHint}
            </p>
          </div>
        ) : lobby.rooms.length === 0 ? (
          <div className={styles.emptyState}>
            <span className={styles.emptyIcon}>♧</span>
            <h4>{t.emptyLobby}</h4>
            <p>{t.invite}</p>
          </div>
        ) : (
          <div className={styles.roomGrid}>
            {lobby.rooms.map((room) => (
              <article className={styles.roomCard} key={room.roomId}>
                <div className={styles.roomCardHeader}>
                  <div>
                    <h4>{room.name}</h4>
                    <p>{gameName(room.selectedGame,t)}</p>
                  </div>
                  <span
                    className={`${styles.statusPill} ${room.status === "IN_PLAY" ? styles.statusPlaying : ""}`}
                  >
                    {room.status === "WAITING" ? t.waiting : t.playing}
                  </span>
                </div>
                <div className={styles.roomStats}>
                  <span><strong>{room.occupiedSeatCount ?? room.seatedHumanCount}</strong> / {room.seatCapacity} {t.seated}</span>
                  <span><strong>{room.spectatorCount}</strong> {t.watching}</span>
                  {room.hostUserId && <span>{t.host} · {room.hostUserId}</span>}
                </div>
                <div className={styles.roomActions}>
                  {room.status === "WAITING" && <button
                    type="button"
                    className={styles.primaryButton}
                    onClick={() => void onJoin(room.roomId)}
                    disabled={isBusy || connectionState !== "READY"}
                  >
                    {t.join}
                  </button>}
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    onClick={() => void onSpectate(room.roomId)}
                    disabled={isBusy || connectionState !== "READY"}
                  >
                    {t.spectate}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
      <LegalLinks openExternalLink={openExternalLink} />
    </section>
  );
}
