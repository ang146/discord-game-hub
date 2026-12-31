# Architecture V2

## Status

This document defines the core architectural direction for V2.

It intentionally focuses on the platform boundary:

```text
Guild Lobby → Room → Game Runtime
```

It does **not** attempt to design every future game in advance.

The first V2 Game Runtime is Big Two.

## Core model

```text
Discord Guild
└── Lobby
    ├── Room A
    ├── Room B
    └── Room C
         │
         ├── Members
         ├── Host
         ├── Seats
         ├── Spectators
         ├── Pre-game Ready State
         ├── Selected Game Definition
         ├── Room Configuration
         └── Active Game Runtime? ──► BigTwoGame
```

The three important concepts are independent.

### Lobby

The Lobby belongs to one Discord guild and owns that guild's logical Room list.

### Room

A Room is a multiplayer social/setup space. It can exist without a running game.

### Game Runtime

A Game Runtime is an active instance of a game. It owns gameplay state and rules.

A Room in `IN_PLAY` wraps one active Game Runtime.

## Guild-scoped Lobby

V2 is scoped to rooms inside the current Discord guild.

There is no requirement for public/global room discovery.

```text
Guild A
└── Lobby
    ├── Room 1
    └── Room 2

Guild B
└── Lobby
    └── Room 1
```

The Lobby is responsible for:

- listing rooms for the current guild;
- creating rooms;
- entering a room;
- removing rooms when their lifecycle ends;
- providing enough summary information for the lobby UI.

A Lobby room summary may include:

- Room ID/name;
- selected game;
- Room status;
- seated player count;
- spectator/total-member count;
- whether a game is already in progress.

A user belongs to only one Room at a time in the current guild.

Once a user enters a Room, the UI becomes that Room's UI. Returning to the Lobby requires leaving the Room.

## Room ownership

The Room owns platform-level multiplayer state.

A Room should conceptually own:

- room identity/name;
- host;
- human members;
- connection/reservation state where applicable;
- seats;
- seat occupancy chronology;
- spectators;
- selected game;
- editable pre-game game configuration;
- bot configuration exposed at Room level;
- pre-game ready state;
- Room lifecycle status;
- optional active Game Runtime.

The Room must not contain Big Two-specific runtime data such as hands, pile state, passes, current combo, or Big Two winner logic.

## Room lifecycle

The Room lifecycle should stay deliberately small:

```text
WAITING
   ↓
IN_PLAY
```

### WAITING

- no active Game Runtime;
- host may change selected game;
- host may change editable game settings;
- users may move between seats and spectator state;
- pre-game ready state is active;
- a short start countdown may be running.

The start countdown is **not** a separate Room lifecycle state.

While the countdown is active, the Room is still `WAITING` because no Game Runtime exists yet.

A relevant setup change may cancel the countdown while the Room remains `WAITING`.

### IN_PLAY

- the Room owns/wraps one active Game Runtime;
- gameplay lifecycle is owned by that Game Runtime;
- pre-game Room configuration that was snapshotted for the Game Runtime is no longer editable for the running game.

The transition to `IN_PLAY` happens when the countdown completes and the Game Runtime is successfully created.

## Selected game vs active Game Runtime

This distinction is mandatory.

A Room may contain:

```text
selectedGame = "big-two"
activeGame = null
```

while waiting.

The selected game is used for:

- Room preview;
- available seat count/layout;
- min/max player information;
- editable pre-game settings;
- bot controls/policy;
- display metadata.

Changing selected game while waiting does **not** create a Game Runtime.

The Game Runtime is created only after the Room start conditions succeed.

```text
Room WAITING
selectedGame = Big Two
        ↓
all required humans ready
        ↓
5 second countdown
        ↓
validate/snapshot configuration
        ↓
Room IN_PLAY
activeGame = new BigTwoGame(...)
```

## Game Definition

A Game Definition is platform-facing metadata/configuration for a game.

The exact TypeScript interface should be kept small and driven by current Big Two requirements.

It may provide information such as:

