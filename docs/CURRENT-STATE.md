# Current state

## Verified baseline

Date 2026-12-26. Dev feature baseline `bd2f9ab`. 339 tests passing. Commands `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build` passed. Real Discord features accepted: core multiplayer, speaking green ring, Pass/Your Turn, removal of More debug, and Auto Select. Mobile full device acceptance still outstanding.

## Implemented

Big Two remains the default registered game; Hong Kong Mahjong is registered when enabled in the development Activity. Tech stack: Node/TypeScript, React and Socket.IO, with in-memory state. Architecture: server-authoritative guild Lobby -> Room -> Game Runtime. The Room owns the host, seats, spectators, ready state and five-second pre-game countdown. Reconnect reservations last 60 seconds. Spectator hand sharing is per-player, opt-in and private by default. UI supports local en/zh-HK, mobile landscape, minimum desktop 1:1, shared avatars, audio controls, and baseline egg throw.

## Remaining work

1. Retest the enhanced global egg feedback on the unmerged `fix/qwen-egg-feedback` branch in real Discord, using hashed production assets for testing. Merge only after acceptance.
2. Complete the remaining Mahjong milestones and initial release acceptance.

Mahjong resides on the separate `mahjong-dev` branch. The custom engine, scoring, room and realtime integration, settings and 2.5D table are implemented. Big Two dev feature baseline `0440477` is synchronized: Auto Select, Pass/Your Turn, and removal of voice diagnostics. The shared room countdown now fades above the game icon. Mahjong uses the confirmed standard fan table, including concealed hand and independent stacking; final-discard win-only, kuikae restrictions, thirteen-orphans concealed-kong robbery and robber payment are validated. Three server dice select a physical cut (including wrap across wall sides), opening flower replacements rotate by seat and animate in server order. On 2026-12-28, 503 tests, typecheck, lint and build passed with private insufficient-fan hints. Muted loopback checks with scripted bots covered English and Chinese hints, simultaneous chow and nonblocking self-draw at 480×480, 850×400 and 1941×807. Muted headless Chrome verified the bilingual card at 480×480, 800×800, 850×400 and 1941×807 and a local capped self-draw through collection and the next deal. Earlier 1:1 and portrait-boundary browser checks passed for both games; headless Chrome verified three dice and sequential flower flights on desktop and narrow screens. Big Two flush tests explicitly cover rank before suit. Personal preference persistence and real Discord acceptance of the latest changes remain outstanding. The owner accepted the upstream MIT-labelled champion weights for integration; the adapter is now on `mahjong-dev`. The dedicated `testing-dev` worktree runs the Discord DEV server and follows `mahjong-dev`. The model files remain external and untracked with the MIT notice. No production deployment or Pi Docker test has been completed.

## Deployment and verification

Deployment after both games are accepted by the user: separate dev/prod apps, Docker, Pi4 ARM64 2GB resource test, Cloudflare, CI/CD, health/rollback/backup/reboot. For real Discord testing, run `npm run build` and serve the client with `npm run preview --workspace=client` alongside `npm run start --workspace=server`. Discord can cache development source modules for up to four hours; built hashed assets avoid stale source/CSS.

## Further reading

[ARCHITECTURE-V2.md](ARCHITECTURE-V2.md), [PRODUCT-VISION.md](PRODUCT-VISION.md), [FUTURE-FEATURES.md](FUTURE-FEATURES.md), [games/BIG-TWO.md](games/BIG-TWO.md), [AUDIO.md](AUDIO.md), [BIG-TWO-TRAINING.md](BIG-TWO-TRAINING.md).
