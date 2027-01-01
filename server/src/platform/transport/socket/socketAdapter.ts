import type { V2GameView } from "../../../../../shared/platform/v2GameView";
import { BLACKJACK_ACTION, BLACKJACK_GAME_ID } from "../../../../../shared/games/blackjack/types";
import { readBlackjackRequest } from "../../../games/blackjack/runtime/blackjackRequest";
import { MAHJONG_ACTION, MAHJONG_GAME_ID } from "../../../../../shared/games/mahjong/v2Mahjong";
import { V2_SNAPSHOT_EVENT } from "../../../../../shared/platform/v2SocketEvents";
import { BIG_TWO_GAME_ID } from "../../../../../shared/games/big-two/v2BigTwo";
import type { PlayerPresenceManager } from "../../application/playerPresenceManager";
import type { Server, Socket } from "socket.io";
import {
  PlatformApplicationError,
  type PlatformApplication,
} from "../../application";
import type { TrustedSocketContext, TrustedSocketContextResolver } from "./context";
import {
  V2_SOCKET_EVENTS,
  type TransportFailure,
  type TransportResponse,
  type V2EventResponseData,
} from "./contracts";
import {
  parseBigTwoRequest,
  parseMahjongRequest,
  parseChangeSelectedGameRequest,
  parseCreateRoomRequest,
  parseJoinRoomRequest,
  parseListRoomsRequest,
  parseRoomRequest,
  parseSetReadyRequest,
  parseSpectatorSharingRequest,
  parseScoreVisibilityRequest,
  parseTakeSeatRequest,
  parseLeaveSeatRequest,
  parseTransferHostRequest,
  parseUpdatePreGameConfigRequest,
  TransportPayloadValidationError,
} from "./validation";

export type PlatformApplicationPort = Pick<
  PlatformApplication<V2GameView>,
  | "sync"
  | "subscribe"
  | "gameAction"
  | "listRooms"
  | "createRoom"
  | "getRoom"
  | "joinRoom"
  | "leaveRoom"
  | "takeSeat"
  | "leaveSeat"
  | "becomeSpectator"
  | "setReady"
  | "setSpectatorSharing"
  | "resetSpectatorSharing"
  | "getScore"
  | "setScoreVisibility"
  | "resetScore"
  | "transferHost"
  | "changeSelectedGame"
  | "updatePreGameConfig"
>;

export type V2SocketAdapterLogger = Readonly<{
  error: (message: string, error: unknown) => void;
}>;

export type V2SocketAdapterOptions = Readonly<{
  resolveTrustedContext: TrustedSocketContextResolver;
  presence?: PlayerPresenceManager;
  logger?: V2SocketAdapterLogger;
}>;

type Acknowledge<T> = (response: TransportResponse<T>) => void;
type RequestParser<T> = (payload: unknown) => T;

export function registerV2SocketAdapter(
  io: Server,
  application: PlatformApplicationPort,
  options: V2SocketAdapterOptions,
): void {
  io.on("connection", (socket) => {
    registerV2SocketHandlers(socket, application, options);
    const identity = options.resolveTrustedContext(socket);
    if (!identity) return;
    const disconnect = options.presence?.connect(identity, socket.id);
    const unsubscribe = application.subscribe(guildId => {
      if (identity.guildId !== guildId) return;
      const current = options.resolveTrustedContext(socket);
      if (!current || current.guildId !== guildId || current.userId !== identity.userId) return;
      socket.emit(V2_SNAPSHOT_EVENT, application.sync(current));
    });
    socket.on("disconnect", () => {
      unsubscribe();
      disconnect?.();
    });
  });
}

