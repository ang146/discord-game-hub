import { MahjongSettings } from "../games/mahjong/MahjongSettings";
import type { createMahjongSocketClient } from "./v2SocketClient";
import type { MahjongSnapshot } from "../../../shared/games/mahjong/v2Mahjong";
import { MahjongTable } from "../games/mahjong/MahjongTable";
import { V2Avatar } from "./V2Avatar";
import { AudioControls } from "./audio/AudioControls";
import { BOT_LEVELS, type BigTwoAction } from "../../../shared/games/big-two/v2BigTwo";
import { isBotLevel, type BotLevel } from "../../../shared/platform/types";
import { Countdown, V2BigTwo } from "../games/big-two/V2BigTwo";
import { BigTwoViewport } from "../games/big-two/BigTwoViewport";
import type { OrientationClient } from "../games/big-two/bigTwoOrientation";
import { SpeakingUsers, useRoomVoice, type VoiceSource } from "./useVoiceState";
import { useState } from "react";
import type { ReactNode } from "react";
import type { V2RoomSnapshot } from "./types";
import { V2RoomPreview } from "./V2RoomPreview";
import { useMessages } from "../shared/i18n/locale";
import { LanguageSelect } from "../shared/i18n/Language";
import styles from "./V2Platform.module.css";

type Props = Readonly<{
  sdk?: OrientationClient & VoiceSource;
  userId: string;
  isBusy: boolean;
  onLeave: () => Promise<void>;
  onTakeSeat: (seatNumber?: number) => Promise<void>;
  onBecomeSpectator: () => Promise<void>;
  onSetReady: (ready: boolean) => Promise<void>;
  onSetSpectatorSharing: (enabled: boolean) => Promise<void>;
  onTransferHost: (newHostUserId: string) => Promise<void>;
}> & ({
  mahjong: true;
  mahjongClient: Pick<ReturnType<typeof createMahjongSocketClient>, "mahjong" | "updatePreGameConfig">;
  room: V2RoomSnapshot<MahjongSnapshot>;
  onPlay?: never;
  onSetBotLevel?: never;
} | {
  mahjong?: false;
  mahjongClient?: never;
  room: V2RoomSnapshot;
  onPlay: (action: BigTwoAction) => Promise<void>;
  onSetBotLevel: (level: BotLevel) => Promise<void>;
});

export function V2RoomView(props: Props) {
  const voice = useRoomVoice(props.sdk);
  const t = useMessages();
  const status = t.voice[voice.status];
  return (
    <SpeakingUsers.Provider value={voice.speakers}>
      <RoomContent key={props.userId + props.room.selectedGame.gameId} {...props} voiceStatus={voice.detail ? status + " · " + voice.detail : status} />
    </SpeakingUsers.Provider>
  );
}

