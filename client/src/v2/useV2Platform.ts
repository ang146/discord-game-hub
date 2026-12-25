import type { BigTwoAction } from "../../../shared/v2BigTwo";
import type { BotLevel } from "../../../shared/types";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import {
  getV2ErrorMessage,
  V2ClientError,
  type V2ConnectionState,
  type V2SocketClient,
} from "./v2SocketClient";
import { createDefaultV2SocketClient } from "./defaultClient";
import type {
  V2CreateRoomRequest,
  V2JoinPreference,
  V2LobbySnapshot,
  V2RoomSnapshot,
} from "./types";
import {
  handleV2PlatformConnectionState,
  initialV2PlatformDataState,
  refreshV2LobbyAfterLeave,
  reduceV2PlatformDataState,
  V2PlatformConnectionLifecycle,
} from "./platformState";

export type V2PlatformState = Readonly<{
  lobby: V2LobbySnapshot | null;
  room: V2RoomSnapshot | null;
  connectionState: V2ConnectionState;
  isBusy: boolean;
  errorMessage: string | null;
  refreshLobby: () => Promise<void>;
  play: (action: BigTwoAction) => Promise<void>;
  setBotLevel: (level: BotLevel) => Promise<void>;
  retry: () => void;
  createRoom: (request: V2CreateRoomRequest) => Promise<void>;
  joinRoom: (roomId: string, preference: V2JoinPreference) => Promise<void>;
  leaveRoom: () => Promise<void>;
  takeSeat: (seatNumber?: number) => Promise<void>;
  becomeSpectator: () => Promise<void>;
  setReady: (ready: boolean) => Promise<void>;
  setSpectatorSharing: (enabled: boolean) => Promise<void>;
  transferHost: (newHostUserId: string) => Promise<void>;
  changeSelectedGame: (gameId: string) => Promise<void>;
}>;

