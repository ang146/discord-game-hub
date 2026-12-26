# Future features

This is the outstanding product and development backlog, not a changelog. Deferred ideas are not automatically approved requirements and do not override [ARCHITECTURE-V2.md](ARCHITECTURE-V2.md). Remove entries once accepted or confidently verified; record verified behavior in the relevant game guide or [CURRENT-STATE.md](CURRENT-STATE.md).

## Current Big Two closeout

### 1. Enhanced global egg feedback (unmerged)
- Retest the existing `fix/qwen-egg-feedback` branch: 300ms cooldown, pan-free fried egg PNG, existing sender/third-party avatar animation, and victim screen splat at approximately 30% opacity.
- Rebuild and preview hashed assets before real Discord acceptance; do not merge until accepted.

### 2. Auto Select (last Big Two task)
- Select the weakest legal combination that beats the previous play, using existing comparison rules.
- When leading a free round, select the weakest legal single.
- Honor the required opening card when applicable.
- Only update selected cards; never automatically submit a play or select an illegal move if none exists.

## Mahjong Engine Integration
- Build the Hong Kong Mahjong game on the dedicated `mahjong-dev` integration branch.
- Follow the twelve-task plan in that branch's `docs/games/MAHJONG.md`; do not merge an incomplete game into dev.
- Scoring is next, followed by flower, kong/rob-kong, passed-win and match settlement rules, Bot, runtime, realtime privacy, UI, settings and acceptance.
- Await confirmation of the pretrained Bot weights license before importing weights; independent Mahjong work continues.
- **Release Criteria**: Finalize release only after both Big Two and Mahjong games are accepted.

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
