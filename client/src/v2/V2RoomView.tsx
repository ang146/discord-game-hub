import { V2Avatar } from "./V2Avatar";
import { BOT_LEVELS, type BigTwoAction } from "../../../shared/v2BigTwo";
import { isBotLevel, type BotLevel } from "../../../shared/types";
import { Countdown, V2BigTwo } from "./V2BigTwo";
import { BigTwoViewport } from "./BigTwoViewport";
import type { OrientationClient } from "./bigTwoOrientation";
import { SpeakingUsers, useRoomVoice, type VoiceSource } from "../hooks/useVoiceState";
import { useState } from "react";
import type { ReactNode } from "react";
import type { V2RoomSnapshot } from "./types";
import { V2RoomPreview } from "./V2RoomPreview";
import styles from "./V2Platform.module.css";

type Props = Readonly<{
  sdk?: OrientationClient & VoiceSource;
  room: V2RoomSnapshot;
  userId: string;
  isBusy: boolean;
  onPlay: (action: BigTwoAction) => Promise<void>;
  onSetBotLevel: (level: BotLevel) => Promise<void>;
  onLeave: () => Promise<void>;
  onTakeSeat: (seatNumber?: number) => Promise<void>;
  onBecomeSpectator: () => Promise<void>;
  onSetReady: (ready: boolean) => Promise<void>;
  onSetSpectatorSharing: (enabled: boolean) => Promise<void>;
  onTransferHost: (newHostUserId: string) => Promise<void>;
}>;

export function V2RoomView(props: Props) {
  const voice = useRoomVoice(props.sdk);
  return (
    <SpeakingUsers.Provider value={voice.speakers}>
      <RoomContent {...props} voiceStatus={voice.status} />
    </SpeakingUsers.Provider>
  );
}

