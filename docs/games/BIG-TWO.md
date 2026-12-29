# Big Two

## Rules

Big Two is a four-seat card game supporting 1–4 human players; vacant seats are filled by bots once all seated humans are ready and the room countdown (5s) expires. The deck contains 52 cards ranked 3 to 2, with suit hierarchy: diamonds < clubs < hearts < spades. Each seat receives 13 cards.

Legal hand groups include singletons, pairs, triples, and five-card combinations ordered by strength: straight < flush < full house < four-of-a-kind (with kicker) < straight flush. Groups of equal size must beat the previous play; any stronger five-card group beats a lower one. Straights A-2-3-4-5 and 2-3-4-5-6 are allowed, but sequences containing K-A-2 together are banned. Exact comparison logic resides in `shared/games/big-two/cardLogic.ts`.

On a fresh game or roster-reset deal, the first play must contain the 3 of diamonds. Players cannot pass on the first play or free lead; however, three consecutive passes grant the previous player a free lead. Before publishing any deal, reshuffle and redeal all four hands if any seat (including bots) holds no Ace, no 2 and at most two Jacks/Queens/Kings in total (雙公無煙Dee).

## Round flow and scoring

Server-authoritative phases are `PLAYING` → `WINNING_PLAY` (show the winning cards for three seconds; no next-round actions) → `POST_ROUND`. The winner gains the sum of losers' remaining cards; each loser loses their own remaining count. Scores are cumulative per roster; a roster change resets them. The winner leads the next round unless the roster changes. The next-round intermission is 15 seconds from settlement, and its remaining time is capped at five seconds once all seated humans are ready.

## Bot levels

Bot difficulty levels: Easy (default) plays the smallest legal move except when winning; Normal plans combos using public history; Hard samples up to 96 worlds; Professional uses the [XavionM four-seat pretrained MIT checkpoint](../BIG-TWO-TRAINING.md#professional-inference) scored in Node against legal moves and own hand/public info, without accessing opponent secret hands or training during play.

## Table UI and privacy

Client features include rank/suit toggles, off-turn preselection, a separate double-size heartbeat for "Your turn," and reduced-motion support. Actions appear left (Play), right (Pass); the Hong Kong Chinese action label is 「跳過」; the table badge remains "Pass". Shared spectator mode is opt-in (default off); authorized spectators may choose hands; sharing stops at round end, revocation, a viewer taking a seat or bot takeover. Only currently connected spectators receive authorized shared hands. Temporary reconnection allows 60s before bot takeover; if the last seated human leaves, runtime ends.

## Code and verification

Key paths: `shared/games/big-two/cardLogic.ts`, `server/src/games/big-two/{rules,runtime,bot}`, `client/src/games/big-two/`, and `tests/big-two/`. Run verification via `npm test -- tests/big-two tests/platform/v2RoomView.test.tsx tests/platform/v2Live.test.ts` and root `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build`. Auto Select (自動揀牌) appears only on the seated player's turn, before Play and Pass. It selects the weakest legal combination beating the previous play; on a free lead it chooses the weakest legal single, respecting the required opening card. It is disabled when busy or no legal play exists. Selection remains editable and never submits a play automatically. Tests cover all supported play sizes, deterministic ties, 50 seeded hand comparisons, and no-move/opening cases. Shared enhanced egg feedback was accepted in native Discord on 2026-12-28; see current-state documentation. See [training](../BIG-TWO-TRAINING.md), [architecture](../ARCHITECTURE-V2.md), and the [remaining backlog](../FUTURE-FEATURES.md).

## Shared account score
Room/round scoring and rankings are unchanged. The persistent virtual account score deducts 100 points per remaining card from each losing human, regardless of opponent. A winning human receives 100 points per card from a human opponent or 20 / 40 / 70 / 100 per card from an Easy / Normal / Hard / Professional bot opponent, calculated separately per losing seat. A human's original losing hand remains their responsibility after explicit leave or expired reconnect grace; a replacement bot win never credits the absent account. A temporary disconnect retains its original controller during the existing grace period. Bot account balances are never stored. An abandoned, unfinished round has no settlement.
