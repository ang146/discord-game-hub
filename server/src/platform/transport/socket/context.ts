import type { Socket } from "socket.io";

export type TrustedSocketContext = Readonly<{
  userId: string;
  guildId: string;
  displayName: string;
  avatarUrl?: string;
}>;

export type TrustedSocketContextResolver = (
  socket: Socket,
) => TrustedSocketContext | null;

/** Fail-closed fallback for adapters without a trusted identity provider. */
export const unavailableTrustedSocketContext: TrustedSocketContextResolver = () =>
  null;
