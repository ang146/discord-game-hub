# Blackjack (21)

## Agreed v1 rules

- Virtual signed points only; no cash, redemption, bankroll restriction, or player bots. Six player seats, one seat per user. Dealer is deterministic according to the rules below. All occupied seats must Ready before the Room starts; active betting rounds admit new seated players only before bets lock.
- All users can see all dealt player cards. Only the dealer upcard is public until the dealer reveal or natural Blackjack settlement. The shoe and dealer hole card are strictly server-only.
- Six standard decks, shuffled using server cryptographic randomness. Reshuffle between rounds when fewer than 156 cards remain. Initial dealing alternates occupied wagering seats in ascending seat order and dealer; one card each, then a second card each. Non-betting seats sit out the round.
- Chips are UI denominations of 100 / 200 / 500 / 1,000 / 5,000 points. Each click adds the selected chip. Undo, Clear and wager Double are supported before closing; the total initial wager must not exceed 50,000. First positive wager starts one eight-second timer; later edits do not extend it. If every wager is cleared, cancel the timer and allow the next positive wager to start another one. No debit on placing a bet.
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

Room/runtime integration, waiting/active table UI (including scrollable virtual chips, per-seat target, clear/undo/double), shared persistent platform points and native Discord DEV acceptance follow the pure rules milestone. One player controlling several seats is deferred to the future backlog.