export function useV2Platform(
  client?: V2SocketClient,
): V2PlatformState {
  const [defaultClient] = useState(() => client ?? createDefaultV2SocketClient());
  const activeClient = client ?? defaultClient;
  const [state, dispatch] = useReducer(
    reduceV2PlatformDataState,
    initialV2PlatformDataState,
  );
  const [connectionState, setConnectionState] = useState(
    () => activeClient.getConnectionState(),
  );
  const [pending, setPending] = useState(0);
  const connectionEpoch = useRef(0);
  const lobbyRefreshInFlight = useRef<Promise<void> | null>(null);
  const revision = useRef(0);
  const currentRoomRef = useRef(state.room);
  currentRoomRef.current = state.room;
  const connectionLifecycleRef = useRef<V2PlatformConnectionLifecycle | null>(null);
  if (connectionLifecycleRef.current === null) {
    connectionLifecycleRef.current = new V2PlatformConnectionLifecycle(
      activeClient.getConnectionState(),
    );
  }

  const perform = useCallback(
    async <T,>(operation: () => Promise<T>): Promise<T | undefined> => {
      const started = revision.current;
      const epoch = connectionEpoch.current;
      setPending(count => count + 1);
      dispatch({ type: "request-started" });
      try {
        const result = await operation();
        // A later server push includes the authoritative result, even across tabs.
        return started === revision.current ? result : undefined;
      } catch (error) {
        if (epoch === connectionEpoch.current) {
          dispatch({ type: "request-failed", message: getV2ErrorMessage(error) });
        }
        return undefined;
      } finally {
        if (epoch === connectionEpoch.current) setPending(count => count - 1);
      }
    },
    [],
  );

  const refreshLobby = useCallback(() => {
    if (activeClient.getConnectionState() !== "READY") return Promise.resolve();
    if (lobbyRefreshInFlight.current) return lobbyRefreshInFlight.current;

    const request = perform(() => activeClient.sync()).then((snapshot) => {
      if (snapshot) dispatch({ type: "sync", ...snapshot });
    });
    const trackedRequest = request.finally(() => {
      if (lobbyRefreshInFlight.current === trackedRequest) {
        lobbyRefreshInFlight.current = null;
      }
    });
    lobbyRefreshInFlight.current = trackedRequest;
    return trackedRequest;
  }, [activeClient, perform]);

  const createRoom = useCallback(
    async (request: V2CreateRoomRequest) => {
      const snapshot = await perform(() => activeClient.createRoom(request));
      if (snapshot) dispatch({ type: "room-loaded", snapshot });
    },
    [activeClient, perform],
  );

  const joinRoom = useCallback(
    async (roomId: string, preference: V2JoinPreference) => {
      const snapshot = await perform(() => activeClient.joinRoom(roomId, preference));
      if (snapshot) dispatch({ type: "room-loaded", snapshot });
    },
    [activeClient, perform],
  );

  const leaveRoom = useCallback(async () => {
    const currentRoom = state.room;
    if (!currentRoom) return;
    const result = await perform(() => activeClient.leaveRoom(currentRoom.roomId));
    if (result) {
      currentRoomRef.current = null;
      dispatch({ type: "room-left" });
      await refreshV2LobbyAfterLeave(lobbyRefreshInFlight.current, refreshLobby);
    }
  }, [activeClient, perform, refreshLobby, state.room]);

  const updateRoom = useCallback(
    async (operation: (roomId: string) => Promise<V2RoomSnapshot>) => {
      const currentRoom = state.room;
      if (!currentRoom) return;
      const snapshot = await perform(() => operation(currentRoom.roomId));
      if (snapshot) dispatch({ type: "room-loaded", snapshot });
    },
    [perform, state.room],
  );

  const takeSeat = useCallback(
    (seatNumber?: number) => updateRoom((roomId) => activeClient.takeSeat(roomId, seatNumber)),
    [activeClient, updateRoom],
  );
  const becomeSpectator = useCallback(
    () => updateRoom((roomId) => activeClient.becomeSpectator(roomId)),
    [activeClient, updateRoom],
  );
  const setReady = useCallback(
    (ready: boolean) => updateRoom((roomId) => activeClient.setReady(roomId, ready)),
    [activeClient, updateRoom],
  );
  const transferHost = useCallback(
    (newHostUserId: string) =>
      updateRoom((roomId) => activeClient.transferHost(roomId, newHostUserId)),
    [activeClient, updateRoom],
  );
  const changeSelectedGame = useCallback(
    (gameId: string) =>
      updateRoom((roomId) => activeClient.changeSelectedGame(roomId, gameId)),
    [activeClient, updateRoom],
  );

  async function play(action: BigTwoAction) {
    const game = state.room?.game;
    if (!game) return;
    const { runtimeId, round, turn } = game;
    await updateRoom(roomId => activeClient.bigTwo({ roomId, runtimeId, round, turn, ...action }));
  }

  useEffect(() => {
    const stopSnapshots = activeClient.subscribe(snapshot => {
      revision.current++;
      currentRoomRef.current = snapshot.room;
      dispatch({ type: "sync", ...snapshot });
    });
    const unsubscribe = activeClient.subscribeConnectionState((nextState) => {
      handleV2PlatformConnectionState(
        connectionLifecycleRef.current!,
        nextState,
        currentRoomRef.current !== null,
        {
          onStateChange: state => {
            setConnectionState(state);
            if (state !== "READY") {
              dispatch({ type: "connection-lost" });
              connectionEpoch.current++;
              setPending(0);
              revision.current++;
              lobbyRefreshInFlight.current = null;
            }
          },
          onConnectionFailed: () => {
            dispatch({
              type: "request-failed",
              message: getV2ErrorMessage(
                new V2ClientError("SOCKET_UNAVAILABLE", "Socket disconnected"),
              ),
            });
          },
          refreshLobby: () => { void refreshLobby(); },
          refreshRoom: () => { void refreshLobby(); },
        },
      );
    });
    return () => {
      stopSnapshots();
      unsubscribe();
    };
  }, [activeClient, refreshLobby]);

  const retry = useCallback(() => {
    if (activeClient.getConnectionState() !== "READY") {
      activeClient.retryConnection();
      return;
    }
    void refreshLobby();
  }, [activeClient, refreshLobby]);

  return {
    lobby: state.lobby,
    room: state.room,
    connectionState,
    isBusy: pending > 0,
    errorMessage: state.errorMessage,
    refreshLobby,
    play,
    setBotLevel: botLevel => updateRoom(roomId => activeClient.updatePreGameConfig(roomId, { botLevel })),
    retry,
    createRoom,
    joinRoom,
    leaveRoom,
    takeSeat,
    becomeSpectator,
    setReady,
    setSpectatorSharing: enabled => updateRoom(roomId => activeClient.setSpectatorSharing(roomId, enabled)),
    transferHost,
    changeSelectedGame,
  };
}
