import { blackjackCanAdd, blackjackCanDouble, type BlackjackCommand, type BlackjackDeckCount, type BlackjackSeat } from "../../../shared/games/blackjack/types";
import type { BigTwoAction } from "../../../shared/games/big-two/v2BigTwo";
import type { BotLevel } from "../../../shared/platform/types";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import {
  getV2ErrorCode,
  type V2ConnectionState,
  type AccountScore,
  type V2SocketClient,
} from "./v2SocketClient";
import { useMessages } from "../shared/i18n/locale";
import { createDefaultV2SocketClient } from "./defaultClient";
import type {
  V2CreateRoomRequest,
  V2JsonValue,
  V2GameDefinitionSnapshot,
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
  type V2GameView,
} from "./platformState";

export type V2PlatformState = Readonly<{
  games: readonly V2GameDefinitionSnapshot[];
  lobby: V2LobbySnapshot | null;
  accountScore: AccountScore | null;
  room: V2RoomSnapshot<V2GameView> | null;
  connectionState: V2ConnectionState;
  isBusy: boolean;
  errorMessage: string | null;
  refreshLobby: () => Promise<void>;
  blackjack: (command: BlackjackCommand) => Promise<void>;
  addingChips: boolean;
  play: (action: BigTwoAction) => Promise<void>;
  setBotLevel: (level: BotLevel) => Promise<void>;
  setBlackjackDeckCount: (deckCount: BlackjackDeckCount, sideBets?: boolean, insurance?: boolean) => Promise<void>;
  retry: () => void;
  createRoom: (request: V2CreateRoomRequest) => Promise<boolean>;
  joinRoom: (roomId: string, preference: V2JoinPreference) => Promise<void>;
  leaveRoom: () => Promise<void>;
  takeSeat: (seatNumber?: number) => Promise<void>;
  leaveSeat: (seatNumber: number) => Promise<void>;
  becomeSpectator: () => Promise<void>;
  setReady: (ready: boolean) => Promise<void>;
  setSpectatorSharing: (enabled: boolean) => Promise<void>;
  resetSpectatorSharing: () => Promise<boolean>;
  getScore: () => Promise<AccountScore>;
  setScoreVisibility: (scorePublic: boolean) => Promise<{scorePublic:boolean}>;
  resetScore: () => Promise<AccountScore>;
  transferHost: (newHostUserId: string) => Promise<void>;
  changeSelectedGame: (gameId: string, configuration?: Readonly<Record<string,V2JsonValue>>) => Promise<boolean>;
}>;

