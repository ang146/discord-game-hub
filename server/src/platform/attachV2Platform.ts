import type { Server } from "socket.io";
import {
  registerV2SocketSessionAuthentication,
  resolveV2SocketContext,
  type V2SessionStore,
} from "../auth/session";
import { PlatformApplication } from "./application";
import type { SpectatorSharingStore } from "./application/spectatorSharingStore";
import { bigTwoRegistration } from "../games/big-two/runtime/bigTwoGame";
import { mahjongTestRegistration } from "../games/mahjong/runtime/mahjongGame";
import { loadLocalChampion } from "../games/mahjong/bot/localChampion";
import type { BigTwoSnapshot } from "../../../shared/games/big-two/v2BigTwo";
import type { MahjongSnapshot } from "../../../shared/games/mahjong/v2Mahjong";
import { PlayerPresenceManager } from "./application/playerPresenceManager";
import { registerV2SocketAdapter } from "./transport/socket";
import { registerAvatarInteractions } from "./transport/socket/avatarInteractions";

export function createV2Platform() {
  return new PlatformApplication([bigTwoRegistration]);
}

export function attachV2Platform(io: Server, sessions: V2SessionStore, options: {
  enableMahjong?: boolean;
  localModelRoot?: string;
  sharingStore?: SpectatorSharingStore;
} = {}) {
  if (options.localModelRoot && process.env.NODE_ENV === "production")
    throw new Error("Local Mahjong weights are for development only");
  const strategy = options.enableMahjong && options.localModelRoot
    ? loadLocalChampion(options.localModelRoot) : undefined;
  const platform = new PlatformApplication<BigTwoSnapshot | MahjongSnapshot>([
    bigTwoRegistration,
    ...(options.enableMahjong ? [mahjongTestRegistration(Math.random, 6000,
      strategy ? { strategy, delayMs: 550 } : undefined, false, true)] : []),
  ], undefined, options.sharingStore);
  const presence = new PlayerPresenceManager(60_000, (identity, transition) =>
    platform.presenceChanged(identity, transition));
  registerV2SocketSessionAuthentication(io, sessions);
  registerV2SocketAdapter(io, platform, { presence, resolveTrustedContext: resolveV2SocketContext, enableMahjong: options.enableMahjong });
  registerAvatarInteractions(io, platform, resolveV2SocketContext);
  return () => {
    presence.dispose();
    platform.dispose();
  };
}
