import type { Socket } from "socket.io";

export type TrustedSocketContext = Readonly<{
  userId: string;
  guildId: string;
  displayName: string;
}>;

export type TrustedSocketContextResolver = (
  socket: Socket,
) => TrustedSocketContext | null;

/**
 * The current production server has no verified server-side Discord session
 * bound to a Socket.IO connection. Registering this resolver keeps the V2
 * boundary closed until a later authentication task can inject trusted data.
 */
export const unavailableTrustedSocketContext: TrustedSocketContextResolver = () =>
  null;
