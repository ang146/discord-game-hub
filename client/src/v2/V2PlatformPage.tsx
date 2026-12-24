import { useState } from "react";
import { useV2Platform } from "./useV2Platform";
import { V2LobbyView } from "./V2LobbyView";
import { V2RoomView } from "./V2RoomView";
import { getDefaultV2RoomName } from "./platformState";
import styles from "./V2Platform.module.css";

type Props = Readonly<{
  userId: string;
  displayName: string;
}>;

export function V2PlatformPage({ userId, displayName }: Props) {
  const platform = useV2Platform();
  const [roomName, setRoomName] = useState(() => getDefaultV2RoomName(displayName));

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
      {!platform.room?.game && (
        <header className={styles.topbar}>
          <div className={styles.brand}>
            <span className={styles.brandMark} aria-hidden="true">♠</span>
            <h1>Tabletop</h1>
          </div>
          <div className={styles.identity}>
            <span>{displayName}</span>
          </div>
        </header>
      )}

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

      <div className={styles.contentArea}>
        {platform.room ? (
          <V2RoomView
            room={platform.room}
            userId={userId}
            isBusy={platform.isBusy || platform.connectionState !== "READY"}
            onPlay={platform.play}
            onSetBotLevel={platform.setBotLevel}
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
            onJoin={(roomId) => platform.joinRoom(roomId, "AUTO_SEAT")}
            onSpectate={(roomId) => platform.joinRoom(roomId, "SPECTATE")}
          />
        )}
      </div>
    </main>
  );
}