export function registerV2SocketHandlers(
  socket: Socket,
  application: PlatformApplicationPort,
  options: V2SocketAdapterOptions,
): void {
  registerCommand(socket, V2_SOCKET_EVENTS.SYNC, parseListRoomsRequest, options,
    (_, context) => application.sync(context));
  registerCommand(socket, V2_SOCKET_EVENTS.SET_SPECTATOR_SHARING, parseSpectatorSharingRequest, options,
    (request, context) => application.setSpectatorSharing({
      ...request, guildId: context.guildId, userId: context.userId,
    }));
  registerCommand(socket, V2_SOCKET_EVENTS.RESET_SPECTATOR_SHARING, parseListRoomsRequest, options,
    (_, context) => application.resetSpectatorSharing({ userId: context.userId }));
  registerCommand(socket, V2_SOCKET_EVENTS.SET_SCORE_VISIBILITY, parseScoreVisibilityRequest, options,
    (request, context) => application.setScoreVisibility({ ...request, userId: context.userId, guildId: context.guildId }));
  registerCommand(socket, V2_SOCKET_EVENTS.GET_SCORE, parseListRoomsRequest, options,
    (_, context) => application.getScore({ userId: context.userId }));
  registerCommand(socket, V2_SOCKET_EVENTS.RESET_SCORE, parseListRoomsRequest, options,
    (_, context) => application.resetScore({ userId: context.userId }));
  registerCommand(socket, BLACKJACK_ACTION, payload => {
    const request = readBlackjackRequest(payload);
    if (!request) throw new TransportPayloadValidationError("Invalid Blackjack request");
    return request;
  }, options, (request, { guildId, userId }) => application.gameAction({
    guildId, userId, roomId: request.roomId, gameId: BLACKJACK_GAME_ID, request,
  }));
  registerCommand(socket, MAHJONG_ACTION, parseMahjongRequest, options,
    ({ roomId, ...request }, { guildId, userId }) => application.gameAction({
      guildId, userId, roomId, gameId: MAHJONG_GAME_ID, request,
    }));
  registerCommand(socket, V2_SOCKET_EVENTS.BIG_TWO, parseBigTwoRequest, options,
    (request, context) => application.gameAction({
      guildId: context.guildId, userId: context.userId, roomId: request.roomId,
      gameId: BIG_TWO_GAME_ID, request,
    }));

  registerCommand(
    socket,
    V2_SOCKET_EVENTS.LIST_ROOMS,
    parseListRoomsRequest,
    options,
    (_request, context) =>
      application.listRooms({ guildId: context.guildId }),
  );

  registerCommand(
    socket,
    V2_SOCKET_EVENTS.CREATE_ROOM,
    parseCreateRoomRequest,
    options,
    (request, context) =>
      application.createRoom({
        guildId: context.guildId,
        userId: context.userId,
        displayName: context.displayName,
        ...(context.avatarUrl && { avatarUrl: context.avatarUrl }),
        roomId: request.roomId,
        roomName: request.roomName,
        ...(request.gameId === undefined ? {} : { gameId: request.gameId }),
        ...(request.configuration === undefined ? {} : { configuration: request.configuration }),
      }),
  );

  registerCommand(
    socket,
    V2_SOCKET_EVENTS.GET_ROOM,
    parseRoomRequest,
    options,
    (request, context) =>
      application.getRoom({ guildId: context.guildId, userId: context.userId, roomId: request.roomId }),
  );

  registerCommand(
    socket,
    V2_SOCKET_EVENTS.JOIN_ROOM,
    parseJoinRoomRequest,
    options,
    (request, context) =>
      application.joinRoom({
        guildId: context.guildId,
        userId: context.userId,
        displayName: context.displayName,
        ...(context.avatarUrl && { avatarUrl: context.avatarUrl }),
        roomId: request.roomId,
        preference: request.preference,
      }),
  );

  registerCommand(
    socket,
    V2_SOCKET_EVENTS.LEAVE_ROOM,
    parseRoomRequest,
    options,
    (request, context) =>
      application.leaveRoom({
        guildId: context.guildId,
        userId: context.userId,
        roomId: request.roomId,
      }),
  );

  registerCommand(
    socket,
    V2_SOCKET_EVENTS.TAKE_SEAT,
    parseTakeSeatRequest,
    options,
    (request, context) =>
      application.takeSeat({
        ...request,
        guildId: context.guildId,
        userId: context.userId,
      }),
  );

  registerCommand(
    socket,
    V2_SOCKET_EVENTS.LEAVE_SEAT,
    parseLeaveSeatRequest,
    options,
    (request, context) => application.leaveSeat({ ...request, guildId: context.guildId, userId: context.userId }),
  );

  registerCommand(
    socket,
    V2_SOCKET_EVENTS.BECOME_SPECTATOR,
    parseRoomRequest,
    options,
    (request, context) =>
      application.becomeSpectator({
        guildId: context.guildId,
        userId: context.userId,
        roomId: request.roomId,
      }),
  );

  registerCommand(
    socket,
    V2_SOCKET_EVENTS.SET_READY,
    parseSetReadyRequest,
    options,
    (request, context) =>
      application.setReady({
        guildId: context.guildId,
        userId: context.userId,
        roomId: request.roomId,
        ready: request.ready,
      }),
  );

  registerCommand(
    socket,
    V2_SOCKET_EVENTS.TRANSFER_HOST,
    parseTransferHostRequest,
    options,
    (request, context) =>
      application.transferHost({
        guildId: context.guildId,
        userId: context.userId,
        roomId: request.roomId,
        newHostUserId: request.newHostUserId,
      }),
  );

  registerCommand(
    socket,
    V2_SOCKET_EVENTS.CHANGE_SELECTED_GAME,
    parseChangeSelectedGameRequest,
    options,
    (request, context) =>
      application.changeSelectedGame({
        guildId: context.guildId,
        userId: context.userId,
        roomId: request.roomId,
        gameId: request.gameId,
        ...(request.configuration === undefined ? {} : { configuration: request.configuration }),
      }),
  );

  registerCommand(
    socket,
    V2_SOCKET_EVENTS.UPDATE_PRE_GAME_CONFIG,
    parseUpdatePreGameConfigRequest,
    options,
    (request, context) =>
      application.updatePreGameConfig({
        guildId: context.guildId,
        userId: context.userId,
        roomId: request.roomId,
        configuration: request.configuration,
      }),
  );
}

