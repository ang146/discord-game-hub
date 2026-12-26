# Current state

## Verified baseline

Date 2026-12-26. Dev feature baseline `91ea3f3`. 329 tests passing. Commands `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build` passed. Real Discord features accepted: core multiplayer, speaking green ring, Pass/Your Turn, and removal of More debug. Mobile full device acceptance still outstanding.

## Implemented

Big Two is the only registered game. Tech stack: Node/TypeScript, React and Socket.IO, with in-memory state. Architecture: server-authoritative guild Lobby -> Room -> Game Runtime. The Room owns the host, seats, spectators, ready state and five-second pre-game countdown. Reconnect reservations last 60 seconds. Spectator hand sharing is per-player, opt-in and private by default. UI supports local en/zh-HK, mobile landscape, minimum desktop 4:3, shared avatars, audio controls, and baseline egg throw.

## Remaining work

1. Retest the enhanced global egg feedback on the unmerged `fix/qwen-egg-feedback` branch in real Discord, using hashed production assets for testing. Merge only after acceptance.
2. Implement Auto Select (select the smallest legal move without submitting it).
3. Complete the remaining Mahjong milestones and initial release acceptance.

Mahjong resides on the separate `mahjong-dev` branch `6b20695` with internal core only (351 tests); scoring next. Own engine; licensing inquiry on pretrained model outstanding. `docs/games/MAHJONG.md` exists on mahjong-dev and is not yet part of dev. No production deployment or Pi Docker test has been completed.

## Deployment and verification

Deployment after both games are accepted by the user: separate dev/prod apps, Docker, Pi4 ARM64 2GB resource test, Cloudflare, CI/CD, health/rollback/backup/reboot. For real Discord testing, run `npm run build` and serve the client with `npm run preview --workspace=client` alongside `npm run start --workspace=server`. Discord can cache development source modules for up to four hours; built hashed assets avoid stale source/CSS.

## Further reading

[ARCHITECTURE-V2.md](ARCHITECTURE-V2.md), [PRODUCT-VISION.md](PRODUCT-VISION.md), [FUTURE-FEATURES.md](FUTURE-FEATURES.md), [games/BIG-TWO.md](games/BIG-TWO.md), [AUDIO.md](AUDIO.md), [BIG-TWO-TRAINING.md](BIG-TWO-TRAINING.md).
