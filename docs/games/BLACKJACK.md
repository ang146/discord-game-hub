# Blackjack (21)

## Agreed v1 rules

- Virtual signed points only; no cash, redemption, bankroll restriction, or player bots. Six player seats, one seat per user. Dealer is deterministic according to the rules below. All occupied seats must Ready before the Room starts; active betting rounds admit new seated players only before bets lock.
- All users can see all dealt player cards. Only the dealer upcard is public until the dealer reveal or natural Blackjack settlement. The shoe and dealer hole card are strictly server-only.
- Six standard decks, shuffled using server cryptographic randomness. Reshuffle between rounds when fewer than 156 cards remain. Initial dealing alternates occupied wagering seats in ascending seat order and dealer; one card each, then a second card each. Non-betting seats sit out the round.
- Chips are UI denominations of 100 / 200 / 500 / 1,000 / 5,000. Each 100 chips of net win/loss equals one shared point. Each click adds the selected chip. Undo, Clear and wager Double are supported before closing; the total initial wager must not exceed 50,000. First positive wager starts one eight-second timer; later edits do not extend it. If every wager is cleared, cancel the timer and allow the next positive wager to start another one. No debit on placing a bet.
- US hole-card rules: dealer natural Blackjack (two-card 21) is settled before players can Double/Split. Natural Blackjack pays net 3:2, ordinary wins net 1:1, equal totals push, dealer natural vs player natural pushes. Bust loses regardless of dealer result. Split 21 is not natural Blackjack. Dealer hits below 17 (including soft 16), stands on every 17 including soft 17. If all players bust or have natural Blackjack, no further dealer cards are needed.
- Hit, Stand, Double and Split only. Double on exactly two cards, including a split hand except split Aces; it adds an equal wager, draws exactly one card and Stands (or busts). Equal-point pairs may Split including J/K; only one split, no re-split. The second split hand receives its second card after the first completes. Split Aces receive one card each and cannot Hit/Double. Double/Split may increase the exposure beyond the initial 50,000 limit. No Insurance/Surrender/side bets in v1.
- 15 seconds per decision; every new offer has a fresh deadline and token. An expired offer automatically Stands. Explicit departure/presence loss may force Stand for all unsettled hands; a locked wager retains the original user identity and must still settle. Pre-lock departure cancels that user's wager. If all betting participants depart after locking, complete the round synchronously before disposing the runtime.

## Engine and adapter contract

The pure server-only `BlackjackEngine` handles wager history, deadlines, card values, deal order, legal actions, settlement, and public snapshots independently of Room membership. The Room owns seats/readiness; the real-time adapter validates authenticated current occupants and only lets members join/move seats when `canChangeSeats()` permits it. The adapter passes trusted seat/user to the engine; neither a client nor the engine may change Room membership directly.

- `bet()` updates the current wager; `tick()` closes bets or auto-Stands an expired offer. Incoming bet/action messages cannot exploit a late timer; the deadline is rechecked before mutation.
- `deal()` consumes the locked wagers and deals initial cards. `act()` requires the current seat, authenticated identity, legal action and exact turn token. `stepDealer()` draws one card per step or settles. The runtime adapter owns animation scheduling during dealing, dealer reveal, collection and intermission.
- `depart()` cancels pre-lock wagers or marks a locked bettor as forced Stand, retaining settlement identity. `nextRound()` must be called only after the settlement is consumed. Stable per-engine round IDs and decimal-string net points form the persistence boundary; consuming the settlement idempotently is the separate shared-points task.
- `snapshot()` contains only public state and detached copies. Dealer's hidden card and the remaining shoe never appear in its result.
- Tests inject a clock and server-side deterministic shoe so deals, action races, split/departure order and exact payouts are reproducible.

## Separate milestones

The Blackjack Room adapter is implemented separately from the engine. The registration uses six seats, minHumanPlayers=1, no Bot fill, and existing all-seated Ready/countdown. A dynamic-seat capability exposes active betting only; direct moves/spectating cancel the old seat's pre-lock wager. AUTO_SEAT joins during any other phase become spectators. Disconnect preserves the Room seat during the normal grace window and the 15-second action deadline auto-Stands; explicit leave marks all locked hands for Stand. Empty tables return to waiting only when no locked settlement remains.

The server snapshots a 700ms initial dealing phase, then timed player decisions; dealer reveal and each additional draw use 650ms steps. Accepted settlement holds three seconds before the next betting phase. Runtime starts the optional shared score round with the original locked bettor IDs before dealing (including instant dealer natural); it submits the net deltas with the same runtime ID/round number. Failed storage blocks dealing or the next round, hides an uncommitted result, and retries on the server deadline. If the final occupant leaves, the runtime completes all departed hands and dealer synchronously; failed submission keeps a detached, undiscoverable runtime alive until a durable attempt succeeds. Graceful shutdown attempts to settle locked rounds, rather than cancelling them. Crash recovery of in-flight game state remains outside this in-memory runtime.

The authenticated Activity server registers Blackjack alongside Big Two and Mahjong. The client wrapper sends `BLACKJACK_ACTION` with `roomId`, `runtimeId`, `roundId` and the bet or turn request. The server supplies identity and seat. Snapshots identify `gameId` as `blackjack` and carry the runtime ID, round ID and round number.

The live table uses `sessionScores`, a map of user IDs to signed integer chip-unit strings. Session and settlement changes are displayed in shared points (100 chip units = 1 point; natural Blackjack on 100 chips = +1.5). It starts at zero per runtime and adds each settled net once after the shared score commit. A departing bettor remains visible through their hand. Rejoining the same runtime restores the user's total even at another seat. Waiting and Lobby use permanent account points.

## Activity table

The host can switch games from the waiting table header. Ready and Spectate are below the felt. Settings includes the spectator list and shared score visibility preference. A waiting badge shows a permanent total only when the server includes it for this viewer. Active badges show cumulative session points and each settled hand shows its own signed change.

The same table stays mounted through countdown, betting, play and settlement. Select a chip and tap your betting zone once per chip. The Activity sends taps in order, one at a time, and discards pending taps when betting closes or the seat, round or connection changes. Server snapshots take precedence over late acknowledgements. The pulsing plus in a vacant zone requests that exact seat, including a move from another seat. Clear a positive wager before moving or spectating because the server cancels bets on departure.

Each zone shows the combined stake across split and doubled hands through settlement. One chip displays the actual wager, using the appearance of the highest denomination at or below it. Seat layout from left to right is 5, 3, 1, 2, 4, 6. The personal result shows gross chips returned (stake plus signed chip change across all hands) separately from the signed net in shared points. A push returns the stake and a loss returns zero.

Run `node tests/blackjack/checkTable.cjs --activity` for the muted offline Activity flow. Native Discord DEV acceptance remains pending. One player controlling several seats is deferred to the future backlog.