function registerCommand<TRequest, TEvent extends keyof V2EventResponseData>(
  socket: Socket,
  event: TEvent,
  parseRequest: RequestParser<TRequest>,
  options: V2SocketAdapterOptions,
  operation: (
    request: TRequest,
    context: TrustedSocketContext,
  ) => V2EventResponseData[TEvent],
): void {
  const onEvent = socket.on.bind(socket) as (
    eventName: string,
    listener: (payload: unknown, rawAcknowledge: unknown) => void,
  ) => void;

  onEvent(
    event,
    (payload: unknown, rawAcknowledge: unknown) => {
      if (typeof rawAcknowledge !== "function") return;
      const acknowledge = rawAcknowledge as Acknowledge<V2EventResponseData[TEvent]>;
      let response: TransportResponse<V2EventResponseData[TEvent]>;

      try {
        const context = options.resolveTrustedContext(socket);
        if (context === null) {
          response = {
            ok: false,
            error: {
              code: "AUTHENTICATION_REQUIRED",
              message: "A trusted socket identity is required",
            },
          };
        } else {
          assertTrustedContext(context);
          const request = parseRequest(payload);
          response = { ok: true, data: operation(request, context) };
        }
      } catch (error) {
        response = mapError(event, error, options.logger ?? console);
      }

      acknowledge(response);
    },
  );
}

function assertTrustedContext(
  context: TrustedSocketContext,
): asserts context is TrustedSocketContext {
  if (
    !context.userId.trim() ||
    !context.guildId.trim() ||
    !context.displayName.trim()
  ) {
    throw new Error("Trusted socket context resolver returned incomplete identity data");
  }
}

function mapError(
  event: keyof V2EventResponseData,
  error: unknown,
  logger: V2SocketAdapterLogger,
): TransportFailure {
  if (error instanceof TransportPayloadValidationError) {
    return {
      ok: false,
      error: { code: "INVALID_REQUEST", message: error.message },
    };
  }

  if (error instanceof PlatformApplicationError) {
    return {
      ok: false,
      error: { code: error.code, message: error.message },
    };
  }

  logger.error(
    `[v2 socket] Unexpected error for ${event}`,
    "Internal error (details omitted to protect player data)",
  );
  return {
    ok: false,
    error: {
      code: "INTERNAL_ERROR",
      message: "An unexpected server error occurred",
    },
  };
}
