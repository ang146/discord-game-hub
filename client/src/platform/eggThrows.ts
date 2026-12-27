import { createContext, useEffect, useState } from "react";
import { V2_EGG, V2_LOBBY_PEOPLE, type EggThrow, type LobbyPerson } from "../../../shared/platform/v2SocketEvents";
import { getSocket } from "../shared/lib/socket";
import type { V2RoomSnapshot } from "./types";
import styles from "./V2Platform.module.css";

export const EggTargets = createContext<{
  canTarget: (id: string) => boolean;
  send: (id: string) => void;
} | null>(null);

function center(id: string) {
  for (const el of document.querySelectorAll<HTMLElement>("[data-avatar]")) {
    if (el.dataset.avatar !== id) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width && rect.height) return [rect.x + rect.width / 2, rect.y + rect.height / 2];
  }
}

export function useEggThrows(userId: string, room: V2RoomSnapshot<unknown> | null, ready: boolean, cue: (name: "egg") => void) {
  const [people, setPeople] = useState<LobbyPerson[]>([]);
  const roomId = room?.roomId ?? null;
  useEffect(() => {
    if (!ready) return;
    const socket = getSocket();
    const effects = new Set<HTMLDivElement>();
    function show(event: EggThrow) {
      if (event.roomId !== roomId) return;
      const target = center(event.targetUserId);
      if (!target) return;
      const [x, y] = target;
      const [fromX, fromY] = center(event.senderUserId) ?? [innerWidth / 2, innerHeight];
      const egg = document.createElement("div");
      egg.className = styles.egg;
      egg.setAttribute("aria-hidden", "true");
      egg.style.left = x + "px";
      egg.style.top = y + "px";
      egg.style.setProperty("--dx", fromX - x + "px");
      egg.style.setProperty("--dy", fromY - y + "px");
      egg.onanimationstart = event => {
        if (event.pseudoElement === "::after") cue("egg");
      };
      egg.onanimationend = event => {
        if (event.pseudoElement === "::before") return;
        effects.delete(egg);
        egg.remove();
      };
      effects.add(egg);
      document.body.append(egg);
    }
    socket.on(V2_EGG, show);
    if (roomId === null) {
      socket.on(V2_LOBBY_PEOPLE, setPeople);
      socket.emit(V2_LOBBY_PEOPLE);
    }
    return () => {
      socket.off(V2_EGG, show);
      socket.off(V2_LOBBY_PEOPLE, setPeople);
      for (const egg of effects) egg.remove();
      setPeople([]);
    };
  }, [ready, roomId, cue]);

  return {
    people,
    canTarget: (id: string) => ready && id !== userId && (room
      ? room.members.some(m => m.userId === id && !m.disconnected)
      : people.some(p => p.userId === id)),
    send(targetUserId: string) {
      const socket = getSocket();
      if (socket.connected) socket.volatile.emit(V2_EGG, { roomId, targetUserId });
    },
  };
}
