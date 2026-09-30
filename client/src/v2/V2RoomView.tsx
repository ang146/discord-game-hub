import { useState } from "react";
import type { V2RoomSnapshot } from "./types";
import { V2RoomPreview } from "./V2RoomPreview";
import styles from "./V2Platform.module.css";

type Props = Readonly<{
  room: V2RoomSnapshot;
  userId: string;
  isBusy: boolean;
  onRefresh: () => Promise<void>;
  onLeave: () => Promise<void>;
  onTakeSeat: () => Promise<void>;
  onBecomeSpectator: () => Promise<void>;
  onSetReady: (ready: boolean) => Promise<void>;
  onTransferHost: (newHostUserId: string) => Promise<void>;
}>;

export function V2RoomView({
  room,
  userId,
  isBusy,
  onRefresh,
  onLeave,
  onTakeSeat,
  onBecomeSpectator,
  onSetReady,
  onTransferHost,
}: Props) {
  const [transferTarget, setTransferTarget] = useState("");
  const currentMember = room.members.find((member) => member.userId === userId);
  const isHost = room.hostUserId === userId;
  const seatedCount = room.seats.filter((seat) => seat.userId !== null).length;
  const availableSeat = room.seats.some((seat) => seat.userId === null);
  const otherMembers = room.members.filter((member) => member.userId !== userId);
  const hostName = room.members.find((member) => member.userId === room.hostUserId)?.displayName
    ?? room.hostUserId
    ?? "No host";

  return (
    <section className={styles.roomView} aria-label={`Room ${room.name}`}>
      <div className={styles.roomHeading}>
        <div>
          <p className={styles.eyebrow}>ROOM · {room.roomId}</p>
          <h2>{room.name}</h2>
        </div>
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={() => void onRefresh()}
          disabled={isBusy}
        >
          Refresh
        </button>
      </div>

      <div className={styles.roomMeta}>
        <span><b>Game</b>{room.selectedGame.displayName}</span>
        <span><b>Host</b>{hostName}</span>
        <span><b>Status</b>{room.status === "WAITING" ? "Waiting" : "In play"}</span>
        <span><b>Players</b>{seatedCount} / {room.seats.length}</span>
      </div>

      {room.selectedGame.gameId === "big-two" ? (
        <V2RoomPreview room={room} />
      ) : (
        <div className={styles.unsupportedPreview}>
          {room.selectedGame.displayName} room preview is not available yet.
        </div>
      )}

      <div className={styles.roomColumns}>
        <section className={styles.memberPanel}>
          <div className={styles.sectionHeading}>
            <div>
              <p className={styles.eyebrow}>ROOM MEMBERS</p>
              <h3>Spectators</h3>
            </div>
            <span className={styles.countPill}>{room.spectators.length}</span>
          </div>
          {room.spectators.length === 0 ? (
            <p className={styles.mutedText}>No spectators yet.</p>
          ) : (
            <ul className={styles.spectatorList}>
              {room.spectators.map((member) => (
                <li key={member.userId}>
                  <span className={styles.spectatorAvatar}>{member.displayName.slice(0, 1).toUpperCase()}</span>
                  <span>{member.displayName}{member.userId === userId ? " · You" : ""}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={styles.controlPanel}>
          <p className={styles.eyebrow}>YOUR CONTROLS</p>
          {currentMember ? (
            <>
              <p className={styles.roleLine}>
                You are <strong>{currentMember.role === "SEATED_PLAYER" ? "seated" : "spectating"}</strong>
                {currentMember.role === "SEATED_PLAYER" && ` · Seat ${currentMember.seatNumber}`}
              </p>
              {currentMember.role === "SEATED_PLAYER" ? (
                <>
                  <button
                    type="button"
                    className={currentMember.ready ? styles.secondaryButton : styles.primaryButton}
                    onClick={() => void onSetReady(!currentMember.ready)}
                    disabled={isBusy || room.status !== "WAITING"}
                  >
                    {currentMember.ready ? "Unready" : "Ready"}
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    onClick={() => void onBecomeSpectator()}
                    disabled={isBusy || room.status !== "WAITING"}
                  >
                    Become Spectator
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className={styles.primaryButton}
                  onClick={() => void onTakeSeat()}
                  disabled={isBusy || !availableSeat || room.status !== "WAITING"}
                >
                  {availableSeat ? "Take Seat" : "No Seats Available"}
                </button>
              )}
            </>
          ) : (
            <p className={styles.mutedText}>Your membership is not in this snapshot. Refresh to check Room state.</p>
          )}

          {isHost && otherMembers.length > 0 && (
            <div className={styles.hostControls}>
              <label className={styles.fieldLabel} htmlFor="v2-host-target">
                Transfer host
                <select
                  id="v2-host-target"
                  value={transferTarget}
                  onChange={(event) => setTransferTarget(event.target.value)}
                  disabled={isBusy || room.status !== "WAITING"}
                >
                  <option value="">Choose a Room member</option>
                  {otherMembers.map((member) => (
                    <option value={member.userId} key={member.userId}>
                      {member.displayName} · {member.role === "SEATED_PLAYER" ? "Player" : "Spectator"}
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
                Transfer Host
              </button>
            </div>
          )}
          {isHost && (
            <p className={styles.hostNote}>You are the host. Game selection is fixed to the currently available Big Two definition.</p>
          )}
        </section>
      </div>

      <div className={room.canStart ? styles.eligibilityReady : styles.eligibilityWaiting} role="status">
        {room.canStart
          ? "All required players are ready. This Room can start when start flow is implemented."
          : "Waiting for enough seated players to be ready."}
      </div>

      {room.status === "IN_PLAY" && (
        <p className={styles.playingNotice}>
          This Room is in play. Game runtime controls are not part of this screen.
        </p>
      )}

      <div className={styles.leaveRow}>
        <button
          type="button"
          className={styles.dangerButton}
          onClick={() => void onLeave()}
          disabled={isBusy}
        >
          Leave Room
        </button>
      </div>
    </section>
  );
}
