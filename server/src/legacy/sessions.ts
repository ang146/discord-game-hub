import type { Server, Socket } from "socket.io";
import type {
  Card,
  Player,
  PlayedTurn,
  VoteChoice,
  GameHandPayload,
  GameTurnState,
} from "../../../shared/types";
export { deal } from "../games/big-two/rules/deal";

// ─── GameSession type ─────────────────────────────────────────────────────────

export type GameSession = {
  hands: Map<string, Card[]>;
  currentTurn: string;
  centerPile: PlayedTurn[];
  turnOrder: string[];
  isFirstTurn: boolean;
  freeTurn: boolean;
  passCount: number;
  lastPlayedBy: string | null;
  botTimeout: ReturnType<typeof setTimeout> | null;
  phase: "playing" | "voting";
  votes: Map<string, VoteChoice | null>;
  voteTimeout: ReturnType<typeof setTimeout> | null;
  voteDeadline: number;
};

export const gameSessions = new Map<string, GameSession>();

// ─── Broadcast helpers ────────────────────────────────────────────────────────

export function broadcastTurn(
  io: Server,
  roomId: string,
  session: GameSession,
): void {
  const state: GameTurnState = {
    currentTurn: session.currentTurn,
    centerPile: session.centerPile,
    playerCardCounts: session.turnOrder.map((uid) => ({
      userId: uid,
      count: session.hands.get(uid)?.length ?? 0,
    })),
    freeTurn: session.freeTurn,
  };
  io.to(roomId).emit("game:turn", state);
}

function sendHandToSocket(
  sock: Socket,
  session: GameSession,
  gamePlayers: Player[],
): void {
  const uid = sock.data.userId as string | undefined;
  if (!uid) return;
  const hand = session.hands.get(uid) ?? [];
  const playerCardCounts = gamePlayers.map((p) => ({
    userId: p.userId,
    count: session.hands.get(p.userId)?.length ?? 0,
  }));
  const payload: GameHandPayload = { hand, playerCardCounts };
  sock.emit("game:hand", payload);
}

export function broadcastHands(
  io: Server,
  roomId: string,
  session: GameSession,
  gamePlayers: Player[],
): void {
  io.sockets.sockets.forEach((sock) => {
    if (sock.rooms.has(roomId)) sendHandToSocket(sock, session, gamePlayers);
  });
}