- stable game ID;
- display name;
- minimum human players required to start (`minHumanPlayers`);
- maximum player seats (`maxPlayers`);
- preview theme;
- preview table style;
- preview seat anchors/layout;
- bot policy/settings exposed in the Room;
- editable pre-game settings.

The Game Definition is **not** the running game.

Avoid building an oversized capability framework for hypothetical future games.

Only add fields when a real game/Room requirement needs them.

### Player-count semantics

`minHumanPlayers` means the minimum number of **human seated players** required before the Room may start the selected game.

It does not include bots.

Examples:

```text
Big Two:
minHumanPlayers = 1
maxPlayers = 4
```

A single human may therefore start Big Two if the configured bot policy fills the remaining seats.

Another game may require more humans, for example:

```text
Poker:
minHumanPlayers = 2
```

`maxPlayers` represents the maximum number of player seats for the selected game, not the maximum total Room membership.

All currently seated humans must be ready before start, regardless of whether the number of seated humans is only the minimum or greater than the minimum.

Bot fill policy is separate from Room readiness and should not change the meaning of `minHumanPlayers`.

## Room preview

Changing the selected game changes the Room's preview.

The Room preview may change:

- background;
- theme;
- table shape/style;
- seat count;
- seat anchors;
- host settings controls.

This is Room UI and exists before gameplay.

The preferred visual direction is a lightweight 2.5D tabletop effect implemented with normal web UI:

- React DOM;
- CSS;
- trapezoid/oval/perspective-like table shapes;
- images/textures where useful;
- gradients/shadows;
- absolute/data-driven seat anchors;
- normal 2D avatars, labels, and controls.

Do not introduce a 3D engine solely for the Room preview.

The active Game Runtime may render a completely different, highly game-specific UI.

## Room members

Room membership is separate from game-player capacity.

A four-seat game may exist inside a Room containing more than four humans.

A human Room member is conceptually either:

```text
SEATED_PLAYER
SPECTATOR
```

A Room member may transition between those states when allowed.

### Join preference

A client/user preference may express:

```text
AUTO_SEAT
SPECTATE
```

`AUTO_SEAT` means the server should attempt to place the joining user into an available seat, otherwise make them a spectator.

`SPECTATE` means the user joins as a spectator even if seats are available.

The client expresses preference; the server remains authoritative over the actual result.

## Seats

Seats are owned by the Room.

The Room seat roster is the authoritative source of who currently occupies participation positions.

In `WAITING`, a spectator can request a specific empty seat or let the Room assign the first available one. If the requested seat is occupied or out of range, the spectator stays unseated. A seated player in `WAITING` may explicitly request a different vacant seat without becoming a spectator; the move is atomic, preserves host and seat occupancy order, clears only that player’s ready state, and cancels any ongoing start countdown. Occupied or invalid targets leave the original seat untouched. During existing fixed-roster game intermissions only automatic seat assignment is available. A runtime may instead explicitly expose a current-phase seat-change capability (Blackjack betting only). While that capability is active, the Room permits AUTO_SEAT joins, exact vacant-seat selection, direct seat moves and voluntary spectating. The server rechecks it before mutating Room seats; an expired betting deadline locks seats even if its scheduled callback has not yet run. A runtime without this capability keeps existing restrictions.

A seat is not the same object as game-specific player state.

Example:

```text
Room:
Seat 2 = Angus

BigTwoGame:
PlayerState(Angus)
    hand = [...]
```

The Game Runtime may create any game-specific player state mapped from the Room seat roster.

Do not merge Room seat objects with game-specific state.

## Seat chronology

Room seating should preserve enough chronology to answer questions such as:

- who sat most recently;
- who should be moved to spectator if the selected game supports fewer seats;
- who joined before whom.

If a five-seat Room configuration changes to a four-seat game, the most recently seated human should be moved to spectator rather than removing an arbitrary participant.

The exact storage representation is not fixed, but seat occupancy must not be treated as an unordered set.

## Spectators

Spectators are normal Room members who do not currently occupy a player seat.

