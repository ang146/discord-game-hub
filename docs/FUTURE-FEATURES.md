# Future Features

## Purpose

This file is a product idea backlog and memory aid.

Items here are **not automatically approved requirements** and do not override `ARCHITECTURE-V2.md`.

Before implementing a large item, decide whether it belongs in the current milestone and create a focused implementation plan.

## Platform / Lobby

### Near-term

- Guild-scoped Lobby.
- Multiple logical Rooms inside one Discord guild Activity.
- Room browser showing selected game, seated players, spectators/total members, and waiting/in-play state.
- Create Room.
- Enter Room.
- Leave Room back to Lobby.
- Destroy Room when no human member/reservation remains.

### Later ideas

- Room sorting/filtering.
- Recent Room history.
- Room invite shortcuts.
- Private/invite-only Rooms if ever needed.
- Cross-guild/global discovery is not currently planned.

## Room

### Near-term

- Host ownership.
- Manual host transfer.
- Deterministic host transfer when host explicitly leaves.
- Seated player vs spectator state.
- Join preference: auto-seat if possible / always spectate.
- Game selection while waiting.
- Game-specific Room preview.
- Table/seat layout changes when selected game changes.
- Host-editable pre-game settings.
- Pre-game ready state.
- 5-second start countdown when at least `minHumanPlayers` are seated and all seated humans are ready; the Room remains `WAITING` until the Game Runtime is created.
- Cancel pre-game countdown on relevant setup changes.

### Planned / ideas

- Kick member.
- Seat queue.
- Manual seat switching.
- Better host controls.
- Room capacity limit only if a real need appears.

## Room visual presentation

Use lightweight tabletop-style 2.5D visuals without a real 3D engine.

Potential techniques:

- CSS trapezoid tables;
- oval tables;
- textures;
- gradients/shadows;
- background artwork;
- animated game-theme transitions;
- data-driven seat anchor positions.

## Reconnect / player presence

Architecturally planned:

- Introduce an application-wide `PlayerPresenceManager` / presence service for connection-state tracking.
- Track a user's active connection IDs rather than treating each socket independently.
- Emit/dispatch presence transitions such as disconnect, reconnect, and reservation expiry.
- Allow Room and active Game Runtime code to react independently to those presence events.
- Keep Room membership/seat reserved during the reconnect grace period.
- Keep active Game Runtime player state reserved during the reconnect grace period.
- Restore the existing Room seat and game participant state when the same user reconnects.
- Release/remove the reservation only after timeout according to Room and game-specific rules.
- Keep presence management separate from Room seat ownership and game-specific player state.
- The initial reservation and Big Two substitution policies are now defined in ARCHITECTURE-V2.md.

## Spectators

Planned / ideas:

- Spectator capacity independent of player-seat count.
- Become spectator voluntarily.
- Take an available seat.
- Seat queue.
- Join active Room as spectator.
- Server-enforced privacy.

## Big Two

Big Two is the first V2 Game Runtime.

### Near-term

- Preserve tested card rules.
- Move existing gameplay behind `BigTwoGame`.
- Validate bot actions through normal game rules.
- Stabilize round lifecycle.
- Replace/redo current leave/rematch/vote behaviour where necessary.
- Preserve multiple-round continuity inside one Big Two runtime.
- Fresh-round behaviour when the participating roster changes.
- Keep bot difficulties but repair known model defects in isolated work.

### Known areas to revisit

- legacy voting/rematch cleanup after the V2 transition;
- bot self/opponent modelling;
- Professional probability calculations;
- deal/fairness logic;
- build/typecheck baseline;
- socket authentication/authorization.

## Mahjong follow-up queue

- Player acceptance pending for the local tilted, trapezoidal 2.5D table: efficient use of space; reserve centre for discards and the physical wall, move existing obstructive avatars and names into dedicated compact seat areas instead of oversized characters, and show prevailing wind/seat wind/round information along the bottom. Keep the current central indicator until that layout replaces it.
- Player acceptance pending for the local physical wall and deal presentation: visible stacked tiles; dice determine a server-authoritative break in the wall; synchronize animation of each seat taking 4 tiles three times, then each 1 and dealer 2 total (14 dealer, 13 others). Draw replacement flowers/kongs from the tail. Preserve authoritative wall order, privacy, legal rules, and reconnect consistency; animations must not control the game state.

## Future games

Ideas only, not committed plans:

- Mahjong;
- Poker;
- Blackjack;
- UNO;
- Aeroplane / Flying Chess;
- Three Kingdoms Kill / 三国杀;
- Betrayal at House on the Hill;
- Nemesis;
- other scripted tabletop games.

Do not build abstractions for these games before implementation begins.

When a second real game is added, use it to test and refine the Game Runtime boundary.

## Game-specific pre-game settings

Future games may expose settings in the Room before start.

Examples only:

- Mahjong: starting dealer, number of rounds/circles, ruleset, scoring/hand rules.
- Poker: variant/table settings, blinds, seat/bot choices.

These settings should become a runtime configuration snapshot when the game begins and should not be freely mutated while the game is running.

## Post-round flows

Different games may use different post-round behaviour.

Examples already discussed:

### Big Two / Mahjong style

- longer intermission;
- humans may ready early;
- everyone ready shortens to a final ~5 second countdown;
- participant change may force a fresh continuity state.

### Poker / Blackjack style

- short automatic intermission;
- no requirement that every human presses Ready;
- join/leave/bot changes may occur between hands without resetting the countdown.

These are future game-runtime responsibilities, not one generic Room voting system.

## User preferences

### Client/local

Ideas:

- music volume;
- sound-effect volume;
- animation intensity;
- visual preferences;
- card sorting;
- default join mode: Auto-seat / Spectate.

Server-authoritative spectator sharing is covered in [Architecture V2](ARCHITECTURE-V2.md#spectators).

## Testing

Planned:

- More unit tests around game rules.
- Regression tests for every fixed bug.
- Room lifecycle tests.
- Socket integration tests.
- Bot-vs-bot Big Two simulations.
- Deterministic fixtures/seeds where useful.
- Manual multi-client Discord Activity test checklist.

## Development / environments

Planned:

- Separate development and production Discord Applications/Activities.
- Stable development Activity URL.
- Reconstruct and document Cloudflare Tunnel setup.
- Separate development/production environment variables.
- Pin a supported Node LTS version.
- Add CI once build/test commands are stable.

## Deployment

Planned / later:

- Dockerize the application.
- Docker Compose for Raspberry Pi deployment.
- Potential services later: application, cloudflared, database only when needed, Redis only when justified.
- Production Discord Activity hosted from Raspberry Pi or another always-on host.
- Document full deployment/recovery procedure after it is understood.

## Persistence / recovery

Deferred ideas:

- persistent user preferences;
- saved Rooms or sessions;
- restart recovery;
- statistics/rankings;
- game history;
- replay/debug logs.

## Documentation

Potential long-term structure:

```text
docs/
├── PRODUCT-VISION.md
├── ARCHITECTURE-V2.md
├── FUTURE-FEATURES.md
├── DEVELOPMENT.md
├── DEPLOYMENT.md
└── games/
    ├── big-two.md
    └── ...
```

Create game-specific documentation only when that game is being actively implemented.
