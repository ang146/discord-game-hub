import type { FormEvent } from "react";
import type { V2LobbySnapshot } from "./types";
import { isCreateRoomEnabled } from "./platformState";
import type { V2ConnectionState } from "./v2SocketClient";
import styles from "./V2Platform.module.css";

type Props = Readonly<{
  lobby: V2LobbySnapshot | null;
  connectionState: V2ConnectionState;
  hasError: boolean;
  isBusy: boolean;
  roomName: string;
  onRoomNameChange: (value: string) => void;
  onCreateRoom: () => void;
  onRefresh: () => Promise<void>;
  onJoin: (roomId: string) => Promise<void>;
  onSpectate: (roomId: string) => Promise<void>;
}>;

export function V2LobbyView({
  lobby,
  connectionState,
  hasError,
  isBusy,
  roomName,
  onRoomNameChange,
  onCreateRoom,
  onRefresh,
  onJoin,
  onSpectate,
}: Props) {
  function submitCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onCreateRoom();
  }

  return (
    <section className={styles.lobbyLayout} aria-label="V2 Lobby">
      <div className={styles.lobbyIntro}>
        <div>
          <p className={styles.eyebrow}>YOUR GUILD</p>
          <h2>Find a table</h2>
          <p>Join a waiting room or set up a new table for your group.</p>
        </div>
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={() => void onRefresh()}
          disabled={isBusy || connectionState !== "READY"}
        >
          {isBusy ? "Loading…" : "Refresh Rooms"}
        </button>
      </div>

      <form className={styles.createCard} onSubmit={submitCreate}>
        <div>
          <p className={styles.eyebrow}>NEW TABLE</p>
          <h3>Create a Room</h3>
        </div>
        <label className={styles.fieldLabel} htmlFor="v2-room-name">
          Room name
          <input
            id="v2-room-name"
            value={roomName}
            onChange={(event) => onRoomNameChange(event.target.value)}
            maxLength={48}
            placeholder="Friday Big Two"
            required
          />
        </label>
        <div className={styles.gameChoice}>
          <span className={styles.gameIcon} aria-hidden="true">♠</span>
          <span>
            <strong>Big Two</strong>
            <small>Up to 4 player seats</small>
          </span>
          <span className={styles.selectedTag}>Selected</span>
        </div>
        <button
          className={styles.primaryButton}
          type="submit"
          disabled={!isCreateRoomEnabled(connectionState, isBusy, roomName)}
        >
          Create Room
        </button>
      </form>

      <div className={styles.roomListSection}>
        <div className={styles.sectionHeading}>
          <div>
            <p className={styles.eyebrow}>OPEN TABLES</p>
            <h3>Rooms</h3>
          </div>
          {lobby && <span className={styles.countPill}>{lobby.rooms.length}</span>}
        </div>

        {lobby === null && hasError ? (
          <div className={styles.emptyState}>
            <span className={styles.emptyIcon}>!</span>
            <h4>Rooms are unavailable</h4>
            <p>Retry after the V2 server connection is ready.</p>
          </div>
        ) : lobby === null ? (
          <div className={styles.emptyState}>
            <span className={styles.emptyIcon}>⌕</span>
            <h4>Loading guild Rooms</h4>
            <p>
              {connectionState === "CONNECTING"
                ? "Connecting to server…"
                : "Room listings will appear when the server responds."}
            </p>
          </div>
        ) : lobby.rooms.length === 0 ? (
          <div className={styles.emptyState}>
            <span className={styles.emptyIcon}>♧</span>
            <h4>No Rooms yet</h4>
            <p>Create a table and invite your group to join.</p>
          </div>
        ) : (
          <div className={styles.roomGrid}>
            {lobby.rooms.map((room) => (
              <article className={styles.roomCard} key={room.roomId}>
                <div className={styles.roomCardHeader}>
                  <div>
                    <h4>{room.name}</h4>
                    <p>{room.selectedGame.displayName}</p>
                  </div>
                  <span
                    className={`${styles.statusPill} ${room.status === "IN_PLAY" ? styles.statusPlaying : ""}`}
                  >
                    {room.status === "WAITING" ? "Waiting" : "In play"}
                  </span>
                </div>
                <div className={styles.roomStats}>
                  <span><strong>{room.seatedHumanCount}</strong> / {room.seatCapacity} seated</span>
                  <span><strong>{room.spectatorCount}</strong> watching</span>
                  {room.hostUserId && <span>Host · {room.hostUserId}</span>}
                </div>
                <div className={styles.roomActions}>
                  <button
                    type="button"
                    className={styles.primaryButton}
                    onClick={() => void onJoin(room.roomId)}
                    disabled={isBusy || connectionState !== "READY"}
                  >
                    Join
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    onClick={() => void onSpectate(room.roomId)}
                    disabled={isBusy || connectionState !== "READY"}
                  >
                    Spectate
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
