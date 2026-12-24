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
  refreshRoom: () => Promise<void>;
  retry: () => void;
  createRoom: (request: V2CreateRoomRequest) => Promise<void>;
  joinRoom: (roomId: string, preference: V2JoinPreference) => Promise<void>;
  leaveRoom: () => Promise<void>;
  takeSeat: () => Promise<void>;
  becomeSpectator: () => Promise<void>;
  setReady: (ready: boolean) => Promise<void>;
  transferHost: (newHostUserId: string) => Promise<void>;
  changeSelectedGame: (gameId: string) => Promise<void>;
}>;

export function useV2Platform(
  client?: V2SocketClient,
): V2PlatformState {
  const [defaultClient] = useState(() => createDefaultV2SocketClient());
  const activeClient = client ?? defaultClient;
  const [state, dispatch] = useReducer(
    reduceV2PlatformDataState,
    initialV2PlatformDataState,
  );
  const [connectionState, setConnectionState] = useState(
    () => activeClient.getConnectionState(),
  );
  const [isBusy, setIsBusy] = useState(false);
  const pendingOperations = useRef(0);
  const lobbyRefreshInFlight = useRef<Promise<void> | null>(null);
  const roomRefreshInFlight = useRef<Promise<void> | null>(null);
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
      pendingOperations.current += 1;
      setIsBusy(true);
      dispatch({ type: "request-started" });
      try {
        return await operation();
      } catch (error) {
        dispatch({ type: "request-failed", message: getV2ErrorMessage(error) });
        return undefined;
      } finally {
        pendingOperations.current = Math.max(0, pendingOperations.current - 1);
        setIsBusy(pendingOperations.current > 0);
      }
    },
    [],
  );

  const refreshLobby = useCallback(() => {
    if (activeClient.getConnectionState() !== "READY") return Promise.resolve();
    if (lobbyRefreshInFlight.current) return lobbyRefreshInFlight.current;

    const request = perform(() => activeClient.listRooms()).then((snapshot) => {
      if (snapshot) dispatch({ type: "lobby-loaded", snapshot });
    });
    const trackedRequest = request.finally(() => {
      if (lobbyRefreshInFlight.current === trackedRequest) {
        lobbyRefreshInFlight.current = null;
      }
    });
    lobbyRefreshInFlight.current = trackedRequest;
    return trackedRequest;
  }, [activeClient, perform]);

  const refreshRoom = useCallback(() => {
    const currentRoom = currentRoomRef.current;
    if (!currentRoom || activeClient.getConnectionState() !== "READY") {
      return Promise.resolve();
    }
    if (roomRefreshInFlight.current) return roomRefreshInFlight.current;

    const request = perform(() => activeClient.getRoom(currentRoom.roomId)).then(
      (snapshot) => {
        if (snapshot) dispatch({ type: "room-loaded", snapshot });
      },
    );
    const trackedRequest = request.finally(() => {
      if (roomRefreshInFlight.current === trackedRequest) {
        roomRefreshInFlight.current = null;
      }
    });
    roomRefreshInFlight.current = trackedRequest;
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
    () => updateRoom((roomId) => activeClient.takeSeat(roomId)),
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

  const refreshCurrentSnapshot = useCallback(() => {
    if (currentRoomRef.current) void refreshRoom();
    else void refreshLobby();
  }, [refreshLobby, refreshRoom]);

  useEffect(() => {
    const unsubscribe = activeClient.subscribeConnectionState((nextState) => {
      handleV2PlatformConnectionState(
        connectionLifecycleRef.current!,
        nextState,
        currentRoomRef.current !== null,
        {
          onStateChange: setConnectionState,
          onConnectionFailed: () => {
            dispatch({
              type: "request-failed",
              message: getV2ErrorMessage(
                new V2ClientError("SOCKET_UNAVAILABLE", "Socket disconnected"),
              ),
            });
          },
          refreshLobby: () => { void refreshLobby(); },
          refreshRoom: () => { void refreshRoom(); },
        },
      );
    });
    return unsubscribe;
  }, [activeClient, refreshLobby, refreshRoom]);

  const retry = useCallback(() => {
    if (activeClient.getConnectionState() !== "READY") {
      activeClient.retryConnection();
      return;
    }
    refreshCurrentSnapshot();
  }, [activeClient, refreshCurrentSnapshot]);

  return {
    lobby: state.lobby,
    room: state.room,
    connectionState,
    isBusy,
    errorMessage: state.errorMessage,
    refreshLobby,
    refreshRoom,
    retry,
    createRoom,
    joinRoom,
    leaveRoom,
    takeSeat,
    becomeSpectator,
    setReady,
    transferHost,
    changeSelectedGame,
  };
}
