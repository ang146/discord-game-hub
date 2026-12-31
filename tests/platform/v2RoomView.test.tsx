import { createV2Platform } from "../../server/src/platform/attachV2Platform";
import { createElement } from "react";
import { DiscordSDKMock } from "@discord/embedded-app-sdk";
import { LocaleContext } from "../../client/src/shared/i18n/locale";
import { en, zhHK } from "../../client/src/shared/i18n/messages";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { V2LobbyView } from "../../client/src/platform/V2LobbyView";
import { V2RoomView } from "../../client/src/platform/V2RoomView";
import { reduceV2PlatformDataState } from "../../client/src/platform/platformState";
import type { V2RoomSnapshot } from "../../client/src/platform/types";

function createRoom(spectatorUserId?: string): V2RoomSnapshot {
  const members: V2RoomSnapshot["members"] = [
    {
      userId: "host",
      displayName: "Alice",
      role: "SEATED_PLAYER",
      seatNumber: 1,
      ready: false,
    },
    {
      userId: "player-2",
      displayName: "Bob",
      role: "SEATED_PLAYER",
      seatNumber: 2,
      ready: true,
    },
  ];
  const spectators: V2RoomSnapshot["spectators"] = spectatorUserId
    ? [{
        userId: spectatorUserId,
        displayName: "Casey",
        role: "SPECTATOR",
        seatNumber: null,
        ready: false,
      }]
    : [];

  return {
    roomId: "room-1",
    name: "Friday Table",
    status: "WAITING",
    hostUserId: "host",
    selectedGame: {
      gameId: "big-two",
      displayName: "Big Two",
      minHumanPlayers: 1,
      maxPlayers: 4,
    },
    preGameConfiguration: {},
    members: [...members, ...spectators],
    seats: [
      { seatNumber: 1, userId: "host" },
      { seatNumber: 2, userId: "player-2" },
      { seatNumber: 3, userId: null },
      { seatNumber: 4, userId: null },
    ],
    spectators,
    readyUserIds: ["player-2"],
    canStart: false,
    hasActiveGame: false,
    activeGameGameId: null,
  };
}

function renderRoom(room: V2RoomSnapshot, userId: string, t = en, sdk?: DiscordSDKMock): string {
  const common = {
    sdk,
    userId,
    isBusy: false,
    onLeave: vi.fn(async () => undefined),
    onTakeSeat: vi.fn(async () => undefined),
    onBecomeSpectator: vi.fn(async () => undefined),
    onSetReady: vi.fn(async () => undefined),
    onSetSpectatorSharing: vi.fn(async () => undefined),
    onTransferHost: vi.fn(async () => undefined),
  };
  const view = room.selectedGame.gameId === "mahjong"
    ? createElement(V2RoomView, { ...common, room: { ...room, game: undefined }, mahjong: true,
        mahjongClient: { mahjong: vi.fn(), updatePreGameConfig: vi.fn() } })
    : createElement(V2RoomView, { ...common, room, onPlay: vi.fn(), onSetBotLevel: vi.fn() });
  return renderToStaticMarkup(createElement(LocaleContext.Provider,
    { value: { t, preference: "auto", change: vi.fn() } }, view));
}

