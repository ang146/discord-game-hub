# Discord Game Hub | 譚仔遊戲房

A personal project to build a multiplayer tabletop game room inside Discord using the [Discord Embedded App SDK](https://github.com/discord/embedded-app-sdk).

Create or join a room, choose a game, take a seat or spectate, and play with friends inside a Discord Activity. The goal is a collection of games with their own rules, table layouts and personalities, sharing the same multiplayer platform.

## Games

| Game | Development status | Features |
| --- | --- | --- |
| [Big Two (鋤大Dee)](docs/games/BIG-TWO.md) | Released | Four-player card game, bot opponents, auto-select and Cantonese/English UI |
| [Hong Kong Mahjong (香港麻雀)](docs/games/MAHJONG.md) | Released | Hong Kong rules, configurable scoring, animated tiles and bot opponents |
| [Blackjack](docs/games/BLACKJACK.md) | Implemented in DEV; full Discord acceptance pending | Six seats, multiple seats per player, configurable shoe, insurance, even money and optional side bets |

All scores and chips are **virtual points only**. There is no real-money wagering, purchase, cash-out or redemption. The Activity is currently intended for private play with friends, not public discovery.

## Platform

- Guild-scoped lobby, rooms, host controls, seating, readiness and spectators.
- Server-authoritative gameplay with client-specific private information and reconnect reservations.
- Shared virtual account scores, per-game session results, encrypted score and sharing-preference persistence in DEV.
- Responsive game-specific table layouts, Hong Kong Cantonese text and English UI, sound effects and user preferences.
- TypeScript, React, Vite, Express and Socket.IO; local bundled game bots. Docker images for AMD64 and ARM64.

See the [architecture](docs/ARCHITECTURE-V2.md) for the separation of Lobby, Room and Game Runtime.

## Quick start

### Prerequisites

- Node.js 22 (CI and Docker use 22.24.0) and npm.
- A Discord application configured as an Embedded Activity in the [Discord Developer Portal](https://discord.com/developers/applications).
- An HTTPS endpoint/tunnel mapped to the Activity for authenticated Discord testing.

Copy the example environment file in the repository root:

```bash
cp example.env .env
npm ci
```

Set these values in the private `.env` file:

| Variable | Purpose |
| --- | --- |
| `VITE_DISCORD_CLIENT_ID` | Discord application ID |
| `DISCORD_CLIENT_SECRET` | Discord application secret (server only) |
| `SPECTATOR_SHARING_KEY` | Persistent, random 32-byte hex key, unique per environment |

Generate the key locally and keep it and the Discord secret out of source control. See [encryption and recovery guidance](docs/DEPLOYMENT.md#spectator-preference-encryption) before using or replacing an existing persistent volume.

Start the client and server:

```bash
npm run dev
```

Vite proxies the API and Socket.IO to the server on port 3001. For authenticated Activity acceptance, configure Discord URL mappings to the development origin.

### Checks

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

### Docker

```bash
docker compose up -d --build
docker compose ps
curl http://127.0.0.1:8080/health
```

The container serves the built client and backend on one origin. Its persistent volume retains encrypted account scores and sharing preferences; active rooms and unfinished games are in memory. Use [Deployment](docs/DEPLOYMENT.md) for production configuration, DEV/PROD images, Discord setup and rollback.

## Development and documentation

- [Current state](docs/CURRENT-STATE.md) — implemented features, verification and outstanding acceptance.
- [Roadmap](docs/ROADMAP.md) — milestones, near-term work and future game candidates.
- [Product vision](docs/PRODUCT-VISION.md) and [architecture](docs/ARCHITECTURE-V2.md).
- [Detailed backlog](docs/FUTURE-FEATURES.md).
- [AI development policy](docs/AI-POLICY.md) — how AI-assisted development is used and verified.
- [Third-party notices](docs/THIRD-PARTY-NOTICES.md) and [audio credits](docs/AUDIO.md).

Work is integrated into `dev` and validated in the separate Discord DEV Activity before an approved production release. GitHub Actions builds and tests environment-specific Docker images. The released production version is separate from the latest development branch.

## License and policies

Source code is licensed under the [MIT License](LICENSE). Third-party models, photos, and audio retain their respective licences; see [Third-party notices](docs/THIRD-PARTY-NOTICES.md).

[Terms of Service](https://ang146.github.io/discord-game-hub/terms/) · [Privacy Policy](https://ang146.github.io/discord-game-hub/privacy/).
