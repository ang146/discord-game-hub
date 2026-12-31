import type { Server } from "socket.io";
import {
  registerV2SocketSessionAuthentication,
  resolveV2SocketContext,
  type V2SessionStore,
} from "../auth/session";
import { PlatformApplication } from "./application";
import type { SpectatorSharingStore } from "./application/spectatorSharingStore";
import { ScoreService, type ScoreStore } from "./application/scoreService";
import { createBigTwoRegistration } from "../games/big-two/runtime/bigTwoGame";
import { mahjongTestRegistration } from "../games/mahjong/runtime/mahjongGame";
import { loadChampion } from "../games/mahjong/bot/localChampion";
import type { V2GameView } from "../../../shared/platform/v2GameView";
import { blackjackRegistration, type BlackjackRegistrationOptions } from "../games/blackjack/runtime/blackjackGame";
import { PlayerPresenceManager } from "./application/playerPresenceManager";
import { registerV2SocketAdapter } from "./transport/socket";
import { registerAvatarInteractions } from "./transport/socket/avatarInteractions";

export function createV2Platform(scores = new ScoreService()) {
  return new PlatformApplication([createBigTwoRegistration(scores)], undefined, undefined, scores);
}

export function attachV2Platform(io: Server, sessions: V2SessionStore, options: {
  sharingStore?: SpectatorSharingStore;
  scoreStore?: ScoreStore;
  blackjackShoeFactory?: BlackjackRegistrationOptions["shoeFactory"];
} = {}) {
  const strategy = loadChampion();
  const scores = new ScoreService(options.scoreStore);
  const platform = new PlatformApplication<V2GameView>([
    createBigTwoRegistration(scores),
    mahjongTestRegistration(Math.random, 6000,
      { strategy, delayMs: 550 }, false, true, scores),
    blackjackRegistration({ scoreRounds: scores, shoeFactory: options.blackjackShoeFactory }),
  ], undefined, options.sharingStore, scores);
  const presence = new PlayerPresenceManager(60_000, (identity, transition) =>
    platform.presenceChanged(identity, transition));
  registerV2SocketSessionAuthentication(io, sessions);
  registerV2SocketAdapter(io, platform, { presence, resolveTrustedContext: resolveV2SocketContext });
  registerAvatarInteractions(io, platform, resolveV2SocketContext);
  return () => {
    presence.dispose();
    platform.dispose();
    scores.dispose();
  };
}
