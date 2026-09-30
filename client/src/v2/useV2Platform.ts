import { useCallback, useEffect, useReducer, useState } from "react";
import {
  getV2ErrorMessage,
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
  initialV2PlatformDataState,
  reduceV2PlatformDataState,
} from "./platformState";

export type V2PlatformState = Readonly<{
  lobby: V2LobbySnapshot | null;
  room: V2RoomSnapshot | null;
  isBusy: boolean;
  errorMessage: string | null;
  refreshLobby: () => Promise<void>;
  refreshRoom: () => Promise<void>;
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
  const [isBusy, setIsBusy] = useState(false);

  const perform = useCallback(
    async <T,>(operation: () => Promise<T>): Promise<T | undefined> => {
      setIsBusy(true);
      dispatch({ type: "request-started" });
      try {
        return await operation();
      } catch (error) {
        dispatch({ type: "request-failed", message: getV2ErrorMessage(error) });
        return undefined;
      } finally {
        setIsBusy(false);
      }
    },
    [],
  );

  const refreshLobby = useCallback(async () => {
    const snapshot = await perform(() => activeClient.listRooms());
    if (snapshot) dispatch({ type: "lobby-loaded", snapshot });
  }, [activeClient, perform]);

  const refreshRoom = useCallback(async () => {
    const currentRoom = state.room;
    if (!currentRoom) return;
    const snapshot = await perform(() => activeClient.getRoom(currentRoom.roomId));
    if (snapshot) dispatch({ type: "room-loaded", snapshot });
  }, [activeClient, perform, state.room]);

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
      dispatch({ type: "room-left" });
      await refreshLobby();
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

  useEffect(() => {
    void refreshLobby();
  }, [refreshLobby]);

  return {
    lobby: state.lobby,
    room: state.room,
    isBusy,
    errorMessage: state.errorMessage,
    refreshLobby,
    refreshRoom,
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
