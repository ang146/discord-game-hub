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

## Raspberry Pi 4 native acceptance (2026-12-29)

Built and exported the ARM64 image for 5566c37 on the PC and transferred it over LAN; archive SHA-256 matched and image architecture was arm64. Raspberry Pi 4 Model B Rev 1.4, Debian 13, Docker 29.8.1, Compose 5.5.1, 1844 MiB usable RAM. A separate Compose test service used loopback port 18080, dummy Discord credentials, a named test volume, a 1.5 CPU quota and a 256 MiB V8 old-space limit. Existing services already use port 8080. The Pi currently lacks Docker cgroup memory-limit support; don't assume mem_limit is enforced.

Native container health, compiled JavaScript/CSS, public config and Socket.IO polling succeeded. Three complete Mahjong hands with all four champion bots, minimum fan 0/3/5, produced 496 legal decisions (per-hand p95 47.71/38.58/37.18 ms; discard win/draw/draw). Forty Big Two Professional searches returned legal moves (p95 141.56 ms). The benchmark process peaked at 93.4 MiB RSS. The actual serving Node process used about 60–79 MiB RSS; host available RAM was 773 MiB before, 747 MiB after the benchmark, and 770 MiB after container recreation. The synthetic spectator preference survived container recreation. Existing services were left running; the isolated test container was stopped, with its image and volume retained. No native Discord OAuth login was attempted on the Pi, no public tunnel was added, and the entire Pi was not rebooted because it hosts other services. Native host reboot recovery and higher concurrency remain to be tested with approval.

## Release checks outstanding

- Recheck the upstream browser SDK advisory before public release. The 2026-12-29 dependency update cleared all eight server advisories; both AMD64 and ARM64 production containers report zero server vulnerabilities. The qs override pins 6.16.3 (a patched compatible 6.x release); Vitest 5.1.2 is patched and all 520 tests passed. The full workspace audit still flags two high package entries for [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5): official Discord Embedded SDK 2.5.0 still depends on Zod 3, while the fix is Zod 4.6.6+. [Upstream migration](https://github.com/discord/embedded-app-sdk/pull/398) is pending. Do not force the incompatible Zod major or install an unreviewed SDK fork.

- Native Discord acceptance on the Docker build, including both games, OAuth, reconnect and preferences.
- Verify physical Pi host reboot recovery and concurrent-room performance when needed. Native image startup, single-table model benchmarks and container recreation passed.
- Configure separate PROD application and stable Cloudflare Tunnel hostname.
- GitHub Actions: test, typecheck, lint, build and publish immutable multi-platform images; deploy prod to the Pi, health-check and rollback. No remote deployment is enabled by this Dockerfile.
