import type { FormEvent } from "react";
import type { LobbyPerson } from "../../../shared/platform/v2SocketEvents";
import { V2Avatar } from "./V2Avatar";
import { AudioControls } from "./audio/AudioControls";
import type { V2LobbySnapshot } from "./types";
import { isCreateRoomEnabled } from "./platformState";
import type { V2ConnectionState } from "./v2SocketClient";
import { useMessages } from "../shared/i18n/locale";
import { LanguageSelect } from "../shared/i18n/Language";
import styles from "./V2Platform.module.css";

type Props = Readonly<{
  gameId?: string;
  onGameChange?: (id:string)=>void;
  people?: LobbyPerson[];
  lobby: V2LobbySnapshot | null;
  connectionState: V2ConnectionState;
  hasError: boolean;
  isBusy: boolean;
  roomName: string;
  onRoomNameChange: (value: string) => void;
  onCreateRoom: () => void;
  onJoin: (roomId: string) => Promise<void>;
  onSpectate: (roomId: string) => Promise<void>;
}>;

export function V2LobbyView({
  gameId, onGameChange,
  people = [],
  lobby,
  connectionState,
  hasError,
  isBusy,
  roomName,
  onRoomNameChange,
  onCreateRoom,
  onJoin,
  onSpectate,
}: Props) {
  const t = useMessages();
  function submitCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onCreateRoom();
  }

  return (
    <section className={styles.lobbyLayout} aria-label={t.lobby}>
      <div className={styles.lobbyIntro}>
        <div>
          <p className={styles.eyebrow}>{t.guild}</p>
          <h2>{t.findTable}</h2>
          <p>{t.intro}</p>
        </div>
        <div className={styles.lobbyControls}>
          <span className={styles.statusPill} role="status">
            {connectionState === "READY" ? t.live : connectionState === "CONNECTING" ? t.connecting : t.offline}
          </span>
          <LanguageSelect className={styles.language} />
          <details className={styles.moreMenu}>
            <summary>{t.audio}</summary>
            <div className={styles.morePanel}><AudioControls /></div>
          </details>
        </div>
      </div>

      {people.length > 1 && (
        <div className={styles.lobbyPeople}>
          {people.map(person => (
            <V2Avatar key={person.userId} userId={person.userId} displayName={person.displayName}
              src={person.avatarUrl} className={styles.spectatorAvatar} />
          ))}
        </div>
      )}
      <form className={styles.createCard} onSubmit={submitCreate}>
        <div>
          <p className={styles.eyebrow}>{t.newTable}</p>
          <h3>{t.createHeading}</h3>
        </div>
        <label className={styles.fieldLabel} htmlFor="v2-room-name">
          {t.roomName}
          <input
            id="v2-room-name"
            value={roomName}
            onChange={(event) => onRoomNameChange(event.target.value)}
            maxLength={48}
            placeholder={t.placeholder}
            required
          />
        </label>
        {onGameChange ? <label className={styles.fieldLabel}>
          {t.selected}
          <select value={gameId} onChange={event=>onGameChange(event.target.value)}>
            <option value="mahjong">{t.mahjong}</option>
            <option value="big-two">{t.game}</option>
          </select>
        </label> : <div className={styles.gameChoice}>
          <span className={styles.gameIcon} aria-hidden="true">♠</span>
          <span>
            <strong>{t.game}</strong>
            <small>{t.capacity}</small>
          </span>
          <span className={styles.selectedTag}>{t.selected}</span>
        </div>}
        <button
          className={styles.primaryButton}
          type="submit"
          disabled={!isCreateRoomEnabled(connectionState, isBusy, roomName)}
        >
          {t.create}
        </button>
      </form>

      <div className={styles.roomListSection}>
        <div className={styles.sectionHeading}>
          <div>
            <p className={styles.eyebrow}>{t.openTables}</p>
            <h3>{t.rooms}</h3>
          </div>
          {lobby && <span className={styles.countPill}>{lobby.rooms.length}</span>}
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
                    <p>{room.selectedGame.gameId === "big-two" ? t.game : room.selectedGame.displayName}</p>
                  </div>
                  <span
                    className={`${styles.statusPill} ${room.status === "IN_PLAY" ? styles.statusPlaying : ""}`}
                  >
                    {room.status === "WAITING" ? t.waiting : t.playing}
                  </span>
                </div>
                <div className={styles.roomStats}>
                  <span><strong>{room.seatedHumanCount}</strong> / {room.seatCapacity} {t.seated}</span>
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
    </section>
  );
}