function RoomContent({
  voiceStatus,
  sdk,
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
  onTransferHost,
}: Props & { voiceStatus: string }) {
  const [bySuit, setBySuit] = useState(false);
  const [transferTarget, setTransferTarget] = useState("");
  const currentMember = room.members.find((member) => member.userId === userId);
  const isHost = room.hostUserId === userId;
  const seatedCount = room.seats.filter((seat) => seat.userId !== null).length;
  const availableSeat = room.seats.some((seat) => seat.userId === null);
  const otherMembers = room.members.filter((member) => member.userId !== userId);
  const hostName = room.members.find((member) => member.userId === room.hostUserId)?.displayName
    ?? room.hostUserId
    ?? "No host";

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
          {currentMember.ready ? "Unready" : "Ready"}
        </button>
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={() => void onBecomeSpectator()}
          disabled={isBusy || room.status !== "WAITING"}
        >
          Spectate
        </button>
      </>
    );
  }

  const spectators = (
    <section className={styles.spectatorPanel} aria-label="Spectators">
      <div className={styles.sidePanelHeading}>
        <h3>Spectators</h3>
        <span className={styles.countPill}>{room.spectators.length}</span>
      </div>
      {room.spectators.length === 0 ? (
        <p className={styles.mutedText}>No spectators yet.</p>
      ) : (
        <ul className={styles.spectatorList}>
          {room.spectators.map((member) => (
            <li key={member.userId}>
              <V2Avatar userId={member.userId} className={styles.spectatorAvatar} displayName={member.displayName} src={member.avatarUrl} />
              <span className={styles.spectatorName}>
                {member.displayName}{member.userId === userId ? " · You" : ""}{member.disconnected ? " · Offline" : ""}
              </span>
              {member.userId === userId && !room.game && (
                <button
                  type="button"
                  className={styles.primaryButton}
                  onClick={() => void onTakeSeat()}
                  disabled={isBusy || !availableSeat}
                >
                  {!availableSeat ? "Full" : "Take Seat"}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <section className={room.game ? styles.liveRoom : styles.roomView} aria-label={`Room ${room.name}`}>
      <header className={styles.roomHeading}>
        {room.game ? (
          <div className={styles.gameHeading}>
            <div><strong>BIG TWO</strong><span>{room.name}</span> · Round {room.game.round}</div>
          </div>
        ) : (
          <div className={styles.roomIdentity}>
            <h2>{room.name}</h2>
            <span className={styles.gameTag}>{room.selectedGame.displayName}</span>
          </div>
        )}
        <div className={styles.roomHeaderActions}>
          <button
            type="button"
            className={styles.dangerButton}
            onClick={() => void onLeave()}
            disabled={isBusy}
          >
            Leave Room
          </button>
          <details className={styles.moreMenu}>
            <summary>More</summary>
            <div className={styles.morePanel}>
              <label className={styles.sharing}>
                <input type="checkbox" checked={room.spectatorSharing ?? false} disabled={isBusy}
                  onChange={event => void onSetSpectatorSharing(event.target.checked)} />
                Let spectators see my hand in all rooms
              </label>
              {room.game && spectators}
              <dl className={styles.roomDetails}>
                <div><dt>Host</dt><dd>{hostName}</dd></div>
                <div><dt>Players</dt><dd>{seatedCount} / {room.seats.length}</dd></div>
                <div><dt>Status</dt><dd>{room.status === "WAITING" ? "Waiting" : "In play"}</dd></div>
              </dl>
              {sdk && <p className={styles.menuNote}>Speaking indicator · {voiceStatus}</p>}
              <label className={styles.fieldLabel}>
                Bot difficulty
                <select value={isBotLevel(room.preGameConfiguration.botLevel) ? room.preGameConfiguration.botLevel : "easy"}
                  disabled={isBusy || !isHost || room.status !== "WAITING"}
                  onChange={event => {
                    const level = event.target.value;
                    if (isBotLevel(level)) void onSetBotLevel(level);
                  }}>
                  {BOT_LEVELS.map(level => (
                    <option key={level} value={level}>{level[0].toUpperCase() + level.slice(1)}</option>
                  ))}
                </select>
              </label>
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
              {isHost && otherMembers.length === 0 && (
                <p className={styles.menuNote}>You are the host. Host transfer is available when another member joins.</p>
              )}
            </div>
          </details>
        </div>
      </header>

      {room.game ? (
        <BigTwoViewport sdk={sdk}>
          <V2BigTwo key={[room.game.runtimeId, room.game.round, userId, currentMember?.role, room.game.hand.length].join(":")}
            room={room} game={room.game}
            userId={userId} busy={isBusy} onPlay={onPlay} onSpectate={onBecomeSpectator}
            onTakeSeat={onTakeSeat} bySuit={bySuit} onToggleSort={() => setBySuit(value => !value)} />
        </BigTwoViewport>
      ) : (
        <div className={styles.roomWorkspace}>
          <div className={styles.tableArea}>
            {room.selectedGame.gameId === "big-two" ? (
              <V2RoomPreview
                room={room}
                currentUserId={userId}
                currentSeatActions={currentSeatActions}
                onChooseSeat={room.status === "WAITING" && currentMember?.role === "SPECTATOR"
                  ? onTakeSeat : undefined}
                isBusy={isBusy}
              />
            ) : (
              <div className={styles.unsupportedPreview}>
                {room.selectedGame.displayName} room preview is not available yet.
              </div>
            )}
          </div>

          <aside className={styles.roomSidePanel}>
            {spectators}

            <div className={room.canStart ? styles.eligibilityReady : styles.eligibilityWaiting} role="status">
              {room.startsAt ? (
                <>Starting in <Countdown key={room.serverTime} deadline={room.startsAt} serverTime={room.serverTime} /></>
              ) : "Waiting for seated players to be ready."}
            </div>
            {!currentMember && (
              <p className={styles.mutedText}>Your membership is not in this Room snapshot.</p>
            )}
          </aside>
        </div>
      )}
    </section>
  );
}