Their presence must not be limited by the selected game's maximum player count.

The platform keeps an in-memory spectator sharing preference per authenticated user across Rooms, guilds and sessions. It defaults to off and resets on server restart. Only the owner can change it. Changes trigger fresh viewer-specific snapshots in each affected guild.

The Game Runtime decides what can be disclosed. During a Big Two round, only connected Room spectators receive the hands of currently seated humans who opted in. Spectators choose which authorized hand to display locally. Revocation, a move to a player seat, bot takeover and round end remove access. A disconnected client clears shared hands until it receives a fresh snapshot.

Future behaviours such as seat queues or taking over seats may be added without changing the fundamental Room model.

Those behaviours are not required for the first V2 migration unless needed to preserve an existing Big Two flow.

## Host

Host ownership belongs to the Room.

The host may eventually control:

- selected game;
- editable game settings;
- bot settings;
- Room start;
- kicking users;
- explicit host transfer.

The server validates all host actions.

### Manual host transfer

The host may transfer ownership to another human Room member.

### Host leave

When the host explicitly leaves, ownership should transfer deterministically to another human Room member.

The exact priority may be implemented simply at first, but it must be deterministic rather than accidental array ordering.

Bots can never become host.

The host keeps ownership during a 60-second disconnect reservation. Expiry uses the same deterministic transfer as explicit leave.

## Empty Room destruction

Rooms are ephemeral.

If a runtime has a locked round with a settlement still requiring durable submission, the empty Room is removed from Lobby discovery immediately but its runtime may explicitly retain the application's deadline wake-up until settlement succeeds. The detached runtime cannot accept new occupants. Other empty Rooms dispose normally. Graceful application disposal also visits detached runtimes.

When a Room has no remaining human members, it should be destroyed.

A reserved human still counts toward Room membership until expiry.

## Leave vs disconnect

`LEAVE` and `DISCONNECT` are different concepts.

### Explicit leave

The user intentionally leaves the Room.

The Room immediately applies the appropriate leave lifecycle.

### Disconnect

The transport connection disappeared and the platform does not yet know whether the user intends to leave.

Reconnect follows:

```text
CONNECTED
    ↓
DISCONNECTED_RESERVED
    ↓
reconnected → CONNECTED
or
timeout → remove/release
```

Only the final connection closing in that guild starts the reservation.

## Pre-game ready system

The initial Room ready system belongs to the Room, not to Big Two.

The Room may begin the start countdown when:

- the number of seated humans is at least the selected game's `minHumanPlayers`;
- every currently seated human is ready.

Bots do not participate in human ready checks. Bot fill policy is separate and may fill remaining game seats later.

```text
WAITING
    ↓
seatedHumans >= minHumanPlayers
and every seated human is ready
    ↓
5 second countdown
(Room remains WAITING)
    ↓
create Game Runtime
    ↓
IN_PLAY
```

While the countdown is running, relevant setup changes may cancel it without introducing a separate `STARTING` Room status.

Examples include:

- a seated human unreadies;
- a seated human leaves the seat/Room;
- selected game changes;
- a core game setting changes.

In `WAITING`, releasing a human seat clears all pre-game readiness and cancels the countdown. This includes choosing to spectate, leaving the Room and reservation expiry. A temporary disconnect preserves readiness. Taking an empty seat leaves other players' readiness intact and the new occupant begins unready.

## Shared ready/countdown helpers vs state ownership

Pre-game Room readiness and a game's own post-round readiness are separate state.

They may reuse common helper functions/components for:

- ready-user tracking;
- "all required users ready" checks;
- countdown timing;
- countdown cancellation/shortening.

However, they must not share one state object.

```text
Room
└── PreGameReadyState
```

is owned by the Room.

```text
BigTwoGame
└── PostRoundState
```

is owned by Big Two.

A future game may use a completely different post-round flow.

Prefer composition/shared helpers over forcing every game into a large readiness inheritance hierarchy.

## Game Runtime

When the Room enters `IN_PLAY`, it creates the selected game's Runtime.