export function useV2Platform(
  client?: V2SocketClient<V2GameView>,
  onLiveUpdate?: (before: V2RoomSnapshot<V2GameView> | null, after: V2RoomSnapshot<V2GameView> | null) => void,
): V2PlatformState {
  const t = useMessages();
  const [defaultClient] = useState(() => client ?? createDefaultV2SocketClient());
  const activeClient = client ?? defaultClient;
  const [state, dispatch] = useReducer(
    reduceV2PlatformDataState,
    initialV2PlatformDataState,
  );
  const [connectionState, setConnectionState] = useState(
    () => activeClient.getConnectionState(),
  );
  const chipQueue = useRef<(Extract<BlackjackCommand, {kind: "bet"}> & {seat: BlackjackSeat})[]>([]);
  const [addingChips, setAddingChips] = useState(false);
  const [pending, setPending] = useState(0);
  const [accountScore,setAccountScore] = useState<AccountScore | null>(null);
  const [games,setGames] = useState<readonly V2GameDefinitionSnapshot[]>([]);
  const connectionEpoch = useRef(0);
  const lobbyRefreshInFlight = useRef<Promise<void> | null>(null);
  const revision = useRef(0);
  const currentRoomRef = useRef(state.room);
  const synced = useRef(false);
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
          dispatch({ type: "request-failed", code: getV2ErrorCode(error) });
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
      if (snapshot) {
        synced.current = true;
        if(snapshot.games) setGames(snapshot.games);
        currentRoomRef.current = snapshot.room;
        setAccountScore(snapshot.room ? null : snapshot.accountScore ?? null);
        dispatch({ type: "sync", ...snapshot });
      }
    });
    const trackedRequest = request.finally(() => {
      if (lobbyRefreshInFlight.current === trackedRequest) {
        lobbyRefreshInFlight.current = null;
      }
    });
    lobbyRefreshInFlight.current = trackedRequest;
    return trackedRequest;
  }, [activeClient, perform]);

  const loadRoom = useCallback((snapshot: V2RoomSnapshot<V2GameView> | undefined) => {
    if (!snapshot) return;
    currentRoomRef.current = snapshot;
    setAccountScore(null);
    dispatch({ type: "room-loaded", snapshot });
  }, []);

  const createRoom = useCallback(
    async (request: V2CreateRoomRequest) => {
      let accepted = false;
      loadRoom(await perform(async () => { const result = await activeClient.createRoom(request); accepted = true; return result; }));
      return accepted;
    },
    [activeClient, perform, loadRoom],
  );

  const joinRoom = useCallback(
    async (roomId: string, preference: V2JoinPreference) => {
      loadRoom(await perform(() => activeClient.joinRoom(roomId, preference)));
    },
    [activeClient, perform, loadRoom],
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
    async (operation: (roomId: string) => Promise<V2RoomSnapshot<V2GameView>>) => {
      const currentRoom = state.room;
      if (!currentRoom) return;
      loadRoom(await perform(() => operation(currentRoom.roomId)));
    },
    [perform, state.room, loadRoom],
  );

  const takeSeat = useCallback(
    (seatNumber?: number) => updateRoom((roomId) => activeClient.takeSeat(roomId, seatNumber)),
    [activeClient, updateRoom],
  );
  const leaveSeat = useCallback(
    (seatNumber: number) => updateRoom((roomId) => activeClient.leaveSeat(roomId, seatNumber)),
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
    async (gameId: string, configuration?: Readonly<Record<string,V2JsonValue>>) => {
      let accepted = false;
      await updateRoom(async roomId => { const result = await activeClient.changeSelectedGame(roomId, gameId, configuration); accepted = true; return result; });
      return accepted;
    },
    [activeClient, updateRoom],
  );

  async function blackjack(command: BlackjackCommand) {
    const room = currentRoomRef.current;
    const game = room?.game;
    if (!room || !game || !("roundId" in game)) return;
    const owns = (view: typeof game, seat: BlackjackSeat) =>
      (view.mySeats ?? (view.mySeat === null ? [] : [view.mySeat])).includes(seat);
    const seat = command.seat;
    if (seat === undefined || !owns(game, seat)) return;
    const { roomId } = room;
    const { runtimeId, roundId } = game;
    const target = { roomId, runtimeId, roundId };
    if (command.kind !== "bet") {
      if (command.kind === "act" && (game.phase !== "playerTurns" ||
        !game.activeTurn || game.activeTurn.seat !== seat || game.activeTurn.turnId !== command.turnId ||
        !game.activeTurn.actions.includes(command.action))) return;
      if (command.kind === "insurance" && (game.phase !== "insurance" ||
        !game.insurance?.some(offer => offer.seat === command.seat && offer.choice === null))) return;
      const epoch = connectionEpoch.current;
      const started = revision.current;
      const result = await perform(() => activeClient.blackjack({ ...target, ...command }));
      if (result && epoch === connectionEpoch.current && started === revision.current &&
          currentRoomRef.current?.roomId === roomId) {
        revision.current++;
        loadRoom(result);
      }
      return;
    }

    // All seat-local bet controls share one ordered transport queue. Revalidate
    // ownership, round, legal phase and limits immediately before every send.
    const queue = chipQueue.current;
    queue.push({ ...command, seat });
    if (queue.length > 1) return;
    setAddingChips(true);
    try {
      await perform(async () => {
        while (queue.length && queue === chipQueue.current) {
          const current = currentRoomRef.current;
          const live = current?.game;
          if (current?.roomId !== roomId || !live || !("roundId" in live) ||
              live.runtimeId !== runtimeId || live.roundId !== roundId ||
              !live.canBet || live.phase !== "betting") break;
          const next = queue[0];
          if (!owns(live, next.seat)) { queue.shift(); continue; }
          const bet = live.bets.find(wager => wager.seat === next.seat);
          const wager = bet?.amount ?? 0;
          const action = next.action;
          const rebet = live.rebetAmounts?.[next.seat] ?? (next.seat === live.mySeat ? live.rebetAmount ?? 0 : 0);
          if ((action.kind === "add" && !blackjackCanAdd(bet, action.area ?? "main", action.amount, live.sideBetsEnabled !== false)) ||
              (action.kind === "double" && !blackjackCanDouble(bet)) ||
              (action.kind === "undo" && !bet?.canUndo) ||
              (action.kind === "clear" && !wager) ||
              (action.kind === "rebet" && (wager > 0 || rebet <= 0))) {
            queue.shift();
            continue;
          }
          const started = revision.current;
          const result = await activeClient.blackjack({ ...target, ...next });
          if (started === revision.current) loadRoom(result);
          queue.shift();
        }
      });
    } finally {
      if (chipQueue.current === queue) {
        chipQueue.current = [];
        setAddingChips(false);
      }
    }
  }

  async function play(action: BigTwoAction) {
    const game = state.room?.game;
    if (!game || !("round" in game)) return;
    const { runtimeId, round, turn } = game;
    await updateRoom(roomId => activeClient.bigTwo({ roomId, runtimeId, round, turn, ...action }));
  }

  useEffect(() => {
    const stopSnapshots = activeClient.subscribe(snapshot => {
      revision.current++;
      if(snapshot.games) setGames(snapshot.games);
      const previous = currentRoomRef.current;
      currentRoomRef.current = snapshot.room;
      setAccountScore(snapshot.room ? null : snapshot.accountScore ?? null);
      dispatch({ type: "sync", ...snapshot });
      if (synced.current) onLiveUpdate?.(previous, snapshot.room);
      synced.current = true;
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
              synced.current = false;
              setAccountScore(null);
              dispatch({ type: "connection-lost" });
              chipQueue.current = [];
              setAddingChips(false);
              connectionEpoch.current++;
              setPending(0);
              revision.current++;
              lobbyRefreshInFlight.current = null;
            }
          },
          onConnectionFailed: () => {
            dispatch({
              type: "request-failed",
              code: "SOCKET_UNAVAILABLE",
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
  }, [activeClient, refreshLobby, onLiveUpdate]);

  const retry = useCallback(() => {
    if (activeClient.getConnectionState() !== "READY") {
      activeClient.retryConnection();
      return;
    }
    void refreshLobby();
  }, [activeClient, refreshLobby]);

  const getScore = useCallback(async () => {
    const result = await activeClient.getScore();
    if (!currentRoomRef.current) setAccountScore(result);
    return result;
  }, [activeClient]);
  const resetScore = useCallback(async () => {
    const result = await activeClient.resetScore();
    if (!currentRoomRef.current) setAccountScore(result);
    return result;
  }, [activeClient]);
  const setScoreVisibility = useCallback(async (scorePublic: boolean) => {
    const result = await activeClient.setScoreVisibility(scorePublic);
    if (!currentRoomRef.current) setAccountScore(before => before && {...before, ...result});
    return result;
  }, [activeClient]);

  return {
    games,
    lobby: state.lobby,
    accountScore: state.room ? null : accountScore,
    room: state.room,
    connectionState,
    isBusy: pending > 0,
    errorMessage: state.errorCode ? t.errors[state.errorCode] : null,
    refreshLobby,
    blackjack, addingChips,
    play,
    setBotLevel: botLevel => updateRoom(roomId => activeClient.updatePreGameConfig(roomId, { botLevel })),
    setBlackjackDeckCount: (deckCount,sideBets,insurance) => updateRoom(roomId => activeClient.updatePreGameConfig(roomId, { deckCount, sideBets: sideBets ?? (state.room?.preGameConfiguration.sideBets !== false), insurance: insurance ?? (state.room?.preGameConfiguration.insurance !== false) })),
    retry,
    createRoom,
    joinRoom,
    leaveRoom,
    takeSeat,
    leaveSeat,
    becomeSpectator,
    setReady,
    setSpectatorSharing: enabled => updateRoom(roomId => activeClient.setSpectatorSharing(roomId, enabled)),
    resetSpectatorSharing: async () => (await perform(() => activeClient.resetSpectatorSharing()))?.reset === true,
    getScore,
    setScoreVisibility,
    resetScore,
    transferHost,
    changeSelectedGame,
  };
}
