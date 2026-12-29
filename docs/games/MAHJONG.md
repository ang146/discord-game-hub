# Hong Kong Mahjong · 清章

## Scope and decisions

Four seats, 13 tiles per player, two to four seated humans. Bots fill vacant seats after Room readiness. Virtual scores only. 六獨 and 十八番 are outside this milestone.

Before the start the host can configure minimum fan (0 / 1 / 3 / 5), cap (8 / 13 / 18 / unlimited), flowers, 1 / 2 / 4 circles, half/full discard and half/full ladder. The default is one circle, minimum zero, cap thirteen, flowers on, half ladder and full discard. Win priority follows seat order; no special hand liability. Auto-draw defaults on as an individual preference.

Claim priority is win > pung / kong (same priority) > chow; response order does not determine the winner. A discard opens one six-second window for eligible 上 / 碰 / 槓 / 食糊 responses. Skip the window when there is no eligible response. Only the next seat can 上. Exhaust the wall, including the final tile. The final discard permits only a winning claim; otherwise the hand is drawn. 流局過莊. Count a circle only when the last dealer passes.

Seven distinct pairs earn 4 fan including concealed hand. The dealer repeats on a win. Robbing a kong charges the declarer all three self-draw shares. At seven flowers the player can choose 3 fan or continue replacing, eight flowers win immediately for 8. Starting dealer is an explicit server input. Optional special hand liability (包牌) is not implemented.

## Phase 02 · Server scoring

`evaluateWin` takes the winner's concealed tiles **before** the winning tile, declared sets and server facts. Validate physical multiplicities across the hand. Score each legal decomposition separately. Keep the strongest single result. Even 天糊 requires a winning shape. A chicken hand qualifies only at minimum zero. Compare intrinsic fan with the minimum, then apply the cap to payable fan. No point transfers occur here.

The room uses the confirmed standard fan table below. The historical research profile remains available only for deterministic comparison fixtures. Ordinary awards stack when independent; fixed hands select only the highest qualifying fixed award. The server verifies heavenly / earthly / human win timing; a discard nine-gates win requires the genuine nine-sided wait. A self-draw nine-gates win requires the correct final shape.

