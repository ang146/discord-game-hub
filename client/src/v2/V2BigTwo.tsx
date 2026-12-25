import { V2Avatar } from "./V2Avatar";
import { useEffect, useState } from "react";
import { Card } from "../components/game/Card";
import { RANKS, SUITS, isError, parseCombo, sortCards, validatePlay, type Card as PlayingCard } from "../types";
import type { BigTwoAction, BigTwoSnapshot } from "../../../shared/v2BigTwo";
import type { V2RoomSnapshot } from "./types";
import styles from "./V2BigTwo.module.css";

export function Countdown({ deadline, serverTime }: { deadline: number; serverTime?: number }) {
  const [start] = useState(Date.now);
  const [now, setNow] = useState(start);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(timer);
  }, []);
  return <strong>{Math.max(0, Math.ceil((deadline - (serverTime ?? start) - (now - start)) / 1000))}s</strong>;
}

type Props = {
  room: V2RoomSnapshot;
  game: BigTwoSnapshot;
  userId: string;
  busy: boolean;
  bySuit: boolean;
  onToggleSort: () => void;
  onTakeSeat: () => Promise<void>;
  onPlay: (action: BigTwoAction) => Promise<void>;
  onSpectate: () => Promise<void>;
};

function key(card: PlayingCard) {
  return card.rank + card.suit;
}

const positions = [styles.bottom, styles.right, styles.top, styles.left];

function signed(value: number) {
  return value > 0 ? "+" + value : String(value);
}

function comboName(cards: PlayingCard[]) {
  const combo = parseCombo(cards);
  return isError(combo) ? "" : combo.type.replace(/[A-Z]/g, letter => " " + letter);
}

