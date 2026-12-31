import { WaitingTotalScore } from "./WaitingTotalScore";
import { V2Avatar } from "./V2Avatar";
import { useEffect, useState, type ReactNode } from "react";
import type { V2RoomSnapshot } from "./types";
import { useMessages } from "../shared/i18n/locale";
import styles from "./V2Platform.module.css";

type Props = Readonly<{
  room: V2RoomSnapshot<unknown>;
  title?: string;
  currentUserId: string;
  currentSeatActions: ReactNode;
  onChooseSeat?: (seatNumber: number) => Promise<void>;
  isBusy: boolean;
}>;

const SEAT_POSITIONS = ["seatSouth", "seatWest", "seatNorth", "seatEast"] as const;

function RoomStartCountdown({ deadline, serverTime }: { deadline: number; serverTime?: number }) {
  const [started] = useState(Date.now);
  const [now, setNow] = useState(started);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 50);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.ceil((deadline - (serverTime ?? started) - (now - started)) / 1000);
  return seconds > 0 && <div className={styles.roomStartCountdown} role="status">
    <span key={seconds}>{seconds}</span>
  </div>;
}

export function V2RoomPreview({ title, room, currentUserId, currentSeatActions, onChooseSeat, isBusy }: Props) {
  const t = useMessages();
  return (
    <section className={styles.previewSection} data-waiting-preview aria-label={t.tableSeats}>
      <div className={styles.tableGlow} />
      <div className={styles.tableSurface} data-waiting-table>
        <div className={styles.tableIconAnchor}>
          {room.startsAt != null && <RoomStartCountdown key={room.startsAt} deadline={room.startsAt} serverTime={room.serverTime} />}
          <span className={styles.tableSuit} aria-hidden="true">{room.selectedGame.gameId === "mahjong" ? "🀄" : "♠"}</span>
        </div>
        <strong>{title ?? t.game}</strong>
        <small>{t.waitingTable(room.selectedGame.maxPlayers)}</small>
      </div>
      {room.seats.map((seat, index) => {
        const member = room.members.find((candidate) => candidate.userId === seat.userId);
        const position = SEAT_POSITIONS[index] ?? "seatSouth";
        return (
          <div className={`${styles.seatAnchor} ${styles[position]}`} key={seat.seatNumber} data-waiting-seat={seat.seatNumber}>
            {member ? (
              <div
                className={`${styles.memberTile} ${member.ready ? styles.memberReady : ""}`}
                role="group"
                data-self={member.userId === currentUserId}
                aria-label={t.playerSeat(member.displayName)}
              >
                <V2Avatar userId={member.userId} className={styles.avatarCircle} displayName={member.displayName} src={member.avatarUrl} />
                <span className={styles.memberName} title={member.displayName}>
                  <span className={styles.memberDisplayName}>{member.displayName}</span>
                  {room.status === "WAITING" && <WaitingTotalScore score={member.permanentScore} compact/>}
                </span>
                <small className={styles.memberStatus}>{member.disconnected ? t.reconnecting : member.ready ? t.readyStatus : t.notReady}</small>
                {member.userId === currentUserId && currentSeatActions && (
                  <div className={styles.seatActions}>{currentSeatActions}</div>
                )}
              </div>
            ) : onChooseSeat ? (
              <button
                type="button"
                className={styles.emptySeatTile}
                aria-label={t.chooseSeat(seat.seatNumber)}
                disabled={isBusy}
                onClick={() => void onChooseSeat(seat.seatNumber)}
              >
                <span aria-hidden="true">＋</span>
                <small>{t.seat(seat.seatNumber)}</small>
              </button>
            ) : (
              <div className={styles.emptySeatTile} aria-label={t.availableSeat(seat.seatNumber)}>
                <span aria-hidden="true">＋</span>
                <small>{t.seat(seat.seatNumber)}</small>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
