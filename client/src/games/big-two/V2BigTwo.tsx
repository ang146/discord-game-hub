import { WinnerConfetti, type WinnerDirection } from "../../platform/WinnerConfetti";
import { V2Avatar } from "../../platform/V2Avatar";
import { useCue } from "../../platform/audio/audio";
import { useEffect, useState } from "react";
import { Card } from "../../shared/components/Card";
import { RANKS, SUITS, findSmallestLegalPlay, isError, parseCombo, sortCards, validatePlay, type Card as PlayingCard } from "../../shared/types";
import type { BigTwoAction, BigTwoSnapshot } from "../../../../shared/games/big-two/v2BigTwo";
import type { V2RoomSnapshot } from "../../platform/types";
import { useMessages } from "../../shared/i18n/locale";
import styles from "./V2BigTwo.module.css";

export function Countdown({ deadline, serverTime }: { deadline: number; serverTime?: number }) {
  const t = useMessages();
  const [start] = useState(Date.now);
  const [now, setNow] = useState(start);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(timer);
  }, []);
  return <strong>{t.seconds(Math.max(0, Math.ceil((deadline - (serverTime ?? start) - (now - start)) / 1000)))}</strong>;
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
const directions: readonly WinnerDirection[] = ["bottom", "right", "top", "left"];

function signed(value: number) {
  return value > 0 ? "+" + value : String(value);
}

