# Roadmap

The goal is a growing collection of multiplayer tabletop games inside Discord, built on a shared lobby and room experience. This is a direction of travel, not a promise of dates, game releases or public availability.

## Established milestones

- [x] Shared server-authoritative lobby, rooms, seating, spectators, host controls and reconnect handling.
- [x] Big Two (鋤大Dee) and Hong Kong Mahjong released in the first production version.
- [x] Separate DEV and PROD Discord applications, repeatable Docker builds and signed image deployment.
- [x] Cross-game virtual scores and encrypted sharing preferences integrated in DEV.
- [x] Blackjack rules, six-seat table, animations, multi-seat play, insurance/even money and three optional side bets implemented in DEV.
- [x] Compact waiting-room UX, game selection photography, responsive scrolling and in-app credits integrated in DEV.

## Next: validate and release the three-game build

- [x] Initial native Discord DEV Blackjack gameplay and multiplayer checked by the maintainer; Mahjong including opening dice audio also checked.
- [ ] Retest the follow-up UI fixes and any remaining detailed Blackjack scenarios (multiple seats, side bets, insurance, reconnect and settlement).
- [ ] Confirm shared score persistence, visibility, room transitions and the updated game selection/waiting-room UI in native Discord.
- [ ] Recheck the outstanding upstream Discord SDK dependency advisory and deployment health.
- [ ] Promote the tested version to production only after the maintainer's acceptance.

## Platform improvements to consider

- Room discovery and management improvements within a guild.
- More visual themes, animation preferences and accessories.
- Game history, statistics and room/session recovery if a concrete need justifies persistence.
- Further multiplayer, reconnect, responsive and automated regression coverage.
- Deployment resilience, including idle-room updates and recovery/backup verification.

## Future game candidates

The following are ideas under consideration; no next game or implementation order has been committed.

| Category | Possible games |
| --- | --- |
| Card & tile games | UNO, 13-card, Dou Dizhu, additional card games |
| Casino-style games (virtual points only) | Poker (Texas Hold'em), Baccarat |
| Board & tabletop games | Flying Chess, Property Trading, Chinese Chess, Liar Dice, Three Kingdoms Kill, other tabletop games |
| Other games | Billiards, Air Hockey |

Each new game should have agreed rules, a clear UX, game-specific tests and an independent development/acceptance milestone before integration. The shared platform remains small: new common abstractions should follow real game requirements rather than speculative design.

See [Current state](CURRENT-STATE.md) for the verified implementation and [Future features](FUTURE-FEATURES.md) for the detailed unfinished backlog.
