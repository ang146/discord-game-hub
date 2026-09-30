import { useState } from "react";
import { useV2Platform } from "./useV2Platform";
import { V2LobbyView } from "./V2LobbyView";
import { V2RoomView } from "./V2RoomView";
import styles from "./V2Platform.module.css";

type Props = Readonly<{
  userId: string;
  displayName: string;
}>;

export function V2PlatformPage({ userId, displayName }: Props) {
  const platform = useV2Platform();
  const [roomName, setRoomName] = useState("");

  function createRoom() {
    const trimmedName = roomName.trim();
    if (!trimmedName) return;
    void platform.createRoom({
      roomId: crypto.randomUUID(),
      roomName: trimmedName,
    });
  }

  return (
    <main className={styles.page}>
      <header className={styles.topbar}>
        <div>
          <p className={styles.eyebrow}>V2 PLATFORM</p>
          <h1>Tabletop Lobby</h1>
        </div>
        <div className={styles.identity}>
          <span>Discord profile · {displayName}</span>
        </div>
      </header>

      {platform.errorMessage && (
        <div className={styles.errorBanner} role="alert">
          <span>{platform.errorMessage}</span>
          <button
            type="button"
            className={styles.dismissButton}
            onClick={platform.retry}
            disabled={platform.isBusy || platform.connectionState === "CONNECTING"}
          >
            Retry
          </button>
        </div>
      )}

      {platform.room ? (
        <V2RoomView
          room={platform.room}
          userId={userId}
          isBusy={platform.isBusy}
          onRefresh={platform.refreshRoom}
          onLeave={platform.leaveRoom}
          onTakeSeat={platform.takeSeat}
          onBecomeSpectator={platform.becomeSpectator}
          onSetReady={platform.setReady}
          onTransferHost={platform.transferHost}
        />
      ) : (
        <V2LobbyView
          lobby={platform.lobby}
          connectionState={platform.connectionState}
          hasError={platform.errorMessage !== null}
          isBusy={platform.isBusy}
          roomName={roomName}
          onRoomNameChange={setRoomName}
          onCreateRoom={createRoom}
          onRefresh={platform.refreshLobby}
          onJoin={(roomId) => platform.joinRoom(roomId, "AUTO_SEAT")}
          onSpectate={(roomId) => platform.joinRoom(roomId, "SPECTATE")}
        />
      )}

      <footer className={styles.footer}>
        Room state comes from the server. Starting gameplay is not available here.
      </footer>
    </main>
  );
}
