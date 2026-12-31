# Product Vision

## What this project is

This project is a **server-authoritative multiplayer tabletop game platform implemented as a Discord Embedded Activity**.

It is not intended to remain a Big Two-only activity. Big Two was the first supported game and starting point for the V2 migration. Hong Kong Mahjong and Blackjack have since been implemented using the same platform.

The long-term product flow is:

```text
Discord Guild
    ↓
Guild Lobby
    ↓
Room
    ↓
Game Runtime
```

A user opens the Activity inside a Discord server, sees rooms belonging to that server, joins or creates a room, takes a seat or spectates, and then plays whichever game that room is configured for.

The platform provides the multiplayer shell. Individual games provide their own rules and gameplay ecosystem.

## Product principles

### Lobby, Room, and Game are different things

- **Lobby** lists and creates rooms for the current Discord guild.
- **Room** manages people, host, seats, spectators, readiness, selected game, and room configuration.
- **Game Runtime** exists only while a game is actually in play and owns gameplay rules/state.

A Room can exist without an active Game Runtime.

Changing the selected game changes Room configuration and preview; it does not immediately create a running game.

### The platform owns multiplayer structure

The platform owns concerns such as:

- room creation/deletion
- room membership
- host ownership and transfer
- seats
- spectators
- seat chronology
- pre-game ready state
- room status
- selected game
- pre-game configuration
- networking and server authority

The platform should not need to understand Big Two cards, Mahjong melds, Poker betting, board-game pieces, or other game-specific rules.

### Each game is its own ecosystem

A Game Runtime may have completely different:

- state
- phases
- actions
- UI
- bot logic
- round flow
- post-round behaviour
- hidden information
- replacement rules

The Room wraps the active Game Runtime while the Room is in play, but does not control its internal gameplay.

V2 began with **Big Two** and now supports **Hong Kong Mahjong** and **Blackjack** on DEV. Future abstractions should be extracted from real requirements rather than speculative support for games that do not yet exist.

### Server authority

The server is authoritative for Room and Game state.

Clients request actions; they do not decide whether those actions are valid.

Private information must not be sent to clients that are not allowed to see it.

### Spectators are first-class Room members

A game's player limit must not also limit total Room membership.

A four-player game may still have additional spectators.

Users may move between seated-player and spectator states when allowed by the Room/Game lifecycle.

Players may choose to share their own private information with Room spectators in games that support it. Sharing is off by default. In Big Two it lets spectators choose a shared hand to watch during play.

### The UI should feel like a tabletop room

Before a game begins, the Room should visually preview the selected game.

Changing game may change:

- background/theme
- table appearance
- seat count
- seat positions
- game settings shown to the host

The intended visual style is lightweight **2.5D-like tabletop presentation using normal React/CSS**, not a real 3D engine.

Tables may use trapezoid, oval, perspective-like shapes, textures, gradients, shadows, and data-driven seat anchors while avatars and controls remain normal readable 2D UI.

The Room preview is separate from the active game's runtime UI.

### Avoid premature framework design

This project may eventually contain many kinds of tabletop games, but V2 should not begin by building a universal card/deck/board/dice/token engine.

Shared abstractions should be created only when a real second or later game proves that the abstraction is useful.

The first goal is a clean platform shell with Big Two running inside it.

## Intended user flow

```text
Open Discord Activity
        ↓
Guild Lobby
        ↓
Create Room / Join Room
        ↓
Room UI
├── Host configuration
├── Selected game preview
├── Seats
├── Spectators
└── Ready state
        ↓
At least minHumanPlayers seated
and all seated humans ready
        ↓
5 second start countdown
(Room remains waiting)
        ↓
Room enters IN_PLAY
        ↓
Create Game Runtime
        ↓
Gameplay controlled by that Game Runtime
```

To return to the Lobby, a user leaves the Room.

A user belongs to only one Room at a time within the current guild. Their last connection closing reserves their seat, hand and host role for 60 seconds.

Big Two fills empty seats with bots and supports one to four seated humans. During play, a bot finishes the round for a player who leaves or whose reservation expires. The last seated human leaving ends the game immediately. Spectators can take a seat between rounds. The intermission lasts 15 seconds, shortened to at most five seconds when all seated humans are ready.

## Initial V2 scope

The initial V2 migration should focus on:

1. establishing the Lobby → Room → Game boundary;
2. preserving tested Big Two rule logic;
3. moving Big Two behind the new Game Runtime boundary;
4. replacing the old one-activity-instance/one-room assumption;
5. creating a clean Room model for members, host, seats, spectators, readiness, and selected game;
6. retaining server authority;
7. avoiding unrelated future-game abstractions.

Features such as durable persistence, advanced reconnect behaviour, additional games, public room discovery, cross-guild rooms, and complex deployment infrastructure can be added later.

PostgreSQL is the planned durable database when persistence is introduced, but the initial V2 platform does not require a database and may keep live Lobby/Room/Game state in memory.

## What this project is not

The project is currently **not**:

- a public global matchmaking service;
- a cross-server room browser;
- a free-form physics sandbox like Tabletop Simulator;
- a universal tabletop engine designed in advance;
- a collection of unrelated game-specific pages with duplicated lobby logic.

The intended product is one coherent Discord multiplayer tabletop platform with a shared Room experience and independent rule-enforced Game Runtimes.

## Shared virtual score
Players can keep one signed virtual account score across games and guilds without a cash balance or entry requirement. Scores can be negative, cannot be redeemed, and can be reset to zero from lobby Settings after all active rooms and unresolved rounds are cleared. Existing game rankings and rules remain independent.