export function V2BigTwo({ game, room, userId, busy, bySuit, onToggleSort, onPlay, onSpectate, onTakeSeat }: Props) {
  const [selection, setSelection] = useState<string[]>([]);
  const self = game.players.findIndex(player => player.userId === userId);
  const [watching, setWatching] = useState("");
  const shared = self < 0 ? game.sharedHands : undefined;
  const watched = shared?.find(row => row.userId === watching);
  const focus = watched ? game.players.findIndex(player => player.userId === watching) : self;
  const finished = game.phase === "POST_ROUND";
  const myTurn = !finished && game.currentTurn === userId && self >= 0;
  const actor = game.players.find(p => p.userId === game.currentTurn);
  const previous = game.freeTurn ? null : game.centerPile.at(-1);
  const hand = bySuit ? [...game.hand].sort((a, b) =>
    SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || RANKS.indexOf(a.rank) - RANKS.indexOf(b.rank))
    : sortCards(game.hand);
  const selected = hand.filter(c => selection.includes(key(c)));
  const validation = validatePlay(selected, previous?.cards ?? null, game.firstTurn);
  const ready = game.nextReady.includes(userId);

  function send(action: BigTwoAction) {
    setSelection([]);
    void onPlay(action);
  }

  if (finished) {
    return (
      <section className={styles.board} aria-label="Big Two results">
        <div className={styles.results}>
          <h2>{game.winner} wins</h2>
          <table aria-label="Round scores">
            <thead><tr><th>Player</th><th>Cards left</th><th>Round</th><th>Total</th></tr></thead>
            <tbody>
              {game.results?.map(row => (
                <tr key={row.userId} className={row.remaining === 0 ? styles.winner : undefined}>
                  <th scope="row">{row.displayName}{row.userId === userId && " · You"}</th>
                  <td>{row.remaining}</td><td>{signed(row.points)}</td><td>{signed(row.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div role="status">
            Next round in <Countdown key={room.serverTime} deadline={game.nextRoundAt!} serverTime={room.serverTime} />
            {" · "}{game.nextReady.length} / {room.seats.filter(s => s.userId).length} ready
          </div>
          <div className={styles.actions}>
            {self >= 0 ? (
              <>
                <button className={styles.primary} disabled={busy || ready} onClick={() => send({ action: "next" })}>
                  {ready ? "Ready" : "Ready for next round"}
                </button>
                <button disabled={busy} onClick={() => void onSpectate()}>Spectate</button>
              </>
            ) : room.seats.some(seat => !seat.userId) ? (
              <button className={styles.primary} disabled={busy} onClick={() => void onTakeSeat()}>Take Seat</button>
            ) : "Spectating · Full"}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className={styles.board} aria-label="Big Two table">
      {game.players.map((player, index) => {
        const position = (index - Math.max(0, focus) + game.players.length) % game.players.length;
        const count = game.playerCardCounts[index].count;
        const offline = room.members.some(m => m.userId === player.userId && m.disconnected);
        const avatar = player.type === "bot" ? "/bot.png" : player.avatarUrl;
        return (
          <div key={player.userId} className={positions[position]}>
            {index !== focus && (
              <div aria-hidden="true" className={styles.backs}>
                {Array.from({ length: count }, (_, i) => <i key={i} />)}
              </div>
            )}
            <div className={styles.player} aria-current={player.userId === game.currentTurn}>
              <V2Avatar userId={player.type === "human" ? player.userId : undefined}
                className={styles.avatar} displayName={player.displayName} src={avatar} />
              <div>
                <strong title={player.displayName}>{index === self ? "You" : player.displayName}</strong>
                <span>{count} {count === 1 ? "card" : "cards"}</span>
              </div>
              {offline ? <small>Reconnecting…</small> :
                game.passedUserIds.includes(player.userId) && <small>Pass</small>}
            </div>
          </div>
        );
      })}

      <div className={styles.table}>
        {previous ? (
          <>
            <div className={styles.caption}>
              <span>Last play · {game.lastPlayedBy}</span>
              <strong>{comboName(previous.cards)}</strong>
            </div>
            <div className={styles.played} aria-label="Last play">
              {sortCards(previous.cards).map(card => <Card key={key(card)} card={card} />)}
            </div>
          </>
        ) : <strong>{game.firstTurn ? "Open with 3♦" : "Free lead"}</strong>}
        <div role="status">
          {room.members.some(m => m.userId === game.currentTurn && m.disconnected)
            ? "Waiting for " + actor?.displayName + " to reconnect"
            : myTurn ? "Waiting for your play" : actor?.displayName + "’s turn"}
        </div>
      </div>

      {self < 0 ? (
        <>
          <div className={styles.actions}>
            {shared?.length ? (
              <select className={styles.watch} aria-label="View shared hand" value={watched?.userId ?? ""}
                onChange={event => setWatching(event.target.value)}>
                <option value="">Spectating · Choose hand</option>
                {game.players.map((player, index) => shared.some(row => row.userId === player.userId) && (
                  <option key={player.userId} value={player.userId}>Seat {index + 1} · {player.displayName}</option>
                ))}
              </select>
            ) : "Spectating"}
          </div>
          {watched && (
            <div className={styles.hand} aria-label="Shared hand">
              {sortCards(watched.cards).map(card => (
                <button key={key(card)} disabled aria-label={key(card)}><Card card={card} /></button>
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          {myTurn && (
            <>
              <div className={styles.actions}>
                <strong>Your turn</strong>
                <button disabled={busy || !previous} onClick={() => send({ action: "pass" })}>Pass</button>
                <button className={styles.primary} disabled={busy || !validation.valid}
                  onClick={() => send({ action: "play", cards: selected })}>Play</button>
              </div>
              {selected.length > 0 && (
                <div className={styles.hint}>
                  <span>{validation.valid ? comboName(selected) : validation.reason}</span>
                  <button onClick={() => setSelection([])}>Deselect ({selected.length})</button>
                </div>
              )}
            </>
          )}
          <div className={styles.hand} aria-label="Your hand">
            {hand.map(card => {
              const id = key(card);
              const picked = selection.includes(id);
              return (
                <button key={id} aria-label={id} aria-pressed={picked} disabled={busy}
                  onClick={() => setSelection(picked ? selection.filter(i => i !== id) : [...selection, id])}>
                  <Card card={card} />
                </button>
              );
            })}
          </div>
          <button type="button" className={styles.sort} onClick={onToggleSort}
            aria-label="Sort hand by suit" aria-pressed={bySuit} title={bySuit ? "Sort by rank" : "Sort by suit"}>
            <span>A</span> ⇄ <span>♥</span>
          </button>
        </>
      )}
    </section>
  );
}