describe("V2 Room shell", () => {
  test("Settings shell never exposes the speaking diagnostics when a Discord SDK is present", () => {
    const sdk = new DiscordSDKMock("app", "guild", "vc", null);
    for (const t of [en, zhHK]) {
      const markup = renderRoom(createRoom(), "host", t, sdk);
      expect(markup).toContain(t.settings);
      expect(markup).not.toContain(t.speakingIndicator);
      for (const label of Object.values(t.voice)) expect(markup).not.toContain(label);
    }
  });
  test("HK room settings, seat labels and countdown preserve names", () => {
    const room = { ...createRoom("viewer"), startsAt: 6000, serverTime: 1000 };
    const html = renderRoom(room, "viewer", zhHK);
    expect(html).toContain("Friday Table");
    expect(html).toContain("Alice 嘅座位");
    expect(html).toContain("坐 3 號位");
    expect(html).toContain(">設定</button>");
    expect(html).toContain("房間設定");
    expect(html).toContain("遊戲規則");
    expect(html).toMatch(/role="status"[^>]*><span>5<\/span>/);
    expect(html).not.toContain("Take Seat");
  });

  test("renders the Mahjong emoji only for Mahjong rooms", () => {
    const room = createRoom();
    for (const t of [en, zhHK]) {
      expect(renderRoom(room, "host", t)).toContain(">♠</span>");
      const mahjong = { ...room, selectedGame: { ...room.selectedGame, gameId: "mahjong" } };
      expect(renderRoom(mahjong, "host", t)).toContain(">🀄</span>");
    }
  });

  test("the shared table only displays an active server countdown", () => {
    for (const t of [en, zhHK]) {
      const room = createRoom();
      for (const gameId of ["big-two", "mahjong"]) {
        const preview = { ...room, selectedGame: { ...room.selectedGame, gameId } };
        const started = renderRoom({ ...preview, startsAt: 6000, serverTime: 1000 }, "host", t);
        expect(started).toMatch(/role="status"[^>]*><span>5<\/span>/);
        expect(started).not.toContain(t.seconds(5));
        expect(started).toMatch(/class="[^"]*tableIconAnchor[^"]*"><div class="[^"]*roomStartCountdown[^"]*" role="status"><span>5<\/span><\/div><span class="[^"]*tableSuit/);
        expect(started).not.toContain(t.waitingReady);
        const cancelled = renderRoom({ ...preview, startsAt: undefined }, "host", t);
        expect(cancelled).not.toContain(t.seconds(5));
        expect(cancelled).not.toContain(t.waitingReady);
      }
    }
  });

  test("room settings and game rules live outside personal preferences", () => {
    const markup = renderRoom(createRoom(), "host");
    expect(markup).toContain(">Settings</button>");
    expect(markup).toContain("Room settings");
    expect(markup).toContain('aria-label="Game rules"');
    expect(markup).not.toContain("Bot difficulty");
    expect(markup).not.toContain("Game-specific preferences");
  });

  test("shows seated and spectator avatars and falls back to a name initial", () => {
    const room = createRoom("viewer");
    const withAvatar = (member: V2RoomSnapshot["members"][number]) =>
      member.userId === "player-2" ? member : { ...member, avatarUrl: "/api/avatars/" + member.userId + ".png" };
    const markup = renderRoom({ ...room, members: room.members.map(withAvatar),
      spectators: room.spectators.map(withAvatar) }, "viewer");
    expect(markup).toContain('src="/api/avatars/host.png"');
    expect(markup).toContain('src="/api/avatars/viewer.png"');
    expect(markup).toContain(">B</span>");
  });

  test("places ready and spectate actions inside the current player's seat", () => {
    const markup = renderRoom(createRoom(), "host");
    const seatStart = markup.indexOf('aria-label="Alice&#x27;s seat"');
    const nextSeat = markup.indexOf('aria-label="Bob&#x27;s seat"', seatStart);
    const ownSeatMarkup = markup.slice(seatStart, nextSeat);

    expect(seatStart).toBeGreaterThanOrEqual(0);
    expect(ownSeatMarkup).toContain(">Ready</button>");
    expect(ownSeatMarkup).toContain(">Spectate</button>");
  });

  test("waiting seat uses compact inline score, status, and no self-label", () => {
    const room = createRoom("viewer");
    const scored = {...room, members: room.members.map(m => m.userId === "host" ? {...m, permanentScore: "123"} : m)};
    for (const t of [en, zhHK]) {
      const html = renderRoom(scored, "host", t);
      const own = html.slice(html.indexOf('data-waiting-seat="1"'), html.indexOf('data-waiting-seat="2"'));
      expect(own).toContain('data-self="true"');
      expect(own).toContain(">(123)</small>");
      expect(own).toContain(t.notReady);
      expect(own).not.toContain(" · " + t.you);
      expect(own).toContain('data-avatar="host"');
    }
  });

  test("waiting spectators and seated players can choose empty seats in either game", () => {
    for (const gameId of ["big-two","mahjong"]) {
      const fixture = createRoom("viewer");
      const room = {...fixture,selectedGame:{...fixture.selectedGame,gameId}};
      for (const user of ["viewer","host"]) {
        const html = renderRoom(room,user);
        expect(html).toContain('aria-label="Take seat 3"');
        expect(html).toContain('aria-label="Take seat 4"');
        expect(html).not.toContain('aria-label="Take seat 1"');
        expect(html).not.toContain('aria-label="Take seat 2"');
      }
      expect(renderRoom(room,"outsider")).not.toContain('aria-label="Take seat ');
      expect(renderRoom({...room,status:"IN_PLAY"},"host")).not.toContain('aria-label="Take seat ');
    }
  });

  test("places a spectator's Take Seat action in their spectator row", () => {
    const markup = renderRoom(createRoom("viewer"), "viewer");
    const spectatorStart = markup.indexOf('aria-label="Spectators"');
    const spectatorPanel = markup.slice(spectatorStart);

    expect(spectatorPanel).toContain("Casey · You");
    expect(spectatorPanel).toContain(">Take Seat</button>");
  });

  test("keeps leave and host transfer accessible without a detached refresh or start control", () => {
    const markup = renderRoom(createRoom(), "host");

    expect(markup).toContain(">Leave Room</button>");
    expect(markup).toContain(">Settings</button>");
    expect(markup).not.toContain("Transfer Host"); // only inside the personal Settings dialog
    expect(markup).not.toContain(">Refresh</button>");
    expect(markup).not.toContain("Start Game");
  });
});

