# Current state

## Verified baseline

Date 2026-12-26. Dev feature baseline `bd2f9ab`. 339 tests passing. Commands `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build` passed. Real Discord features accepted: core multiplayer, speaking green ring, Pass/Your Turn, removal of More debug, and Auto Select. Mobile full device acceptance still outstanding.

## Implemented

Big Two remains the default registered game; Hong Kong Mahjong is registered when enabled in the development Activity. Tech stack: Node/TypeScript, React and Socket.IO, with in-memory state. Architecture: server-authoritative guild Lobby -> Room -> Game Runtime. The Room owns the host, seats, spectators, ready state and five-second pre-game countdown. Reconnect reservations last 60 seconds. Spectator hand sharing is per-player, opt-in and private by default. UI supports local en/zh-HK, mobile landscape, minimum desktop 1:1, shared avatars, audio controls, and shared enhanced egg throw (300ms cooldown, fried-egg recipient splat and spectator-origin animation). The owner accepted the egg effect in native Discord on 2026-12-28.

## Remaining work

1. Complete the remaining Mahjong native Discord acceptance and mobile/privacy verification.
2. Select the final victory sound, merge the accepted Mahjong milestone into dev, and prepare the initial deployment.

Mahjong resides on the separate `mahjong-dev` branch. The custom engine, scoring, room and realtime integration, settings and 2.5D table are implemented. Big Two dev feature baseline `0440477` is synchronized: Auto Select, Pass/Your Turn, and removal of voice diagnostics. The shared room countdown now fades above the game icon. Mahjong uses the confirmed standard fan table, including concealed hand and independent stacking; final-discard win-only, kuikae restrictions, thirteen-orphans concealed-kong robbery and robber payment are validated. Three server dice select a physical cut (including wrap across wall sides), opening flower replacements rotate by seat and animate in server order. On 2026-12-28, 509 tests, typecheck, lint and build passed, including the opposite-seat tile sizing, right-hand action anchor, spectator sharing persistence, live cumulative score badges, private insufficient-fan dismissal and deadline-driven 4/6-second progress bar. Muted loopback checks with scripted bots covered English and Chinese hints, simultaneous chow and nonblocking self-draw at 480×480, 850×400 and 1941×807. Muted headless Chrome verified the bilingual card at 480×480, 800×800, 850×400 and 1941×807 and a local capped self-draw through collection and the next deal. Earlier 1:1 and portrait-boundary browser checks passed for both games; headless Chrome verified three dice and sequential flower flights on desktop and narrow screens. Big Two flush tests explicitly cover rank before suit. Language, audio and Mahjong auto-draw are stored locally per authenticated account. Spectator hand-sharing opt-in and revocation are persisted by the serving process per authenticated account, using an atomic file in server/.local-data/spectator-sharing.json by default (override with SPECTATOR_SHARING_PATH). Store the file on a writable persistent volume in production. Server restart preserves the preference, not the in-memory room or session. Missing preferences default private; an invalid file stops startup rather than silently granting disclosure. Native restart acceptance pending. The owner accepted the upstream MIT-labelled champion weights for integration; the adapter is now on `mahjong-dev`. The dedicated `testing-dev` worktree runs the Discord DEV server and follows `mahjong-dev`. The model files remain external and untracked with the MIT notice. No production deployment or Pi Docker test has been completed.

## Native Discord acceptance on 2026-12-28

Angus tested at 800×800 (1:1) before the side layout change. He accepted game selection, Room settings and ready, language and audio, dice, opening and draw direction, minimum fan with Bots, call countdowns and previews, discard sorting and spacing, kong, confetti, reveal, collection, the next hand and dealer progression, mixed human and Bot play, rejoining, and Big Two.

The enhanced shared egg effect, including spectator-origin animation, was accepted on the follow-up native test. Packet dealing, flower replacement rotation and competing claim priority were not manually tested. Spectator privacy acceptance is unconfirmed. Muted headless Chrome checks of the unified Mahjong table covered both side seats, dense melds and flowers, 36 discards per seat, prompts and reveal at 480×480, 800×800, 850×400, 1280×720 and 1941×807. The owner accepted the settlement scorecard, insufficient-fan explanation, 1:1 table and opposite-seat exposed tiles. Native Discord acceptance of the latest hand-anchored action position, insufficient-fan Pass and progress bar, cumulative totals and spectator preference persistence is pending.

## Deployment and verification

Deployment after both games are accepted by the user: separate dev/prod apps, Docker, Pi4 ARM64 2GB resource test, Cloudflare, CI/CD, health/rollback/backup/reboot. For real Discord testing, run `npm run build` and serve the client with `npm run preview --workspace=client` alongside `npm run start --workspace=server`. Discord can cache development source modules for up to four hours; built hashed assets avoid stale source/CSS.

## Further reading

[ARCHITECTURE-V2.md](ARCHITECTURE-V2.md), [PRODUCT-VISION.md](PRODUCT-VISION.md), [FUTURE-FEATURES.md](FUTURE-FEATURES.md), [games/BIG-TWO.md](games/BIG-TWO.md), [AUDIO.md](AUDIO.md), [BIG-TWO-TRAINING.md](BIG-TWO-TRAINING.md).
