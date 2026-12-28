# AGENTS.md

## Project

This repository is a Discord Embedded Activity for a server-authoritative multiplayer tabletop game platform.

The current implemented games are Big Two and Hong Kong Mahjong.

The V2 direction is **not** to add features directly onto the old single-room Big Two architecture. The platform is being reorganized around:

```text
Discord Guild
    ↓
Lobby
    ↓
Room
    ↓
Game Runtime
```

Before making architectural or lifecycle changes, read:

0. `docs/CURRENT-STATE.md`
1. `docs/PRODUCT-VISION.md`
2. `docs/ARCHITECTURE-V2.md`
3. `docs/FUTURE-FEATURES.md`

`ARCHITECTURE-V2.md` is the architectural contract.

`PRODUCT-VISION.md` explains the product intent.

`FUTURE-FEATURES.md` is an idea backlog and **must not be treated as a list of approved requirements**.

## Core rules

### Keep Lobby, Room, and Game separate

- Lobby manages guild-scoped Room discovery/creation.
- Room manages membership, host, seats, spectators, selected game, pre-game configuration, and pre-game ready/start state.
- Game Runtime manages gameplay rules/state/lifecycle.

A Room can exist without a Game Runtime.

Selecting a game is not the same as starting a game.

### V2 supports Big Two and Hong Kong Mahjong

Do not build speculative abstractions for future games unless a current task explicitly requires them.

Prefer the smallest architecture that cleanly supports the current Room model and both implemented games.

### Do not over-engineer

Avoid generic framework layers solely because the product may support many games later.

Do not create universal abstractions for cards, decks, boards, dice, tokens, phases, capabilities, or lifecycle strategies until multiple real implementations justify them.

### Preserve tested Big Two logic

Existing pure Big Two logic and tests are valuable migration boundaries.

Do not rewrite working/tested rules simply to fit a new architecture.

Refactor/move them behind the V2 Game Runtime boundary incrementally.

### Server authority

The server owns authoritative Room and Game state.

Never trust the client to assign itself host, seat, game state, cards/private state, ready authority, or permissions.

Private information must not be sent to unauthorized clients.

### Seat ownership

Seats belong to the Room.

Game-specific player state belongs to the Game Runtime.

Do not create competing authoritative participant rosters across Room and Game code.

### Ready ownership

Pre-game Room ready/countdown state belongs to the Room.

Post-round continuation/readiness belongs to the active Game Runtime.

Shared helper functions are fine; shared state ownership is not.

### Room lifecycle stays small

Use `WAITING` and `IN_PLAY` as the core Room lifecycle states.

A pre-game countdown does not require a separate `STARTING` status. The Room remains `WAITING` until the active Game Runtime is actually created.

### Player-count semantics

Game Definition should use `minHumanPlayers` for the minimum number of seated humans required to start.

All currently seated humans must be ready.

Bots are not counted toward `minHumanPlayers`; bot fill policy is separate.

`maxPlayers` is the game player-seat capacity, not total Room membership.

### Leave is not disconnect

Do not automatically model every transport disconnect as an explicit user leave.

An explicit Room leave removes the member according to Room/game lifecycle rules.

A temporary disconnect should preserve the user's Room membership/seat and active Game participant state for a reconnect grace period.

Connection presence should be centralized in an application-wide `PlayerPresenceManager` / presence service that tracks connection state and emits presence transitions. It must not own Room seats or game-specific player state.

Prefer explicit dependency injection/composition over an imported hidden global singleton.

Room and Game Runtime code may react independently to presence events.

Keep the seat, host role and hand reserved for 60 seconds after the last connection closes in that guild. Follow the Big Two takeover and round continuity rules in `docs/ARCHITECTURE-V2.md`.

## Development discipline

The project previously accumulated bugs through repeated feature additions without an automated safety net.

Do not repeat that workflow.

For non-trivial changes:

1. inspect the relevant existing code;
2. preserve current behaviour with tests where appropriate;
3. make one focused change;
4. add regression tests for fixed bugs;
5. run relevant test/type/build checks;
6. report pre-existing failures separately from failures introduced by the change.

Do not silently fix unrelated issues in the same task.

### Git commits

Start each independent feature or fix on its own focused branch from the latest appropriate local integration branch. The accepted Mahjong milestone is integrated into `dev`; create new feature branches from the latest appropriate integration branch (normally `dev`). Separate future game milestones may use their own agreed integration branch.

Run the relevant tests, type checks, lint and build before committing. Once verification passes, commit the scoped changes directly with a conventional commit message and merge that individual branch back into its local integration branch using `git merge --no-ff` before starting the next task. No separate manual review or per-commit approval is required unless the user explicitly requests acceptance first.