test("only the active player gets play controls and spectators can choose consenting hands", () => {
  vi.useFakeTimers();
  const app = createV2Platform();
  try {
    const table = { guildId: "guild", roomId: "table" };
    const players = ["alice", "bob", "charlie", "dana"];
    app.createRoom({ ...table, userId: "alice", displayName: "Alice", roomName: "Table" });
    for (const userId of players.slice(1)) {
      app.joinRoom({ ...table, userId, displayName: userId, preference: "AUTO_SEAT" });
    }
    app.joinRoom({ ...table, userId: "viewer", displayName: "Viewer", preference: "SPECTATE" });
    for (const userId of players) app.setReady({ ...table, userId, ready: true });
    vi.advanceTimersByTime(5000);
    const view = (userId: string) => renderRoom(app.getRoom({ ...table, userId }), userId);
    const observer = view("viewer");
    expect(observer).not.toContain('aria-label="Take seat ');
    expect(observer).not.toContain('aria-label="Your hand"');
    expect(observer).not.toContain('aria-label="Sort hand by suit"');
    expect(observer).not.toContain(">Play</button>");
    expect(observer).not.toContain(">Auto Select</button>");
    const game = app.getRoom({ ...table, userId: "viewer" }).game!;
    expect(observer).not.toContain("View shared hand");
    app.setSpectatorSharing({ ...table, userId: "alice", enabled: true });
    expect(view("viewer")).toContain("View shared hand");
    expect(view("bob")).not.toContain("View shared hand");
    const room = app.getRoom({ ...table, userId: "viewer" });
    expect(renderRoom(room, "viewer", zhHK)).toContain("旁觀中 · 揀手牌");
    const current = renderRoom(app.getRoom({ ...table, userId: game.currentTurn }), game.currentTurn, zhHK);
    expect(current).toContain("首手要出 3♦");
    expect(current).toContain(">跳過</button>");
    expect(current).toContain(">自動揀牌</button>");
    expect(current.indexOf(">出牌</button>")).toBeLessThan(current.indexOf(">跳過</button>"));
    expect(current).toContain(zhHK.yourTurn);
    expect(current).toContain("按花色排手牌");
    const offline = reduceV2PlatformDataState({ room, lobby: null, errorCode: null }, { type: "connection-lost" });
    expect(offline.room?.game).toHaveProperty("sharedHands", undefined);
    app.setSpectatorSharing({ ...table, userId: "alice", enabled: false });
    expect(view("viewer")).not.toContain("View shared hand");
    const active = view(game.currentTurn);
    expect(active).toContain('aria-label="3♦"');
    expect(active).toContain(">Auto Select</button>");
    expect(active.indexOf(">Auto Select</button>")).toBeLessThan(active.indexOf(">Play</button>"));
    expect(active).toContain('disabled="">Pass</button>');
    expect(active.indexOf(">Play</button>")).toBeLessThan(active.indexOf(">Pass</button>"));
    expect(active).toMatch(/<span[^>]*>Your turn<\/span>/);
    const passedRoom = app.getRoom({ ...table, userId: game.currentTurn });
    const passedPlayer = players.find(id => id !== game.currentTurn)!;
    const passed = renderRoom({ ...passedRoom, game: { ...passedRoom.game!, passedUserIds: [passedPlayer] } }, game.currentTurn, zhHK);
    expect(passed).toMatch(/<small[^>]*>Pass<\/small>/);
    const other = view(players.find(id => id !== game.currentTurn)!);
    expect(other).toContain('aria-label="Your hand"');
    expect(other).toContain('aria-label="Sort hand by suit" aria-pressed="false"');
    expect(other).not.toContain("By rank</option>");
    const cards = [...other.matchAll(/<button aria-label="[^"]+[♦♣♥♠]"[^>]*>/g)];
    expect(cards).toHaveLength(13);
    for (const [button] of cards) expect(button).not.toContain("disabled");
    expect(other).not.toContain(">Play</button>");
    expect(other).not.toContain(">Auto Select</button>");
    expect(other).not.toContain(">Pass</button>");
    const reveal: V2RoomSnapshot = { ...room, game: {
      ...game, phase: "WINNING_PLAY", winner: "Alice", currentTurn: "alice", lastPlayedBy: "Alice",
      playerCardCounts: game.playerCardCounts.map(row=>({...row,count:row.userId==="alice"?0:row.count})),
      firstTurn: false, freeTurn: false, centerPile: [{ userId: "alice", cards: [
        { rank: "K", suit: "♥" }, { rank: "K", suit: "♠" },
      ] }],
    } };
    for (const id of ["alice", "bob", "viewer"]) {
      const html = renderRoom(reveal, id);
      expect(html).toContain("Alice wins");
      expect(html.match(/data-confetti/g)).toHaveLength(1);
      expect(html.match(/data-particle=/g)).toHaveLength(32);
      expect(html).toContain("Pair");
      expect(html).toContain('aria-label="Last play"');
      expect(html).not.toMatch(/>Play<|>Pass<|>Auto Select<|Ready for next round|Round scores|View shared hand|Your hand/);
    }
    const finished: V2RoomSnapshot = { ...app.getRoom({ ...table, userId: "viewer" }), game: {
      ...game, phase: "POST_ROUND", winner: "Alice", nextRoundAt: Date.now() + 15000,
      results: game.players.map(({ userId, displayName }, i) => ({
        userId, displayName, remaining: i, points: i === 0 ? 6 : -i, total: i === 0 ? 12 : -2 * i,
      })),
    } };
    const result = renderRoom(finished, "viewer");
    const hk = renderRoom(finished, "viewer", zhHK);
    expect(hk).toContain("Alice 贏咗！");
    expect(hk).toContain("累計");
    expect(hk).toContain("下局倒數");
    expect(hk).toContain("<td>0</td><td>+6</td><td>+12</td>");
    expect(result).toContain("Alice wins");
    expect(result).toContain("<td>0</td><td>+6</td><td>+12</td>");
    expect(result).toContain("<td>3</td><td>-3</td><td>-6</td>");
    expect(result).not.toContain("Ready for next round");
  } finally {
    app.dispose();
    vi.useRealTimers();
  }
});

test("both waiting-room layouts show authorized totals only, including own spectator", () => {
  const room = createRoom("viewer");
  const withScore = (member: V2RoomSnapshot["members"][number]) => member.userId === "player-2" ? member
    : {...member,permanentScore:member.userId==="viewer"?"-12345678901234567":"987654321"};
  const waiting = {...room,members:room.members.map(withScore),spectators:room.spectators.map(withScore)};
  for (const locale of [en,zhHK]) {
    for (const gameId of ["big-two","mahjong"]) {
      const view = {...waiting,selectedGame:{...waiting.selectedGame,gameId}};
      const html = renderRoom(view,"viewer",locale);
      expect(html).toContain("987654321");
      expect(html).toContain("-12345678901234567");
      expect(html.match(/class="[^"]*waitingTotalScore[^"]*"/g)).toHaveLength(2);
      const unusualStale = renderRoom({...view,status:"IN_PLAY"},"viewer",locale);
      expect(unusualStale).not.toContain("987654321");
      expect(unusualStale).not.toContain("-12345678901234567");
    }
  }
});

test("lobby own score stays visible even if hidden from other members; no room list totals", () => {
  for (const t of [en,zhHK]) {
    const view = createElement(V2LobbyView,{lobby:{guildId:"g",rooms:[]},connectionState:"READY",
      accountScore:{score:"-12345678901234567",canReset:true,scorePublic:false},
      hasError:false,isBusy:false,roomName:"Room",onRoomNameChange:vi.fn(),onCreateRoom:vi.fn(),
      onJoin:vi.fn(),onSpectate:vi.fn()});
    const html=renderToStaticMarkup(createElement(LocaleContext.Provider,{ value: {t,preference:"auto",change:vi.fn()} },view));
    expect(html).toContain("-12345678901234567");
    expect(html.match(/class="[^"]*waitingTotalScore[^"]*"/g)).toHaveLength(1);
  }
});
