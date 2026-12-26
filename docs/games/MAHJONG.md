# Hong Kong Mahjong · 清章

## Scope and decisions

Four seats, 13 tiles per player, two to four seated humans. Bots fill vacant seats after Room readiness. Virtual scores only. 六獨 and 十八番 are outside this milestone.

Before the start the host can configure minimum fan (雞 / 1 / 3 / 5), cap (4 / 8 / 10 / 13 / 18 / 30 / unlimited), flowers, 1 / 2 / 4 circles, 半銃 / 全銃, 半辣上 / 全辣上, win priority and optional 包牌 (off by default). Snapshot the selection at runtime creation. Default 截糊 follows seat order from the discarder. Discuss highest fan with seat tie-break or multiple winners before enabling either. Auto-draw defaults on as an individual preference.

A discard opens one 1,500 ms window for eligible 上 / 碰 / 槓 / 食糊 responses. Skip the window when there is no eligible response. Only the next seat can 上. Exhaust the wall, including the final tile. 流局過莊. Count a circle only when the last dealer passes.

Seven pairs is a winning shape. Approved fan values include 正花 1, 無花 1, 七花糊 3, 八大花糊 8 and 搶槓 1. A completed shape alone cannot authorize a win. Outstanding details include the full fan table, stacking and minimum, seven-pair quads, special hands, flower timing and flowerless tables, one-own-draw 過水 reset, starting dealer and repeats, 包牌 liability, payment rounding and configuration defaults. Keep those decisions out of production until confirmed.

## Delivery boundaries

1. Isolated server rules and deterministic tests. Validate tile conservation, alternative decompositions, claim eligibility, deadlines, seat order and exhaustion. A lightweight bot can evaluate legal discards from only its own tiles and public counts. No training or downloaded model. See [candidate audit](../THIRD-PARTY-NOTICES.md).
2. Complete scoring and settlement against agreed examples. Test concurrent claims, robbing a kong, flower wins, restrictions, payouts and dealer rotation before enabling play.
3. Add the game registration at composition, with Mahjong rules, bot and runtime under `server/src/games/mahjong`. Use the existing application deadline, advance, viewer snapshot and disposal contract. A single runtime tracks the match across hands. Room owns seats, host and pre-game settings. Keep the existing authenticated session, guild, presence and 60-second reservation boundaries. Confirm takeover and match continuity before wiring them.
4. Extend the outer typed client/socket contracts for Mahjong with server-validated actor, game, hand and action revision. Keep platform application and domain independent of tile rules. Derive private opportunities on the server. Never send hidden hands, wall order or other seats' pending claims. Only spectators may see hands explicitly shared with them through the existing preference. Recheck on seat changes and reconnect.
5. Add the board in `client/src/games/mahjong` with shared avatars, speaking, eggs, audio, language and preferences. Verify multi-client flow, reconnect and privacy, mobile layout and bot latency before combined acceptance with Big Two. No deployment at this stage.

## First milestone verification

Run `npm test -- tests/mahjong --maxWorkers=1 --no-file-parallelism` from the project root. The internal `MahjongHand` exercises a no-flower deal, explicit draws, self-draw and discard claims, exposed kong replacement and exhaustion. An injected server-only eligibility check separates shape from scoring. The test bot prioritizes remaining visible-information waits, then connectivity, and only chooses discards. Seeded test policies claim wins and pass other calls. These are test fixtures, not final table policies. The kernel uses zero-based relative seats internally. An eventual adapter must map Room seats and authenticate the actor, reject stale hand/discard revisions, and filter observer data. No live Mahjong Game Definition is registered.