The Mahjong Bot adapter, loader and loopback-only test fixture are part of normal `dev` development. Start feature branches from `dev`, test, commit and merge each task there. Use the dedicated `testing-dev` worktree to run authenticated Discord DEV acceptance tests; fast-forward it from the latest `dev` before testing. Do not develop features directly on `testing-dev`. The pinned Mahjong champion runtime and weights are bundled alongside their MIT licence in server/src/games/mahjong/bot/champion; no model path environment variable is required. Do not push, publish files or deploy the model without the owner's release approval. Historical feature branches are retained for provenance, not as bases for new gameplay tasks.

Do not push, open a pull request or deploy unless the user explicitly requests it.

## Testing baseline

The repository has an automated baseline for:

- `shared/games/big-two/cardLogic.ts`
- `server/src/games/big-two/bot/botLogic.ts`

Keep it green.

Known defects may remain as TODO/skipped tests until their dedicated fix task.

When changing gameplay rules, distinguish explicitly between intended rule change, bug fix, and current-behaviour characterization.

Do not choose a different Big Two house ruleset without an explicit product decision.

## Architecture migration style

Preferred approach:

> replace the platform shell behind tested boundaries

Avoid:

> delete everything and rewrite the whole repository at once

The old Room/socket/game lifecycle code is not a compatibility contract if it conflicts with V2 architecture.

Reusable game logic, tests, UI pieces, and assets should be retained where practical.

## Persistence guidance

PostgreSQL is the chosen durable database technology, but initial V2 does not require a database.

Do not introduce PostgreSQL merely because it is the future database choice.

The immediate priority is the Lobby → Room → Game Runtime architecture and Big Two migration. In-memory Lobby/Room/Game state is acceptable during this phase.

When persistence is introduced later:

- keep persistence concerns outside pure game-rule logic;
- do not make every live gameplay action database-driven without a concrete requirement;
- do not add Redis or distributed state infrastructure unless real scaling requirements justify it;
- defer ORM/schema/migration choices until the persistence task is explicitly started.

Pure client preferences may remain local until server synchronization is required.

---

## Reports

Codex/investigation reports belong under:

```text
codex-reports/
```

This directory is intentionally ignored by Git.

Use sequential prefixes:

```text
001-...
002-...
003-...
```

Reports are work records, not permanent architecture/product truth.

Permanent project documentation belongs under `docs/` and should be committed.

## Branch/task scope

Use focused branches/tasks.

Examples:

```text
feat/testing-baseline
chore/build-baseline
feat/v2-room-model
feat/v2-lobby
feat/v2-big-two-runtime
fix/...
```

Do not combine unrelated lifecycle, deployment, UI, and gameplay work in one large change unless explicitly requested.

## When requirements are unclear

Do not invent major product behaviour.

For architecture-sensitive questions, consult the docs first.

If the docs intentionally defer a decision, keep the implementation focused on the current requirement rather than designing a large speculative framework.

If a task genuinely requires a deferred product decision, surface that decision clearly rather than silently choosing one.

## Documentation updates

When an approved architectural decision changes, update `docs/ARCHITECTURE-V2.md`.

When product intent changes, update `docs/PRODUCT-VISION.md`.

When an idea is added without commitment, update `docs/FUTURE-FEATURES.md`.

Do not promote an item from Future Features into architecture merely because it appears in that file.

### Documentation maintenance

- Keep `docs/CURRENT-STATE.md` concise and current at verified milestones: implementation, testing, acceptance, branch status and blockers are distinct.
- Keep `docs/FUTURE-FEATURES.md` as an unfinished backlog, not a changelog. Remove completed entries when the user accepts them or when relevant verification confidently establishes completion. Preserve uncertain or deferred ideas instead of silently dropping them.
- Keep game-specific behavior and rules in `docs/games/`, and update the affected guide when rules or behavior change. The accepted Mahjong guide and rules are now on `dev`.
- Move durable verified decisions to the appropriate game guide/current-state or architecture/product contract. Keep working notes and handoffs in ignored `codex-reports/`; do not duplicate stale statuses or claim unverified results.

### Agent planning, model selection and verification
- Resolve material ambiguity before starting large tasks; split independent work into isolated branches with clear scopes and acceptance criteria.
- Use local Qwen for bounded mechanical changes and documentation; assign cross-file features or complex logic to Codex Astra Medium; reserve High for genuinely hard game logic, architecture or security issues.
- Never assume model correctness; inspect diffs, run tests, and verify visual features against actual viewports and the Discord path when possible rather than relying solely on unit tests.
- The lead delegates independent tasks when requested or approved, avoiding parallel edits in the same files and limiting correction loops to three iterations before user review.
- For long tasks or handoffs, provide current state plus a concise ignored report covering branch, changes, tests, blockers, and next action without creating unnecessary permanent docs.
