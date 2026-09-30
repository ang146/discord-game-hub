import { getSocket } from "../lib/socket";
import { createV2SocketClient } from "./v2SocketClient";

export function createDefaultV2SocketClient() {
  return createV2SocketClient(getSocket());
}
