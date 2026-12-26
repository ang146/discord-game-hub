import type { Server } from "socket.io";
import {
  registerV2SocketSessionAuthentication,
  resolveV2SocketContext,
  type V2SessionStore,
} from "../auth/session";
import { PlatformApplication } from "./application";
import { bigTwoRegistration } from "../games/big-two/runtime/bigTwoGame";
import { PlayerPresenceManager } from "./application/playerPresenceManager";
import { registerV2SocketAdapter } from "./transport/socket";
import { registerAvatarInteractions } from "./transport/socket/avatarInteractions";

export function createV2Platform() {
  return new PlatformApplication([bigTwoRegistration]);
}

export function attachV2Platform(io: Server, sessions: V2SessionStore) {
  const platform = createV2Platform();
  const presence = new PlayerPresenceManager(60_000, (identity, transition) =>
    platform.presenceChanged(identity, transition));
  registerV2SocketSessionAuthentication(io, sessions);
  registerV2SocketAdapter(io, platform, { presence, resolveTrustedContext: resolveV2SocketContext });
  registerAvatarInteractions(io, platform, resolveV2SocketContext);
  return () => {
    presence.dispose();
    platform.dispose();
  };
}