The Game Runtime owns:

- gameplay state;
- game rules;
- legal gameplay actions;
- game-specific player state;
- game-specific phases;
- bot gameplay decisions;
- round/session continuity;
- win/result handling;
- post-round lifecycle.

The Room does not interpret those rules.

For V2, the only Game Runtime that needs to exist is:

```text
BigTwoGame
```

Future games may have completely different internals.

### Runtime registration and application boundary

The composition root registers each game definition with its configuration validator and runtime factory. A definition without a factory can be selected for preview but cannot start a countdown. The factory reads the Room's current roster and configuration. The game owns settings defaults and snapshots its settings at creation.

The application schedules the Room countdown or the active runtime's next deadline. The runtime handles advancement, roster changes, intermission and the decision to end play. The application disposes the runtime when play ends, the Room is destroyed or the application shuts down, including runtimes with no pending deadline.

The socket adapter binds the game event to its game ID and obtains the actor from the authenticated connection. The application checks membership, seat, connection and active game ID. The runtime validates its request, rejects stale or unauthorized actions and produces each viewer's game snapshot. The current Activity socket and client contracts retain the Big Two payload and snapshot types. The application and domain do not interpret those types.

## Game Runtime may span multiple rounds

Do not recreate the entire Game Runtime after every round.

A Big Two Game Runtime may contain:

```text
BigTwoGame
├── Round 1
├── PostRound
├── Round 2
├── PostRound
└── ...
```

This allows Big Two to own continuity such as previous winner behaviour, post-round readiness, roster-change consequences, and other Big Two-specific round rules.

The Game Runtime is destroyed when the game session actually ends or the Room leaves the in-play game lifecycle.

## Game configuration snapshot

Editable Room game settings apply before start.

When the game begins, the Room validates and snapshots the current configuration into the new Game Runtime.

```text
Room editable config
        ↓
start
        ↓
validated runtime config snapshot
        ↓
BigTwoGame
```

The host should not be able to mutate the running game's core configuration by editing pre-game settings after the Game Runtime starts.

## Room seats vs Game players

The Room seat roster is authoritative for participation identity.

The Game Runtime may maintain game-specific player state, but must not create an independent competing source of truth for who occupies which Room seat.

Avoid the current failure mode where multiple arrays/maps can disagree about players.

## Gameplay lifecycle belongs to the Game

Once `IN_PLAY`, internal game lifecycle belongs to the Game Runtime.

This includes game-specific post-round continuation.

Before publishing any Big Two deal, the server checks all four 13-card hands, including bots. If any hand has neither an ace nor a two and at most two J/Q/K cards in total (雙公無煙 Dee), the server reshuffles the full deck and deals again until every hand passes.

Big Two uses one runtime across rounds. The first play of a fresh round must contain 3♦. Passing on the opening play or a free lead is forbidden. Three consecutive passes give the last player a free lead.

The runtime shows the winning play to everyone for three seconds. Hand sharing ends immediately and play, seat changes and next-round readiness stay locked until settlement. Reconnecting viewers join the same server-timed reveal.

The winner leads the next round after a 15-second intermission starting at settlement. When all seated humans ready, the remaining time is capped at five seconds. A participating roster change resets winner priority for the next deal. Joins during play start as spectators. Seats can change between rounds without revealing the previous occupant's hand.

At round end each loser loses one point per remaining card and the winner gains their sum. Big Two freezes the results for the finishing players throughout intermission. Totals carry over while the same roster continues, including temporary disconnects. A seat change resets accumulated points, including when a bot takes over during play.

A future game may instead automatically begin a new hand after a short fixed countdown.

The Room must not hard-code one universal post-round voting/ready flow.

Only the initial pre-game Room ready system is generic.

## Bot responsibility

The Room may own bot seat configuration required to prepare a game.

The Game Runtime owns bot gameplay behaviour.

