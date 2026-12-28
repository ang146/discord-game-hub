# Deployment

The release path is feature branches into dev, native Discord acceptance with testing-dev, then dev -> prod. No persistent staging environment is required. Production deployment will be automated only after acceptance.

## Local Docker acceptance

Install Docker Engine/Compose (Docker Desktop is sufficient on Windows). Copy example.env to .env in the testing-dev worktree and set its DEV Discord application ID and secret. These are runtime variables: one built image can serve either DEV or PROD without rebuilding.

    docker compose up -d --build
    docker compose ps
    curl http://127.0.0.1:8080/health

The app responds on http://127.0.0.1:8080. HTTP port 8080 is loopback-only; override HOST_PORT externally if needed. The backend provides the built React client, API and Socket.IO on one origin and uses the bundled Big Two and Mahjong models. It does not require a local model checkout, Vite, Python, or GPU. The public client ID is returned through /api/config, never the secret. Only the named volume game-hub-data stores spectator-sharing preferences. Restarting still loses in-memory rooms and games.

Use a DEV tunnel to map the Discord DEV Activity to the local port. Do not start another app on the same port. The existing npm run dev workflow remains available with Vite proxying /api and /socket.io to port 3001.

    docker compose down

Do not use down -v unless intending to delete saved preferences.

## Verified local Docker baseline (2026-12-29)

The pinned base is Node 22.24.0 on Debian bookworm-slim. AMD64 and ARM64 images were built and started (ARM64 emulation on the PC, not native Pi). Both reached Docker healthy status, served the compiled UI and public config, loaded the existing bots, and ran a legal Mahjong neural decision as the non-root node user. The AMD64 Compose smoke used dummy credentials and confirmed new runtime app IDs without rebuilding, WebSocket transport/auth rejection, and preference volume persistence across container recreation. 520 tests, typecheck, lint and build passed. Native Discord login and Pi performance are separate acceptance checks.

## Release checks outstanding

- Recheck the upstream browser SDK advisory before public release. The 2026-12-29 dependency update cleared all eight server advisories; both AMD64 and ARM64 production containers report zero server vulnerabilities. The qs override pins 6.16.3 (a patched compatible 6.x release); Vitest 5.1.2 is patched and all 520 tests passed. The full workspace audit still flags two high package entries for [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5): official Discord Embedded SDK 2.5.0 still depends on Zod 3, while the fix is Zod 4.6.6+. [Upstream migration](https://github.com/discord/embedded-app-sdk/pull/398) is pending. Do not force the incompatible Zod major or install an unreviewed SDK fork.

- Native Discord acceptance on the Docker build, including both games, OAuth, reconnect and preferences.
- Test the ARM64 image and resource usage/reboot recovery on Raspberry Pi 4.
- Configure separate PROD application and stable Cloudflare Tunnel hostname.
- GitHub Actions: test, typecheck, lint, build and publish immutable multi-platform images; deploy prod to the Pi, health-check and rollback. No remote deployment is enabled by this Dockerfile.
