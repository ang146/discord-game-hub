# Future features

This is the outstanding product and development backlog, not a changelog. Deferred ideas are not automatically approved requirements and do not override [ARCHITECTURE-V2.md](ARCHITECTURE-V2.md). Remove entries once accepted or confidently verified; record verified behavior in the relevant game guide or [CURRENT-STATE.md](CURRENT-STATE.md).

## Mahjong closeout
- Native Discord acceptance of packet dealing, round-robin opening flower replacement, and competing claim priority remains optional after automated coverage; the physical deal is implemented.
- Choose the replacement victory sound (deferred).
- During deployment, validate the bundled pinned Mahjong Bot on Pi, retain its MIT notice, and record any model-author clarification.
- Both Big Two and Mahjong are accepted; complete the deployment and release checks below before publication.
## Deployment & Infrastructure Strategy
- **Environment Separation**: Distinct Discord DEV/PROD applications, stable hostnames and native PROD authentication verified. Keep Discovery off until the owner requests otherwise.
- **Stability Controls**: First release and five-minute signed-digest pull deployment are active. Consider idle-room deployment; validate live rollback when needed (no persistent staging environment).
- **Containerization**: Validate the latest Docker build in native Discord DEV and complete Pi host reboot/concurrency checks when needed. Native ARM64 startup, bot benchmark and container recreation passed.
- **Network Security**: Track the official Discord Embedded SDK Zod security fix and re-audit before public release. Separate Cloudflare tunnels verified; validate the deployed PROD origin.
- **Operational Resilience**: Implement health checks, automated rollback procedures, backup routines, and reboot scripts.
- **Documentation**: Produce comprehensive guides for deployment and recovery scenarios.

## Deferred Ideas (Not Approved)
- **Room Management**: Sorting/filtering/history/invite shortcuts; optional invite-only rooms (cross-guild discovery is not planned); kick functionality; seat queue; enhanced host controls; room capacity limit only if needed.
- **Visual Enhancements**: Game selection artwork, additional table themes, textures and background art.
- **User Preferences**: Animation intensity toggles, visual theme preferences, persistent user settings.
- **Data Persistence**: Persistent rooms/sessions/recovery/statistics/rankings/history/replay logs.
- **Testing Expansion**: Further deterministic tests, regression suites, and real mobile/device checklists.

## Future Games Post-Launch
- **Card & Table Games**: Poker, Baccarat, UNO, 13-card, Dou Dizhu, Flying Chess, Property Trading, Billiards, Air Hockey, Chinese Chess, Liar Dice, Three Kingdoms Kill, Betrayal at House on the Hill, Nemesis and other tabletop ideas.
- **Implementation Notes**: For Poker and future casino games, consider short automatic intermissions and between-hand seat changes. Keep game-specific pre-game settings snapshotted at runtime creation. No speculative generic abstractions will be introduced.

## Blackjack closeout
- Native Discord DEV multiplayer, reconnect and persistent score acceptance before the next authorized release. Multiple seats, Insurance, Side Bets and audio are implemented.