function RoomContent({
  mahjong,
  mahjongClient,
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
  const t = useMessages();
  const title = mahjong ? t.mahjong : room.selectedGame.displayName;
  const drawKey = "v2.mahjong.draw." + userId;
  const [autoDraw, setAutoDraw] = useState(() => {
    try { return !mahjong || localStorage.getItem(drawKey) !== "manual"; }
    catch { return true; }
  });
  const [bySuit, setBySuit] = useState(false);
  const [transferTarget, setTransferTarget] = useState("");
  const currentMember = room.members.find((member) => member.userId === userId);
  const needsSettings = mahjong && !room.game && !Object.keys(room.preGameConfiguration).length;
  const isHost = room.hostUserId === userId;
  const seatedCount = room.seats.filter((seat) => seat.userId !== null).length;
  const availableSeat = room.seats.some((seat) => seat.userId === null);
  const otherMembers = room.members.filter((member) => member.userId !== userId);
  const hostName = room.members.find((member) => member.userId === room.hostUserId)?.displayName
    ?? room.hostUserId
    ?? t.noHost;

  let currentSeatActions: ReactNode = null;
  if (currentMember?.role === "SEATED_PLAYER") {
    currentSeatActions = (
      <>
        <button
          type="button"
          className={currentMember.ready ? styles.secondaryButton : styles.primaryButton}
          onClick={() => void onSetReady(!currentMember.ready)}
          disabled={isBusy || needsSettings || room.status !== "WAITING"}
        >
          {currentMember.ready ? t.unready : t.ready}
        </button>
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={() => void onBecomeSpectator()}
          disabled={isBusy || room.status !== "WAITING"}
        >
          {t.spectate}
        </button>
      </>
    );
  }

  const spectators = (
    <section className={styles.spectatorPanel} aria-label={t.spectators}>
      <div className={styles.sidePanelHeading}>
        <h3>{t.spectators}</h3>
        <span className={styles.countPill}>{room.spectators.length}</span>
      </div>
      {room.spectators.length === 0 ? (
        <p className={styles.mutedText}>{t.noSpectators}</p>
      ) : (
        <ul className={styles.spectatorList}>
          {room.spectators.map((member) => (
            <li key={member.userId}>
              <V2Avatar userId={member.userId} className={styles.spectatorAvatar} displayName={member.displayName} src={member.avatarUrl} />
              <span className={styles.spectatorName}>
                {member.displayName}{member.userId === userId ? ` · ${t.you}` : ""}{member.disconnected ? ` · ${t.offline}` : ""}
              </span>
              {member.userId === userId && !room.game && (
                <button
                  type="button"
                  className={styles.primaryButton}
                  onClick={() => void onTakeSeat()}
                  disabled={isBusy || !availableSeat}
                >
                  {!availableSeat ? t.full : t.takeSeat}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <section className={room.game ? styles.liveRoom : styles.roomView} aria-label={t.room(room.name)}>
      <header className={styles.roomHeading}>
        {room.game ? (
          <div className={styles.gameHeading} data-mahjong={mahjong}>
            <div><strong>{mahjong ? title : t.game.toUpperCase()}</strong><span>{room.name}</span> · {t.round(mahjong ? room.game.handNumber : room.game.round)}</div>
          </div>
        ) : (
          <div className={styles.roomIdentity}>
            <h2>{room.name}</h2>
            <span className={styles.gameTag}>{room.selectedGame.gameId === "big-two" ? t.game : title}</span>
          </div>
        )}
        <div className={styles.roomHeaderActions}>
          <button
            type="button"
            className={styles.dangerButton}
            onClick={() => void onLeave()}
            disabled={isBusy}
          >
            {t.leave}
          </button>
          <details className={styles.moreMenu}>
            <summary>{t.more}</summary>
            <div className={styles.morePanel}>
              <label className={styles.sharing}>
                <input type="checkbox" checked={room.spectatorSharing ?? false} disabled={isBusy}
                  onChange={event => void onSetSpectatorSharing(event.target.checked)} />
                {t.sharing}
              </label>
              {room.game && spectators}
              <AudioControls />
              {mahjong && <label className={styles.sharing}>
                <input type="checkbox" checked={autoDraw} onChange={event => {
                  const auto = event.target.checked;
                  setAutoDraw(auto);
                  try { localStorage.setItem(drawKey,auto ? "auto" : "manual"); } catch { /* Session only. */ }
                }}/>
                {t.autoDraw}
              </label>}
              {mahjong && <MahjongSettings key={JSON.stringify(room.preGameConfiguration)}
                config={room.preGameConfiguration} disabled={isBusy || !isHost || room.status !== "WAITING"}
                save={value => mahjongClient.updatePreGameConfig(room.roomId,value)} />}
              <dl className={styles.roomDetails}>
                <div><dt>{t.host}</dt><dd>{hostName}</dd></div>
                <div><dt>{t.players}</dt><dd>{seatedCount} / {room.seats.length}</dd></div>
                <div><dt>{t.status}</dt><dd>{room.status === "WAITING" ? t.waiting : t.playing}</dd></div>
              </dl>
              {sdk && <p className={styles.menuNote}>{t.speakingIndicator} · {voiceStatus}</p>}
              <label className={styles.fieldLabel}>
                {t.language}
                <LanguageSelect />
              </label>
              {!mahjong && <label className={styles.fieldLabel}>
                {t.difficulty}
                <select value={isBotLevel(room.preGameConfiguration.botLevel) ? room.preGameConfiguration.botLevel : "easy"}
                  disabled={isBusy || !isHost || room.status !== "WAITING"}
                  onChange={event => {
                    const level = event.target.value;
                    if (isBotLevel(level)) void onSetBotLevel(level);
                  }}>
                  {BOT_LEVELS.map(level => (
                    <option key={level} value={level}>{t.levels[level]}</option>
                  ))}
                </select>
              </label>}
              {isHost && otherMembers.length > 0 && (
                <div className={styles.hostControls}>
                  <label className={styles.fieldLabel} htmlFor="v2-host-target">
                    {t.transfer}
                    <select
                      id="v2-host-target"
                      value={transferTarget}
                      onChange={(event) => setTransferTarget(event.target.value)}
                      disabled={isBusy || room.status !== "WAITING"}
                    >
                      <option value="">{t.chooseMember}</option>
                      {otherMembers.map((member) => (
                        <option value={member.userId} key={member.userId}>
                          {member.displayName} · {member.role === "SEATED_PLAYER" ? t.player : t.spectator}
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
                    {t.transferButton}
                  </button>
                </div>
              )}
              {isHost && otherMembers.length === 0 && (
                <p className={styles.menuNote}>{t.hostNote}</p>
              )}
            </div>
          </details>
        </div>
      </header>

      {mahjong && room.game ? <MahjongTable autoDraw={autoDraw} room={{...room,game:room.game}} userId={userId} busy={isBusy}
        send={mahjongClient.mahjong} /> : !mahjong && room.game ? (
        <BigTwoViewport sdk={sdk}>
          <V2BigTwo key={[room.game.runtimeId, room.game.round, userId, currentMember?.role, room.game.hand.length].join(":")}
            room={room} game={room.game}
            userId={userId} busy={isBusy} onPlay={onPlay} onSpectate={onBecomeSpectator}
            onTakeSeat={onTakeSeat} bySuit={bySuit} onToggleSort={() => setBySuit(value => !value)} />
        </BigTwoViewport>
      ) : (
        <div className={styles.roomWorkspace}>
          <div className={styles.tableArea}>
            {mahjong || room.selectedGame.gameId === "big-two" ? (
              <V2RoomPreview
                title={mahjong ? title : undefined}
                room={room}
                currentUserId={userId}
                currentSeatActions={currentSeatActions}
                onChooseSeat={room.status === "WAITING" && currentMember?.role === "SPECTATOR"
                  ? onTakeSeat : undefined}
                isBusy={isBusy}
              />
            ) : (
              <div className={styles.unsupportedPreview}>
                {t.previewUnavailable(room.selectedGame.displayName)}
              </div>
            )}
          </div>

          <aside className={styles.roomSidePanel}>
            {spectators}

            <div className={room.canStart ? styles.eligibilityReady : styles.eligibilityWaiting} role="status">
              {room.startsAt ? (
                <>{t.starting} <Countdown key={room.serverTime} deadline={room.startsAt} serverTime={room.serverTime} /></>
              ) : needsSettings ? t.mahjongSetup : t.waitingReady}
            </div>
            {!currentMember && (
              <p className={styles.mutedText}>{t.missingMember}</p>
            )}
          </aside>
        </div>
      )}
    </section>
  );
}
