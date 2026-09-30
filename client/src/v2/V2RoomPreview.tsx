import type { V2RoomSnapshot } from "./types";
import styles from "./V2Platform.module.css";

type Props = Readonly<{
  room: V2RoomSnapshot;
}>;

const SEAT_POSITIONS = ["seatSouth", "seatWest", "seatNorth", "seatEast"] as const;

export function V2RoomPreview({ room }: Props) {
  return (
    <section className={styles.previewSection} aria-label="Room table and seats">
      <div className={styles.tableGlow} />
      <div className={styles.tableSurface}>
        <span className={styles.tableSuit}>♠</span>
        <strong>{room.selectedGame.displayName}</strong>
        <small>{room.selectedGame.maxPlayers} seats · waiting table</small>
      </div>
      {room.seats.map((seat, index) => {
        const member = room.members.find((candidate) => candidate.userId === seat.userId);
        const position = SEAT_POSITIONS[index] ?? "seatSouth";
        return (
          <div className={`${styles.seatAnchor} ${styles[position]}`} key={seat.seatNumber}>
            {member ? (
              <div className={`${styles.memberTile} ${member.ready ? styles.memberReady : ""}`}>
                <span className={styles.avatarCircle}>{member.displayName.slice(0, 1).toUpperCase()}</span>
                <span className={styles.memberName}>{member.displayName}</span>
                <small>{member.ready ? "Ready" : "Not ready"}</small>
              </div>
            ) : (
              <div className={styles.emptySeatTile}>
                <span>＋</span>
                <small>Seat {seat.seatNumber}</small>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
