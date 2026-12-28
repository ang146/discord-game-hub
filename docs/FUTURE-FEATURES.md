# Future features

This is the outstanding product and development backlog, not a changelog. Deferred ideas are not automatically approved requirements and do not override [ARCHITECTURE-V2.md](ARCHITECTURE-V2.md). Remove entries once accepted or confidently verified; record verified behavior in the relevant game guide or [CURRENT-STATE.md](CURRENT-STATE.md).

## Current Big Two closeout

### Enhanced global egg feedback (unmerged)
- Retest the existing `fix/qwen-egg-feedback` branch: 300ms cooldown, pan-free fried egg PNG, existing sender/third-party avatar animation, and victim screen splat at approximately 30% opacity.
- Rebuild and preview hashed assets before real Discord acceptance; do not merge until accepted.

## Mahjong closeout
- Confirm personal settings in native Discord after server and Activity restart; language/audio/auto-draw are saved on the client and spectator hand-sharing persists per authenticated account on the server.
- Complete the physical deal animation: visible stacked tiles, authoritative dice and wall break, clockwise physical draws, three four-tile packets per seat, final single tiles and dealer jump, and tail replacement draws.
- Verify the tilted table layout, tile walls, hands and discards, reconnect and privacy across real Discord clients and mobile; complete a full circle.
- During deployment, package or provision the pinned Mahjong Bot dependency with its MIT notice, record any model-author clarification, and validate Pi performance.
- Follow the milestone guide in [games/MAHJONG.md](games/MAHJONG.md). Merge the completed Mahjong game and Bot integration into dev only at the agreed acceptance milestone.
- Finalize release only after both Big Two and Mahjong are accepted.
## Deployment & Infrastructure Strategy
- **Environment Separation**: Create distinct Discord dev/prod applications with a stable development URL and separate environment variables.
- **Stability Controls**: Pin supported Node LTS versions; implement CI/CD pipelines via GitHub Actions for staging and production.
- **Containerization**: Dockerize the application and test Docker Compose on Raspberry Pi 4 (ARM64, 2GB RAM) before production deployment.
- **Network Security**: Configure Cloudflare Tunnel for secure external access without exposing internal ports.
- **Operational Resilience**: Implement health checks, automated rollback procedures, backup routines, and reboot scripts.
- **Documentation**: Produce comprehensive guides for deployment and recovery scenarios.

## Deferred Ideas (Not Approved)
- **Room Management**: Sorting/filtering/history/invite shortcuts; optional invite-only rooms (cross-guild discovery is not planned); kick functionality; seat queue; manual seat switching; enhanced host controls; room capacity limit only if needed.
- **Visual Enhancements**: Game selection and table preview for multiple registered games; oval tables, textures, background art, animated transitions and data-driven seat anchors.
- **User Preferences**: Animation intensity toggles, visual theme preferences, persistent user settings.
- **Data Persistence**: Persistent rooms/sessions/recovery/statistics/rankings/history/replay logs.
- **Testing Expansion**: Further deterministic tests, regression suites, and real mobile/device checklists.

## Future Games Post-Launch
- **Card & Table Games**: Poker, Blackjack, Baccarat, UNO, 13-card, Dou Dizhu, Flying Chess, Property Trading, Billiards, Air Hockey, Chinese Chess, Liar Dice, Three Kingdoms Kill, Betrayal at House on the Hill, Nemesis and other tabletop ideas.
- **Implementation Notes**: For Poker/Blackjack, consider short automatic intermissions and between-hand seat changes. Keep game-specific pre-game settings snapshotted at runtime creation. No speculative generic abstractions will be introduced.