Big Two fills all four seats. The host selects Easy (default), Normal, Hard or Professional before the game. Easy uses the smallest legal move unless it can win immediately. Normal plans disjoint combinations and uses public play history. Hard compares moves using up to 96 sampled worlds. Professional uses a [pretrained four-player model](BIG-TWO-TRAINING.md#professional-inference) to score locally legal moves using its own hand and public information. Hard and Professional work in cooperative batches during the existing bot delay, with Normal as their fallback if no suggestion is ready.

A bot takes over a departing player's hand through the end of the round on explicit leave or reservation expiry. When the last seated human leaves, the runtime ends immediately and remaining spectators return to the waiting Room.

Bot gameplay actions should be validated through the same rule pathway as human gameplay actions where practical.

Do not make the generic Room layer understand Big Two bot strategy.

## Server authority

The server is authoritative for:

- Lobby/Room membership;
- host;
- seats;
- spectators;
- Room configuration;
- ready state;
- active Game Runtime identity/state;
- gameplay validity;
- private game information.

Clients request transitions/actions.

Clients do not directly assign themselves seats, host permissions, cards, game state, or other authoritative state.

## Networking boundary

Discord SDK and Socket.IO are transport/integration concerns.

Domain objects should not require Discord SDK objects or raw socket objects to perform rule logic.

The networking layer should translate authenticated/authorized client requests into Lobby, Room, or Game operations.

This boundary is important so that Big Two rules and later Room logic can be tested without running Discord.

## Player presence and reconnect

Connection lifecycle should be centralized through an application-wide `PlayerPresenceManager` (or equivalently named presence service).

This service owns **connection presence only**. It may track information such as:

```text
userId
→ active connection IDs
→ connected / disconnected
→ disconnect timestamp
→ reconnect grace/reservation expiry
```

It must not own:

- Room seats;
- Room host state;
- spectator state;
- game hands/cards;
- turns;
- game-specific player state.

The service should conceptually support presence events such as:

```text
playerDisconnected
playerReconnected
playerDisconnectExpired
```

Room and active Game Runtime code may subscribe/listen to these events and perform their own follow-up behaviour.

For example:

```text
PlayerPresenceManager
        │
        ├── playerDisconnected(user)
        │        ├── Room keeps membership/seat reserved
        │        └── Game Runtime keeps its player state and applies game-specific handling
        │
        ├── playerReconnected(user)
        │        ├── Room restores connected presence without changing the seat
        │        └── Game Runtime resumes according to its own rules
        │
        └── playerDisconnectExpired(user)
                 ├── Room may finally release/remove the member/seat
                 └── Game Runtime handles the resulting roster consequence
```

A transport-level socket disconnect must not immediately mean that the user is disconnected if another active connection for the same user still exists.

A practical presence model may therefore track:

```text
Map<UserId, Set<ConnectionId>>
```

and emit a true disconnect transition only when the final active connection disappears.

The presence service should be application-wide through dependency injection/composition rather than a hidden imported global singleton. This keeps tests and ownership boundaries explicit.

### Reconnect reservation

The intended lifecycle is:

```text
CONNECTED
    ↓ final connection disappears
DISCONNECTED_RESERVED
    ↓
reconnected → CONNECTED
or
grace timeout → reservation expires
```

During `DISCONNECTED_RESERVED`:

- the Room keeps the member and their seat reserved;
- an active Game Runtime keeps that player's game-specific state;
- neither Room nor Game treats the disconnect as an explicit leave.

The final connection for a user in a guild starts a 60-second reservation. The pre-game countdown stops while a seated human is disconnected. In Big Two an absent player's turn waits for reconnect or expiry. Reconnection synchronizes the Room and the viewer's own hand from authenticated server state.

## Current implementation strategy

The existing project already contains useful Big Two work and automated tests.

The migration should preserve tested game logic rather than discard the entire repository.

Useful existing areas include:

- `shared/games/big-two/cardLogic.ts`;
- pure Big Two bot decision logic where safe;
- existing Big Two behaviour covered by tests;
- reusable UI/assets where appropriate.

The current Room/socket/lifecycle code is not a required compatibility contract.

V2 may replace it where it mixes Room membership, Big Two session state, voting, game-specific lifecycle, and connection lifecycle.

## V2 migration principles

1. Keep the automated test baseline green.
2. Do not perform one giant rewrite.
3. Introduce the new domain boundaries before adding new games.
4. Move Big Two behind the Game Runtime boundary.
5. Only add abstractions required by current Big Two + Room requirements.
6. Do not implement speculative support for future games during the initial migration.
7. Treat a future second game as the real test of whether further shared abstraction is required.

A likely migration order is:

```text
tests/build baseline
        ↓
Lobby/Room domain models
        ↓
Room membership/host/seats/spectators
        ↓
selected Game Definition + Room preview boundary
        ↓
pre-game ready/countdown lifecycle
        ↓
BigTwoGame runtime boundary
        ↓
migrate current Big Two gameplay
        ↓
replace old Room/game lifecycle paths
        ↓
manual Discord Activity integration testing
```

## Architectural invariants

These rules should be treated as the V2 contract unless this document is deliberately revised.

1. One Discord guild has its own Lobby.
2. The Lobby contains logical Rooms.
3. A user belongs to only one Room at a time in that guild.
4. Entering a Room switches the UI to that Room; returning to Lobby requires leaving it.
5. A Room can exist without an active Game Runtime.
6. Selecting/changing a game does not start a Game Runtime.
7. Core game settings are editable before start and snapshotted when the Game Runtime starts.
8. A Room in `IN_PLAY` wraps one active Game Runtime.
9. The Room does not interpret game-specific rules.
10. Room membership is not limited by the game's player-seat count.
11. Spectators are first-class Room members.
12. Seats are owned by the Room.
13. Game-specific player state is separate from Room seats.
14. The Room seat roster is authoritative for participation identity.
15. Host ownership is a Room concern.
16. Bots cannot become host.
17. Pre-game ready/countdown state is owned by the Room; the countdown does not require a separate `STARTING` Room status.
18. Post-round/gameplay continuation is owned by the Game Runtime.
19. Shared helper code may be reused across ready/countdown systems without merging their state ownership.
20. A Game Runtime may span multiple rounds.
21. Explicit leave and disconnect are different concepts.
22. Disconnect reserves Room membership/seat and active Game participant state until reconnect reservation expires.
23. Connection presence is an application-wide concern and must not own Room seats or Game-specific state.
24. Empty Rooms are destroyed when no human member/reservation remains.
25. The server is authoritative.
26. Discord/Socket.IO transport details should not be embedded in pure game rules.
27. Initial V2 started with Big Two; the accepted Hong Kong Mahjong runtime now shares the same platform boundary.
28. Future-game abstractions are added only when real requirements justify them.

## Deferred decisions

These are intentionally not required for initial V2:

- seat queue UX/policy;
- exact post-round Big Two UI;
- room privacy/invites;
- cross-guild/global room discovery;
- PostgreSQL schema/ORM/migration design;
- durable Room/Game snapshot persistence;
- replay/event sourcing;
- universal game capability system;
- universal tabletop primitives;
- detailed rules/settings for future games;
- production deployment architecture.

Deferring these is deliberate. They should not block the Lobby → Room → Game migration.

## Account scores
The platform owns one signed virtual score per authenticated Discord account across guilds and games. A game runtime registers the account owners of an unresolved round, emits authoritative net score deltas on settlement, and cancels genuinely unfinished rounds. The common service persists balances and a per-runtime monotonic settlement marker in one encrypted atomic file update; use bigint internally and decimal strings at the transport boundary. A failed commit stays pending for retry and cannot be reset. The exact game multipliers live in each game module. Lobby-only reset requires no membership in any guild's room and no pending score round. Authenticated own-score requests expose no other account identity or raw score mutation. The score visibility preference defaults public and is stored as encrypted opt-outs. The server projects permanent totals only to actual members of the same waiting room, subject to the member's preference; the viewer always receives their own total. Lobby sync contains only its authenticated viewer's total. No permanent totals appear in active game snapshots or room summaries. Session scores stay separate.
