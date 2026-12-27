import { getSocket } from "../shared/lib/socket";
import { createV2SocketClient } from "./v2SocketClient";

import type { V2GameView } from "./platformState";

export function createDefaultV2SocketClient() {
  return createV2SocketClient<V2GameView>(getSocket());
}
