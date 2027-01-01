import { createContext, useEffect, useRef, useState } from "react";
import { V2_EGG, V2_EGG_COOLDOWN_MS, V2_LOBBY_PEOPLE, type EggThrow, type LobbyPerson } from "../../../shared/platform/v2SocketEvents";
import { getSocket } from "../shared/lib/socket";
import type { V2RoomSnapshot } from "./types";
import styles from "./V2Platform.module.css";

export const EggTargets = createContext<{
  canTarget: (id: string) => boolean;
  send: (id: string) => void;
} | null>(null);

function center(id: string): [number, number] | undefined {
  for (const el of document.querySelectorAll<HTMLElement>("[data-avatar]")) {
    if (el.dataset.avatar !== id) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width && rect.height) return [rect.x + rect.width / 2, rect.y + rect.height / 2];
  }
}

export function eggOrigin(senderUserId: string, room: V2RoomSnapshot<unknown> | null, width: number, height: number,
  avatarCenter: (id: string) => [number, number] | undefined): [number, number] {
  if (room?.members.some(member => member.userId === senderUserId && member.role === "SPECTATOR")) {
    return [width, 0];
  }
  return avatarCenter(senderUserId) ?? [width / 2, height];
}

// Keep the full splat inside the viewport at its largest animated scale.
export function eggImpactPosition(width: number, height: number, random = Math.random): [number, number] {
  const halfSplatWidth = Math.min(width * .70, height * .65) * 1.15 / 2;
  const halfSplatHeight = Math.min(width * .50, height * .45) * 1.15 / 2;
  const rangeX = Math.max(0, Math.min(width * .20, width / 2 - halfSplatWidth));
  const rangeY = Math.max(0, Math.min(height * .20, height / 2 - halfSplatHeight));
  // The sum of two uniform samples favours the centre instead of the edges.
  return [width / 2 + (random() + random() - 1) * rangeX,
    height / 2 + (random() + random() - 1) * rangeY];
}

export function useEggThrows(userId: string, room: V2RoomSnapshot<unknown> | null, ready: boolean, cue: (name: "egg") => void) {
  const [people, setPeople] = useState<LobbyPerson[]>([]);
  const roomId = room?.roomId ?? null;
  const roomRef = useRef(room);
  useEffect(() => { roomRef.current = room; }, [room]);
  const lastSendRef = useRef(-Infinity);
  useEffect(() => {
    if (!ready) return;
    const socket = getSocket();
    const effects = new Set<HTMLDivElement>();
    function show(event: EggThrow) {
      if (event.roomId !== roomId) return;
      let target: [number, number] | undefined;
      if (event.targetUserId === userId) {
        target = eggImpactPosition(innerWidth, innerHeight);
      } else {
        target = center(event.targetUserId);
        if (!target) return;
      }
      const [x, y] = target;
      const [fromX, fromY] = eggOrigin(event.senderUserId, roomRef.current, innerWidth, innerHeight, center);
      const egg = document.createElement("div");
      egg.className = event.targetUserId === userId ? `${styles.egg} ${styles.eggTarget}` : styles.egg;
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
  }, [ready, roomId, cue, userId]);

  return {
    people,
    canTarget: (id: string) => ready && id !== userId && (room
      ? room.members.some(m => m.userId === id && !m.disconnected)
      : people.some(p => p.userId === id)),
    send(targetUserId: string) {
      const socket = getSocket();
      if (!socket.connected) return;
      const now = performance.now();
      if (now - lastSendRef.current < V2_EGG_COOLDOWN_MS) return;
      lastSendRef.current = now;
      socket.volatile.emit(V2_EGG, { roomId, targetUserId });
    },
  };
}