export function V2BigTwo({ game, room, userId, busy, bySuit, onToggleSort, onPlay, onSpectate, onTakeSeat }: Props) {
  const t = useMessages();
  const [selection, setSelection] = useState<string[]>([]);
  const cue = useCue();
  const self = game.players.findIndex(player => player.userId === userId);
  const [watching, setWatching] = useState("");
  const shared = self < 0 ? game.sharedHands : undefined;
  const watched = shared?.find(row => row.userId === watching);
  const focus = watched ? game.players.findIndex(player => player.userId === watching) : self;
  const finished = game.phase === "POST_ROUND";
  const revealing = game.phase === "WINNING_PLAY";
  const myTurn = game.phase === "PLAYING" && game.currentTurn === userId && self >= 0;
  const actor = game.players.find(p => p.userId === game.currentTurn);
  const previous = game.freeTurn ? null : game.centerPile.at(-1);
  const previousCards = previous?.cards ?? null;
  const suggestion = myTurn
    ? findSmallestLegalPlay(game.hand, previousCards, game.firstTurn)
    : null;
  const hand = bySuit ? [...game.hand].sort((a, b) =>
    SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || RANKS.indexOf(a.rank) - RANKS.indexOf(b.rank))
    : sortCards(game.hand);
  const selected = hand.filter(c => selection.includes(key(c)));
  const validation = validatePlay(selected, previousCards, game.firstTurn);
  const ready = game.nextReady.includes(userId);

  function comboName(cards: PlayingCard[]) {
    const combo = parseCombo(cards);
    return isError(combo) ? "" : t.combos[combo.type];
  }

  function send(action: BigTwoAction) {
    setSelection([]);
    void onPlay(action);
  }

  if (finished) {
    return (
      <section className={styles.board} aria-label={t.results}>
        <div className={styles.results}>
          <h2>{t.winner(game.winner ?? "")}</h2>
          <table aria-label={t.scores}>
            <thead><tr><th>{t.player}</th><th>{t.cardsLeft}</th><th>{t.roundPoints}</th><th>{t.total}</th></tr></thead>
            <tbody>
              {game.results?.map(row => (
                <tr key={row.userId} className={row.remaining === 0 ? styles.winner : undefined}>
                  <th scope="row">{row.displayName}{row.userId === userId && ` · ${t.you}`}</th>
                  <td>{row.remaining}</td><td>{signed(row.points)}</td><td>{signed(row.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div role="status">
            {t.nextRound} <Countdown key={room.serverTime} deadline={game.nextRoundAt!} serverTime={room.serverTime} />
            {" · "}{game.nextReady.length} / {room.seats.filter(s => s.userId).length} {t.readyCount}
          </div>
          <div className={styles.actions}>
            {self >= 0 ? (
              <>
                <button className={styles.primary} disabled={busy || ready} onClick={() => send({ action: "next" })}>
                  {ready ? t.readyStatus : t.readyNext}
                </button>
                <button disabled={busy} onClick={() => void onSpectate()}>{t.spectate}</button>
              </>
            ) : room.seats.some(seat => !seat.userId) ? (
              <button className={styles.primary} disabled={busy} onClick={() => void onTakeSeat()}>{t.takeSeat}</button>
            ) : t.spectatingFull}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className={styles.board} aria-label={t.board}>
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
              <WinnerConfetti active={revealing && count===0} direction={directions[position]} celebrationKey={game.round}>
                <V2Avatar userId={player.type === "human" ? player.userId : undefined}
                  className={styles.avatar} displayName={player.displayName} src={avatar} />
              </WinnerConfetti>
              <div>
                <strong title={player.displayName}>{index === self ? t.you : player.displayName}</strong>
                <span>{t.cards(count)}</span>
              </div>
              {offline ? <small>{t.reconnecting}</small> :
                game.passedUserIds.includes(player.userId) && <small className={styles.passed}>Pass</small>}
            </div>
          </div>
        );
      })}

      <div className={styles.table}>
        {previous ? (
          <>
            <div className={styles.caption}>
              <span>{t.lastPlay} · {game.lastPlayedBy}</span>
              <strong>{comboName(previous.cards)}</strong>
            </div>
            <div className={styles.played} aria-label={t.lastPlay}>
              {sortCards(previous.cards).map(card => <Card key={key(card)} card={card} />)}
            </div>
          </>
        ) : <strong>{game.firstTurn ? t.opening : t.freeLead}</strong>}
        <div role="status">
          {revealing ? t.winner(game.winner ?? "")
            : room.members.some(m => m.userId === game.currentTurn && m.disconnected)
              ? t.waitingFor(actor?.displayName ?? "")
              : myTurn ? t.waitingPlay : t.turn(actor?.displayName ?? "")}
        </div>
      </div>

      {revealing ? null : self < 0 ? (
        <>
          <div className={styles.actions}>
            {shared?.length ? (
              <select className={styles.watch} aria-label={t.viewHand} value={watched?.userId ?? ""}
                onChange={event => setWatching(event.target.value)}>
                <option value="">{t.chooseHand}</option>
                {game.players.map((player, index) => shared.some(row => row.userId === player.userId) && (
                  <option key={player.userId} value={player.userId}>{t.seat(index + 1)} · {player.displayName}</option>
                ))}
              </select>
            ) : t.spectating}
          </div>
          {watched && (
            <div className={styles.hand} aria-label={t.sharedHand}>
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
                <span className={styles.turnIndicator}>{t.yourTurn}</span>
                <button type="button" disabled={busy || !suggestion} onClick={() => {
                  if (suggestion && !busy) {
                    setSelection(suggestion.map(key));
                    cue?.("select");
                  }
                }}>{t.autoSelect}</button>
                <button className={styles.primary} disabled={busy || !validation.valid}
                  onClick={() => send({ action: "play", cards: selected })}>{t.play}</button>
                <button disabled={busy || !previous} onClick={() => send({ action: "pass" })}>{t.pass}</button>
              </div>
              {selected.length > 0 && (
                <div className={styles.hint}>
                  <span>{validation.valid ? t.combos[validation.combo.type] : t.validation(validation.reason)}</span>
                  <button onClick={() => setSelection([])}>{t.deselect} ({selected.length})</button>
                </div>
              )}
            </>
          )}
          <div className={styles.hand} aria-label={t.yourHand}>
            {hand.map(card => {
              const id = key(card);
              const picked = selection.includes(id);
              return (
                <button key={id} aria-label={id} aria-pressed={picked} disabled={busy}
                  onClick={() => {
                    cue?.("select");
                    setSelection(picked ? selection.filter(i => i !== id) : [...selection, id]);
                  }}>
                  <Card card={card} />
                </button>
              );
            })}
          </div>
          <button type="button" className={styles.sort} onClick={onToggleSort}
            aria-label={t.sortHand} aria-pressed={bySuit} title={bySuit ? t.sortRank : t.sortSuit}>
            <span>A</span> ⇄ <span>♥</span>
          </button>
        </>
      )}
    </section>
  );
}