Reference: [Hong Kong Mahjong scoring guide](https://www.mahjonggame.hk/zh-hk/learn/hk-mahjong/scoring), approved 2026-12-27. Gameplay comparisons use [HKMA](https://www.hkmahjong.org/rules) and [CityU competition rules](https://files.cityusu.hk/files/events/mj2023_rules.pdf).

## Phase 03 · Flowers

The local Mahjong trial rolls three server dice, counts wall sides from the dealer (dealer is one), and cuts after the dice total in stacks counted from that side’s right end. The server deals three groups of four per seat, then one per seat and one extra for the dealer. The dealer starts with 14 tiles after flower replacements. Legacy deterministic fixtures can still use their original 13-tile opening. A flowerless wall has 136 tiles and supplies no flower bonus. With 144 tiles, the dealer replaces first, then each following seat in order. Each seat replaces its initial deficit in the current dealer-to-North pass; any newly received flower is replenished on the next pass. A declined seven-flower offer resumes the exact replacement cursor. Flowers are exposed separately and every replacement comes from the tail, including a replacement that itself reveals a flower. A normal draw starts at the front. An empty wall during replacement ends the hand without a discard.

Seat wind rotates relative to the dealer independently of circle wind. Each matching flower adds one. Zero flowers on a flower-enabled table adds one. The standard room awards two fan per complete group including the matching flower; alternate group values are internal fixtures.

Seven distinct flowers pause dealing or drawing for the owner alone to choose a fixed 3 fan win or continue from the same replacement. The server must explicitly select whether seven bypasses a 5 fan minimum. Eight distinct flowers win immediately for a fixed 8, including when dealt together. Neither special shape requires four sets and a pair or adds ordinary bonuses. Apply the room cap after determining the fixed award. The room defaults allow seven-flower wins below the minimum and fix complete groups at two fan.

## Phase 04 · Kongs and robbery

A kong requires at least one physical tile left for replacement. A discard claim uses the existing exposed kong path. After drawing, the actor may declare four concealed copies or add a held fourth tile to their own exposed pung. No declaration immediately after a chow or pung. Once a concealed kong is declared, all viewers see its four faces. The concealed flag is retained for scoring. Only a qualifying thirteen-orphans hand can rob a concealed kong; the ordinary added-kong robbery rules also apply.

An added kong leaves the fourth tile in hand and the pung intact during the six-second win-only response window. The server tests each opponent with 搶槓 +1 and the minimum. Skip waiting if nobody qualifies and no human has a below-minimum robbery hint. After all replies or expiry, resolve by seat order from the declarer. A winner takes the fourth tile separately from the river. Otherwise upgrade once, retain the original pung source and draw from the tail.

All kong types share the same replacement path. An uninterrupted second kong draws with the consecutive bonus. A flower interrupts that context and resumes normal flower replacement. The hand kernel supplies the scoring callback with source, final tile, seat wind and flowers. Network revision checks remain a separate milestone.

## Phase 05 · 過水

Declining an actual server-authorized win on a discard or added kong starts a restriction for that seat. Passing, choosing a lower call and timing out count. A shape below minimum, a rejected response or a win claim losing on priority does not itself count. Evaluate only the offers and valid replies when the window resolves. Pending decisions and restrictions stay private.

One cycle ends on that seat's next successful playable draw, including a kong replacement. A flower and its replacement chain count as **one** draw, completed on receiving the non-flower tile. A chow, pung, skipped turn, another seat's draw or change of discarder cannot reset it. Self-draw and special flower wins use separate checks.

The server must select the scope before registration. The proposed `sameTile` blocks only tile types passed this cycle. `allDiscards` blocks all external wins, including robbery. Both leave lower calls available. Omission retains unrestricted behaviour for earlier isolated fixtures only. No live default selected.

## Phase 06a · Virtual points

The scorer checks minimum fan before the cap. Use the resulting payable fan for one base unit. 全辣上 doubles each fan starting at 1 for 雞. 半辣上 follows the same ladder through 4 fan, then doubles every two fan with the intervening value halfway between. From 4 through 10 this gives 16, 24, 32, 48, 64, 96, 128. These are base units, not the amount collected. Compare the [HK payout table](https://www.mahjonggame.hk/zh-hk/learn/hk-mahjong/payout-calculator) and [local scoring examples](https://hkmahjong.cc/zh-hk/scoring/). Use exact integer arithmetic without rounding.

Half discard charges the discarder two units and the other losers one each. Full discard charges the discarder four. On robbery the declarer pays six units alone, covering all three self-draw shares. Each loser pays two on self-draw, including flower wins. An exhaustive draw transfers nothing. Only virtual points are recorded. Special hand liability (包牌) is excluded.

## Phase 06b · Server match

`MahjongMatch` copies the starting dealer, 1 / 2 / 4 circles, scoring, payment, flowers and passed-win settings at creation. Start each hand explicitly and use the completed hand instance to settle once. Foreign, unfinished and previously settled hands cannot change scores. Only the selected winner's server score counts. The hand kernel recognizes heavenly win from the dealer opening draw, earthly win on the dealer first discard, and human win from a nondealer first draw before any calls.

The initial seat is the reference for each circle. The dealer repeats on their own win. All other wins and exhausted draws pass the deal. On the last dealer's pass, advance the circle wind or finish the match. Point changes and running totals are server-only integers (`bigint`). The test transport encodes totals and deltas as decimal strings. No persistence, liability, automatic restart or lobby registration.

## Phase 08a · Internal Room adapter

Only tests compose `mahjongTestRegistration`. It requires four seated humans and an explicit complete configuration. The registration opts into requiring settings before ready. Host updates use the existing validator. Registrations with defaults retain their existing behaviour. The runtime copies settings at creation and reads authoritative seats from Room. No bot, production registration, socket event or UI.

Each command carries runtime ID, hand number, revision and action. The server supplies identity and time. Partial claim replies keep the window revision stable so other seats can still reply. The kernel rejects duplicate replies. Only the owner receives their private draw and claim options. See phase 09 for separate spectator sharing. Public results omit concealed decompositions and expose virtual totals and deltas as decimal strings.

Test fixtures inject the shuffle and result interval. Application deadlines resolve claims, advance to the next hand and return the Room to waiting after the interval. Seats remain locked between hands. Losing a seated member ends this four-human fixture, while a temporary disconnect retains the seat. This does not decide production takeover, interval, auto-draw or final result UX. Phase 07 bot work remains deferred.

## Phase 09 · Authenticated test transport

Only the loopback test opts into the Mahjong socket handler and four-human registration. Production still registers Big Two alone. The dedicated client and shared contract use `v2:mahjong:action`. The event determines game ID. The authenticated connection determines guild and actor. Exact request fields are room ID, runtime ID, hand number, revision and action. The server checks current membership, turn and legal options. A pending claim accepts one reply per eligible seat without exposing the choice to others.

Spectator sharing defaults off. At each projection the runtime checks the current spectator role and each current seat owner's platform preference. Only consenting concealed hands appear in the separate shared list, never private options, undeclared tile identities, wall order or claim replies. Sharing ends at settlement. Revocation refreshes connected viewers. A reconnect receives the current projection.

The existing guild-scoped 60-second reservation starts after the last connection closes. Reconnecting preserves the seat, hand and current turn. Live claim deadlines continue. Explicit seated leave or expiry ends this internal four-human runtime. This four-human fixture predates the mixed human and Bot sessions covered in the current acceptance record.

## Phase 10 · Read-only table

The internal Mahjong variant of `V2RoomView` renders typed snapshots with the existing Room header, voice and egg-aware avatars and spectator controls. Seat positions rotate around the viewer. A spectator sees only server-projected hands. A declared concealed kong shows all four faces. Discards preserve each seat's order. The centre shows wall count and public state, with a scorecard for wins and a drawn-hand indicator for wall exhaustion.

The table uses the available landscape viewport from 1:1 and 480 × 280. Smaller or narrower views show guidance without changing game state. At every supported size, each side seat shows its avatar, name, status and wind above its rack. During play all four seat badges include the server-provided cumulative score beside the hand count; compact views shorten unit labels. Settlement continues to show the hand's point delta. Wider views use the extra space for larger hands, melds and flowers. The opposite player's avatar and concealed rack sit higher to reserve a larger exposed-tile lane above the physical wall; the top meld and flower tiles adapt to the number of groups and available viewport height. The lower wooden corners extend beyond the viewport. The side racks follow the rim while revealed faces and the separate meld and flower rows stay upright. Each discard grid fits at least 36 tiles before scrolling, using one fixed tile size calculated from the four available grid areas rather than the number of discarded tiles. Side wall rows are vertical to free horizontal space; side concealed racks continue to follow the table rim. The action panel is anchored to the local concealed rack's upper-right edge, above the local exposed tiles. Tall prompts can temporarily cover the board. Longer claim lists use two columns and scroll when needed. See [Current state](../CURRENT-STATE.md) for the scope of native Discord acceptance.

## Delivery boundaries

1. Isolated server rules and deterministic tests. Validate tile conservation, alternative decompositions, claim eligibility, deadlines, seat order and exhaustion. A lightweight bot can evaluate legal discards from only its own tiles and public counts. No training or downloaded model. See [candidate audit](../THIRD-PARTY-NOTICES.md).
2. Complete scoring and settlement against agreed examples. Test concurrent claims, robbing a kong, flower wins, restrictions, payouts and dealer rotation before enabling play.
3. Add the game registration at composition, with Mahjong rules, bot and runtime under `server/src/games/mahjong`. Use the existing application deadline, advance, viewer snapshot and disposal contract. A single runtime tracks the match across hands. Room owns seats, host and pre-game settings. Keep the existing authenticated session, guild, presence and 60-second reservation boundaries. Confirm takeover and match continuity before wiring them.
4. Extend the outer typed client/socket contracts for Mahjong with server-validated actor, game, hand and action revision. Keep platform application and domain independent of tile rules. Derive private opportunities on the server. Never send hidden hands, wall order or other seats' pending claims. Only spectators may see hands explicitly shared with them through the existing preference. Recheck on seat changes and reconnect.
5. Add the board in `client/src/games/mahjong` with shared avatars, speaking, eggs, audio, language and preferences. Verify multi-client flow, reconnect and privacy, mobile layout and bot latency before combined acceptance with Big Two. No deployment at this stage.

## First milestone verification

Run `npm test -- tests/mahjong --maxWorkers=1 --no-file-parallelism` from the project root. The internal `MahjongHand` exercises flowered and flowerless deals, explicit draws, self-draw and discard claims, exposed kong replacement and exhaustion. An injected server-only eligibility check separates shape from scoring. The test bot prioritizes remaining visible-information waits, then connectivity, and only chooses discards. Seeded test policies claim wins and pass other calls. These are test fixtures, not final table policies. The kernel uses zero-based relative seats internally. An eventual adapter must map Room seats and authenticate the actor, reject stale hand/discard revisions, and filter observer data. No live Mahjong Game Definition is registered.

## Implementation queue and integration workflow

The Mahjong milestone was developed on `mahjong-dev` and accepted and merged into local `dev` on 2026-12-29 (HKT). New gameplay tasks branch from latest `dev`, test, commit and merge locally with `git merge --no-ff`. Do not push or deploy without approval. Historical branches and the preserved partial phase-two worktree remain for reference.

| Order | Task / proposed branch | Done when |
|---|---|---|
| 01 | `feat/mahjong-engine` | Core four-player, no-flower hand, tiles, discard/claims, base bot, deterministic tests. Completed 7f7c828; integrated in mahjong-dev 4324da2. |
| 02 | `feat/mahjong-scoring-rules` | Internal evaluator and decomposition tests implemented. See scoring profiles and open decisions above. No live registration. |
| 03 | `feat/mahjong-flowers` | Verified internally for both wall sizes, serial replacements, seven/eight flower wins and tile conservation. See phase 03 above. |
| 04 | `feat/mahjong-kong-and-robbing` | Verified internally for all three kong types, robbery, replacement context and privacy. |
| 05 | `feat/mahjong-passed-win` | One own draw cycle implemented and tested for both scopes. Scope selection pending. |
| 06 | `feat/mahjong-payout` and `feat/mahjong-match-settlement` | Internal payout and match progression. See phases 06a and 06b above. |
| 07 | `feat/mahjong-bot` | Bot takes legal actions, evaluates own hand/public information only; discard, calls, win policy, full-match simulation and latency evidence. No unlicensed model weights. |
| 08a | Internal Room runtime | Four-human test registration and application-boundary tests. No production composition. |
| 08b | `feat/mahjong-room-runtime` | Register game in modular platform after core ready, game definition, host pregame rule selection, bots fill seats, match/hand lifecycle; test runtime and room boundaries. |
| 09 | `feat/mahjong-realtime-privacy` | Internal authenticated socket route, reconnect and per-recipient privacy verified on loopback. No production enablement. |
| 10 | `feat/mahjong-table-ui` | Render four-player board, hand, wall counts, discarded tiles, melds, flowers; desktop/mobile landscape readable. Shared platform avatar and controls retained. |
| 11a | `feat/mahjong-table-actions` | Internal table sends only private server offers with hand and revision. Claim countdown follows server time. The server advances hands automatically. |
| 11b | `feat/mahjong-room-settings` | Internal host config in More, locked after start. Auto-draw defaults on, stored per user on this device. Only a private draw offer can trigger it. |
| 11c–d | Table locale and audio | HK and English controls, labels and settings. Shared platform music and effects only. Consecutive table updates trigger discard, private turn, win and next-deal cues. |
| 11 | `feat/mahjong-actions-and-settings` | Draw/discard/chow/pung/kong/win/pass choices and 5s indicators; personal auto/manual draw, locale, audio/voice/global interaction reuse, config and result views. Split if needed into separately reviewable branches. |
| 12 | `test/mahjong-acceptance` | Test authentic Discord sessions (2-3 humans + bots, reconnect, spectator privacy, scoring and match completion), mobile layout, bot latency and Big Two regression; surface remaining issues and acceptance. |

Before starting each task, state inputs, scope, dependencies, unresolved decisions, and concrete acceptance criteria. A later task can proceed only when preceding dependencies are verified. Prefer read-only planning first; preserve existing code/architecture and avoid speculative abstractions. The provisional fan research is in the prior development worktree's ignored report `codex-reports/035-MAHJONG-SCORING-RESEARCH.md`; copy the agreed decisions into permanent rules documentation as confirmed instead of duplicating the source rulebook.

## Confirmed house room rules (local room UX branch, 2026-12-27)

Waiting room starts with 1 circle, minimum 0 (chicken), cap 13, flowers on, half ladder and full discard payment. Host room settings offer only circles 1/2/4, minimum 0/1/3/5, cap 8/13/18/unlimited, flowers yes/no, half/full ladder and discard payment. First dealer is randomly assigned by the server at each match, not a room option. Same-tile passed-win restriction, seven distinct pairs (a quad is not two pairs), house scoring and full flower set are fixed. Seven flowers may win for 3 fan; eight for 8. Settings and game switches are waiting-room host-only, reset readiness, and never alter an active match. Personal automatic draw defaults to on and is independent of room settings.

| Fan | Confirmed awards |
|---|---|
| 1 | 平糊、門前清、自摸、三元牌／門風／圈風刻槓、搶槓、槓上自摸、河底撈魚、海底撈月、無花、正花 |
| 2 | 一台花 |
| 3 | 對對糊、混一色、七花糊 |
| 4 | 花么九、七對子 |
| 5 | 小三元 |
| 6 | 小四喜 |
| 7 | 清一色 |
| 8 | 大三元、坎坎糊、槓上槓自摸、八大花糊 |
| 10 (fixed) | 字一色、清么九、九子連環 |
| 13 (fixed) | 天糊、地糊、人糊、大四喜、十八羅漢、十三么 |

Seven/eight-flower wins are also fixed. A complete flower set includes its matching flower; small/great dragons include their dragon sets. Small winds includes half flush, not independent wind and all-pungs bonuses. Mixed terminals includes all pungs. Four concealed pungs excludes all pungs and concealed hand. If both qualify, four concealed pungs contributes 8 and mixed terminals contributes its remaining independent 1 (9 total) before other independent awards. Seven distinct pairs includes concealed hand, but self-draw is separate. Ordinary kong draw is one fan plus self draw; double kong draw is eight including self draw. All declared kongs break concealed hand. Fixed awards override ordinary ones. The cap limits payable fan rather than intrinsic fan. Special liability (包牌) and other custom patterns are excluded. Kuikae (食換) disallows the same tile after pung or any tile completing the consumed sequence after chow on the immediate discard.

### Hand order
The viewer's concealed hand is automatically sorted characters, bamboo, dots, honours (East, South, West, North, red, green, white), ascending inside each suit. A genuine draw, including the dealer's first draw and a flower/kong replacement, appears at the far right with a gap until discard. The server exposes only the authenticated viewer's drawn index in the concealed-hand snapshot, preserving duplicate tile identity and reconnect. A chow/pung claim does not falsely mark a draw. The underlying tile order and canonical legal actions remain unchanged.

Legal claims, including kong robbery, have a six-second response window. Resolve immediately once all eligible seats answer. Only seats with a pending legal response receive the claim deadline.

When a complete shape falls below the room minimum, its owner sees a grey disabled Win or Self-draw with the tile, intrinsic fan and required fan. After the real score check fails, the server checks the same facts at minimum zero for this private hint. Passed-win restrictions, concealed-kong robbery eligibility and separate flower awards still apply. The hint is never a legal win, bot offer or passed win; its owner may dismiss it using Pass.

If only hints exist, the server continues after four seconds or once all hinted seats dismiss them. A simultaneous legal call keeps the normal window and priority, and a hint-only pass cannot close another seat's valid offer. Hints clear when the player answers or the window closes. A self-draw hint fades after four seconds or can be dismissed locally while discard stays available indefinitely. Sync and reconnect preserve the original expiry. The action panel uses a thin progress bar shrinking from right to left and changing yellow to orange to red based on the server deadline and private 4/6-second duration.

After every settled hand (discard win, self-draw, robbed kong, flower win or exhausted wall), all four seats reveal their concealed tiles, full declared melds (including concealed kongs) and flowers to all players and spectators. The claimed winning tile is shown once in the winning hand; a self-draw is not added twice. Live-hand privacy remains unchanged. The reveal clears when the next hand starts.

During a win reveal, the centre scorecard shows the winner, win method, concealed tiles, separated winning tile, declared sets and flowers. Flower wins have no separate winning tile. Everyone receives the same settlement awards (name and fan), intrinsic fan, payable fan and signed seat deltas. The card lists each award, shows both totals when capped and uses the winner’s delta for points earned. Zero fan is shown as 雞糊. The scoring decomposition stays on the server. Collection clears the card and confetti while keeping all four hands for the existing animation. A drawn hand has no winner card. After the configured number of circles finishes, the final hand's normal settlement interval is followed by a fifteen-second final standings panel. All four seats are ranked by exact cumulative scores (equal totals use seat order), with rank, avatar, name and signed score. The room returns to waiting when every seated human has voted Skip, or at the fifteen-second deadline; bots and spectators do not vote.

Lobby and in-room personal preferences use one Settings / 設定 dialog, separate from host Room settings. Click outside a dialog to dismiss it without committing staged room settings; immediate personal preferences retain their normal behavior.

### Local perspective table and physical opening

Resolved chow, pung, kong (including concealed and added kongs), and win actions display a localized 1.8-second speech bubble beside the acting player badge. A seated viewer never sees their own callout; spectators can see public callouts for all seats. The client derives the callout from consecutive authoritative public snapshots, without changing server rules or showing private/pending replies. No spoken audio is added. A newly observed discard has a subtle double-beat scale animation on its own tile, without changing river layout. It stops if that tile is claimed, a hand settles or the next discard takes its place; reduced-motion users retain the existing static gold outline.

The landscape table reserves the felt for seat-specific discards and the four two-high wall rows. The local rack stays upright and the footer shows hand number, prevailing wind and the local seat wind. During the 3.4-second opening, clients roll the dice visually, show the authoritative result and cut, then animate tiles from their physical stacks. The dealer’s last packet takes offsets 48 and 52 together. Other seats take offsets 49, 50 and 51. Reconnect resumes from the server deadline. The runtime withholds concealed tile faces and actions until that deadline. It rejects commands using the opening revision after play begins. Wall snapshots contain only dice, cut position and public tile counts. Live draws remove from the front and flower or kong replacements remove from the tail.

### Authenticated Discord Activity DEV
Normal startup advertises both Big Two and Hong Kong Mahjong without a feature flag. Run `npm run dev` for a genuine authenticated Discord Activity development session. This uses Discord OAuth/server-issued sessions and the platform socket adapter. The bundled champion automatically fills vacant seats; Mahjong can start with one to four humans. See [MAHJONG-BOT.md](MAHJONG-BOT.md) for the local-only fixture and model configuration.

### Branch workflow
Branch each independent gameplay task from `dev`, test, commit, and merge it back into `dev` before starting the next task. Prefer a local `git merge --no-ff <feature-branch>` to retain the task boundary. The pretrained Bot adapter and loopback test fixture are part of `dev`. For Discord acceptance testing, fast-forward the `testing-dev` worktree to the latest `dev` (`git merge --ff-only dev`) before building and starting the server. Historical feature refs are retained for provenance. The pinned champion runtime and model weights are bundled with the upstream MIT notice. Publication and production deployment require separate release approval.


### Physical draw direction
The gameplay turn order remains +1 (counterclockwise). The physical wall uses clockwise canonical side index (4-seat)%4. Dice select logical seat (dealer+sum-1)%4 and the break starts after counting sum two-tile stacks clockwise from that owner's right edge. The Wall's rotated front advances clockwise and replacements consume the opposite tail; both 136/144 tile sizes preserve ownership and count. The renderer shares canonical stack index geometry, reversing bottom and left DOM order only for viewer-relative orientation. The same canonical geometry locates each flight origin.

When a physical table continues to another hand, the server keeps the settled hand through a 650 ms collection phase. Clients fade and shrink the previous tiles using the shared deadline. The next wall and dice appear only after collection finishes. Reduced-motion mode hides the previous tiles at collection start.

## Shared account score
Each completed hand's actual server settlement delta is applied one-to-one to each human participant's persistent shared virtual account score. The store uses exact integer hundredths of a point, and displays decimal points; 100 Blackjack chips equal one shared point. Existing room totals and rankings, fan, ladder and payment rules stay unchanged. Bots have no persistent score. The existing fixed-roster cancellation of unfinished hands is unchanged.
