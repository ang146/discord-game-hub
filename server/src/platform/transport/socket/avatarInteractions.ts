import type { Server, Socket } from "socket.io";
import { V2_EGG, V2_LOBBY_PEOPLE, type EggThrow, type LobbyPerson, V2_EGG_COOLDOWN_MS } from "../../../../../shared/platform/v2SocketEvents";
import type { PlatformApplication } from "../../application";
import type { TrustedSocketContextResolver } from "./context";

export function registerAvatarInteractions(
  io: Server,
  platform: Pick<PlatformApplication, "memberRoomId" | "subscribe">,
  resolve: TrustedSocketContextResolver,
) {
  const cooldown = new Set<string>();

  function audience(guildId: string, roomId: string | null) {
    const people = new Map<string, LobbyPerson>();
    const sockets: Socket[] = [];
    for (const socket of io.sockets.sockets.values()) {
      const peer = resolve(socket);
      if (peer?.guildId !== guildId || platform.memberRoomId(peer) !== roomId) continue;
      const { userId, displayName, avatarUrl } = peer;
      people.set(userId, { userId, displayName, avatarUrl });
      sockets.push(socket);
    }
    return { people, sockets };
  }

  function refreshLobby(guildId: string) {
    const { people, sockets } = audience(guildId, null);
    const list = [...people.values()];
    for (const socket of sockets) socket.emit(V2_LOBBY_PEOPLE, list);
  }

  io.on("connection", socket => {
    const identity = resolve(socket);
    if (!identity) return;
    const { guildId, userId } = identity;
    let roomId = platform.memberRoomId(identity);
    if (roomId === null) refreshLobby(guildId);
    const unsubscribe = platform.subscribe(changed => {
      if (changed !== guildId) return;
      const next = platform.memberRoomId(identity);
      if (next === roomId) return;
      roomId = next;
      refreshLobby(guildId);
    });
    socket.on("disconnect", () => {
      unsubscribe();
      if (roomId === null) refreshLobby(guildId);
    });
    socket.on(V2_LOBBY_PEOPLE, () => {
      const sender = resolve(socket);
      if (sender && platform.memberRoomId(sender) === null) {
        socket.emit(V2_LOBBY_PEOPLE, [...audience(guildId, null).people.values()]);
      }
    });
    socket.on(V2_EGG, (data: unknown) => {
      if (!data || typeof data !== "object" || !("targetUserId" in data) || !("roomId" in data)) return;
      const { targetUserId } = data;
      if (typeof targetUserId !== "string" || targetUserId === userId || cooldown.has(userId)) return;
      const sender = resolve(socket);
      if (!sender || sender.guildId !== guildId || sender.userId !== userId) return;
      const scope = platform.memberRoomId(sender);
      if (scope !== data.roomId) return;
      cooldown.add(userId);
      setTimeout(() => cooldown.delete(userId), V2_EGG_COOLDOWN_MS).unref();
      const { people, sockets } = audience(guildId, scope);
      if (!people.has(targetUserId)) return;
      const event: EggThrow = { roomId: scope, senderUserId: userId, targetUserId };
      for (const peer of sockets) peer.emit(V2_EGG, event);
    });
  });
}
