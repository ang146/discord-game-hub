import { useMessages } from "../shared/i18n/locale";
import { useCallback, useEffect, useState } from "react";
import { PlatformAudio, usePlatformAudio } from "./audio/audio";
import { mahjongFirstOpeningCues, mahjongCueDelay } from "../games/mahjong/mahjongAudio";
import { bigTwoCues } from "../games/big-two/bigTwoAudio";
import type { V2RoomSnapshot } from "./types";
import type { V2GameView } from "./platformState";
import { createMahjongSocketClient } from "./v2SocketClient";
import { getSocket } from "../shared/lib/socket";
import { useV2Platform } from "./useV2Platform";
import { EggTargets, useEggThrows } from "./eggThrows";
import { V2LobbyView } from "./V2LobbyView";
import { V2RoomView } from "./V2RoomView";
import type { OrientationClient } from "../games/big-two/bigTwoOrientation";
import type { VoiceSource } from "./useVoiceState";
import { getDefaultV2RoomName } from "./platformState";
import type { OpenExternalLink } from "../shared/policyLinks";
import styles from "./V2Platform.module.css";

type Props = Readonly<{
  sdk: OrientationClient & VoiceSource;
  openExternalLink?: OpenExternalLink;
  userId: string;
  displayName: string;
}>;

export function V2PlatformPage({ userId, displayName, sdk, openExternalLink }: Props) {
  const [mahjongClient] = useState(() => createMahjongSocketClient(getSocket()));
  const audio = usePlatformAudio(userId);
  const { player } = audio;
  const soundUpdate = useCallback((before: V2RoomSnapshot<V2GameView> | null, after: V2RoomSnapshot<V2GameView> | null) => {
    const bigTwo = (room: V2RoomSnapshot<V2GameView> | null): V2RoomSnapshot | null => {
      if (room?.selectedGame.gameId !== "big-two" || (room.game && !("round" in room.game))) return null;
      return { ...room, game: room.game };
    };
    const opening = mahjongFirstOpeningCues(before, after);
    opening.forEach((cue, index) => player.cue(cue, mahjongCueDelay(opening, index)));
    const cues = bigTwoCues(bigTwo(before), bigTwo(after), userId);
    const turnDelay = cues[0] === "deal" ? 0.38 : 0.14;
    for (const cue of cues) player.cue(cue, cue === "turn" ? turnDelay : 0);
  }, [player, userId]);
  const platform = useV2Platform(undefined, soundUpdate);
  const ready = platform.connectionState === "READY";
  const selectedGame = platform.room?.selectedGame.gameId;
  useEffect(() => {
    if (selectedGame === "mahjong") player.prepare("dice");
    if (selectedGame === "blackjack") player.prepare("blackjack");
  }, [player, selectedGame]);
  const eggTargets = useEggThrows(userId, platform.room, ready, player.cue);
  useEffect(() => () => player.stopEffects(), [player, ready, platform.room?.roomId]);
  const t = useMessages();
  const [draft, setRoomName] = useState<string>();
  const [gameId,setGameId] = useState("big-two");
  const roomName = draft ?? getDefaultV2RoomName(displayName, t);

  function createRoom() {
    const trimmedName = roomName.trim();
    if (!trimmedName) return;
    void platform.createRoom({
      roomId: crypto.randomUUID(),
      roomName: trimmedName,
      gameId,
    });
  }

  const room = platform.room;
  const game = room?.game;
  const roomProps = {
    sdk, openExternalLink, games: platform.games, onChangeGame: platform.changeSelectedGame, userId,
    isBusy: platform.isBusy || !ready, onLeave: platform.leaveRoom, onTakeSeat: platform.takeSeat,
    onBecomeSpectator: platform.becomeSpectator, onSetReady: platform.setReady,
    onSetSpectatorSharing: platform.setSpectatorSharing, onTransferHost: platform.transferHost,
    onSetScoreVisibility: platform.setScoreVisibility,
  };

  return (
    <main className={styles.page}>
      {platform.errorMessage && (
        <div className={styles.errorBanner} role="alert">
          <span>{platform.errorMessage}</span>
          <button
            type="button"
            className={styles.dismissButton}
            onClick={platform.retry}
            disabled={platform.isBusy || platform.connectionState === "CONNECTING"}
          >
            {t.retry}
          </button>
        </div>
      )}

      <PlatformAudio value={audio}>
        <EggTargets value={eggTargets}>
          <div className={styles.contentArea}>
            {room ? (
              room.selectedGame.gameId === "blackjack" && (!game || "roundId" in game)
                ? <V2RoomView key={platform.connectionState} {...roomProps} blackjack
                    room={{ ...room, game }} onBlackjack={platform.blackjack} onLeaveSeat={platform.leaveSeat} addingChips={platform.addingChips} onSetBlackjackDeckCount={platform.setBlackjackDeckCount} />
                : room.selectedGame.gameId === "mahjong" && (!game || "handNumber" in game)
                  ? <V2RoomView key={platform.connectionState} {...roomProps} mahjong
                      room={{ ...room, game }} mahjongClient={mahjongClient} />
                  : !game || "round" in game
                    ? <V2RoomView key={platform.connectionState} {...roomProps} room={{ ...room, game }}
                        onPlay={platform.play} onSetBotLevel={platform.setBotLevel} />
                    : null
            ) : (
              <V2LobbyView
                games={platform.games}
                gameId={gameId}
                onGameChange={setGameId}
                people={eggTargets.people}
                lobby={platform.lobby}
                connectionState={platform.connectionState}
                hasError={platform.errorMessage !== null}
                isBusy={platform.isBusy}
                roomName={roomName}
                onRoomNameChange={setRoomName}
                onCreateRoom={createRoom}
                onResetSpectatorSharing={platform.resetSpectatorSharing}
                accountScore={platform.accountScore}
                getScore={platform.getScore}
                onSetScoreVisibility={platform.setScoreVisibility}
                onResetScore={platform.resetScore}
                openExternalLink={openExternalLink}
                onJoin={(roomId) => platform.joinRoom(roomId, "AUTO_SEAT")}
                onSpectate={(roomId) => platform.joinRoom(roomId, "SPECTATE")}
              />
            )}
          </div>
        </EggTargets>
      </PlatformAudio>
    </main>
  );
}
