# Deployment

The release path is feature branches into dev, native Discord acceptance with testing-dev, then dev -> prod. No persistent staging environment is required. Production deployments follow the approved, signed-image pull workflow after acceptance.

## Current release status

The first production release (v1.0.0, production branch `fdd4e21`) serves Big Two and Hong Kong Mahjong on the Raspberry Pi. The five-minute production pull timer was enabled after the first deployment. DEV now includes Blackjack and the shared platform/UI updates; the GitHub DEV branch may be newer than the currently running test container. Keep DEV and PROD credentials, image tags and persistent volumes separate.

The dated baseline and provisioning sections below retain the procedure and historical verification, not the live deployment state.

## Local Docker acceptance

Install Docker Engine/Compose (Docker Desktop is sufficient on Windows). Copy example.env to .env in the testing-dev worktree and set its DEV Discord application ID and secret. Set a separate DEV `SPECTATOR_SHARING_KEY` as described below. These are runtime variables: one built image can serve either DEV or PROD without rebuilding.

    docker compose up -d --build
    docker compose ps
    curl http://127.0.0.1:8080/health

The app responds on http://127.0.0.1:8080. HTTP port 8080 is loopback-only; override HOST_PORT externally if needed. The backend provides the built React client, API and Socket.IO on one origin and uses the bundled Big Two and Mahjong models. It does not require a local model checkout, Vite, Python, or GPU. The public client ID is returned through /api/config, never the secret. The named volume game-hub-data stores spectator-sharing preferences and shared virtual account scores. Restarting still loses in-memory rooms and games.

Use a DEV tunnel to map the Discord DEV Activity to the local port. Do not start another app on the same port. The existing npm run dev workflow remains available with Vite proxying /api and /socket.io to port 3001.

    docker compose down

Do not use down -v unless intending to delete saved preferences.

## Spectator preference encryption

Each environment (DEV and PROD) must have its own persistent `SPECTATOR_SHARING_KEY`: a cryptographically random 32-byte key encoded as exactly 64 hexadecimal characters. Generate it locally using your preferred password manager or Node's `crypto.randomBytes(32).toString('hex')`. Do not use the example placeholder or the synthetic CI test key. Place the value in the private runtime `.env` (also required for `npm run dev`); Compose injects it at runtime. Do not put the key in the repository, image, named preference volume, shell command history, shared logs or container registry. Limit access to the host and Docker group; Docker administrators can inspect a running container's environment. Keep an encrypted recovery copy in a secure password vault separate from any preference-volume backup. Never regenerate the key just because an image changes or the host restarts.

The default legacy preference pathname is `server/.local-data/spectator-sharing.json` (or `SPECTATOR_SHARING_PATH` if explicitly overridden). The serving process writes only the adjacent `.enc` file, using authenticated AES-256-GCM with a fresh 96-bit random nonce and a versioned authenticated format. Writes use a temporary encrypted file and atomic rename. The runtime refuses missing or malformed keys, wrong keys, invalid ciphertext and invalid legacy JSON; it never falls back to an empty/opted-in store on authentication errors. A new store is private by default.

The adjacent account-score.json.enc file contains signed virtual account balances, encrypted score-visibility opt-outs, and one settlement high-water mark per runtime. Older authenticated score files default to public visibility. It uses a separate HKDF-SHA256-derived key from the same environment key, fresh random nonce and distinct authenticated-data context. Keep it on the existing persistent volume; it is not room/session persistence. Back up the whole persistent volume including both encrypted files, and retain the environment key separately. Startup refuses corrupt or wrong-key score data. Unfinished in-memory rounds are not recoverable after a process restart; only atomically committed settlements persist.

On the first successful start with the new image, existing valid plaintext opt-ins are encrypted and the former plaintext file is unlinked only after the encrypted file is written. A restart after interruption authenticates the encrypted file before removing a stale legacy copy. This does not erase historical plaintext backups or recoverable old filesystem blocks; review and securely remove obsolete plaintext copies under the operator's retention policy. The ordinary preference checkbox removes the saved account opt-in when switched off. Authenticated users can also open Settings from the lobby and delete the saved hand-sharing preference without joining a room. Both actions persist deletion and restore private hands on future sessions, except normal game-rule reveal phases.

If the key is lost, do not overwrite the encrypted file: restore the matching secure vault key or explicitly authorize a reset of the preferences. For a planned rotation, pause the app and auto-deploy, back up the ciphertext and matching old key separately, then re-encrypt the authenticated preference set offline using the new key without persisting plaintext. Verify decryption with the new key before replacing the runtime value/restarting. No automatic rotation is implemented; after migration, do not roll back to a pre-encryption build that would read/write plaintext.

The encryption key and volume are separated by configuration and permissions, not by physical media: this is application-level encryption, not whole-disk encryption. A host compromise or theft of the entire host disk could expose both. The game container uses per-container Docker json-file log rotation (`max-size: 10m`, `max-file: 3`); this caps files, not a guaranteed retention period. The app does not intentionally log OAuth tokens, user identifiers or sharing preferences; unexpected server errors omit raw payloads. Avatar responses are `private, no-store` and token responses `no-store`. Client-local preferences remain keyed by account ID in Discord's browser storage; device protection and any CDN/tunnel logs need separate administrative review.

## Verified local Docker baseline (2026-12-29)

The pinned base is Node 22.24.0 on Debian bookworm-slim. AMD64 and ARM64 images were built and started (ARM64 emulation on the PC, not native Pi). Both reached Docker healthy status, served the compiled UI and public config, loaded the existing bots, and ran a legal Mahjong neural decision as the non-root node user. The AMD64 Compose smoke used dummy credentials and confirmed new runtime app IDs without rebuilding, WebSocket transport/auth rejection, and preference volume persistence across container recreation. 520 tests, typecheck, lint and build passed. Native Discord login and Pi performance are separate acceptance checks.

## Raspberry Pi 4 native acceptance (2026-12-29)

Built and exported the ARM64 image for 5566c37 on the PC and transferred it over LAN; archive SHA-256 matched and image architecture was arm64. Raspberry Pi 4 Model B Rev 1.4, Debian 13, Docker 29.8.1, Compose 5.5.1, 1844 MiB usable RAM. A separate Compose test service used loopback port 18080, dummy Discord credentials, a named test volume, a 1.5 CPU quota and a 256 MiB V8 old-space limit. Existing services already use port 8080. The Pi currently lacks Docker cgroup memory-limit support; don't assume mem_limit is enforced.

Native container health, compiled JavaScript/CSS, public config and Socket.IO polling succeeded. Three complete Mahjong hands with all four champion bots, minimum fan 0/3/5, produced 496 legal decisions (per-hand p95 47.71/38.58/37.18 ms; discard win/draw/draw). Forty Big Two Professional searches returned legal moves (p95 141.56 ms). The benchmark process peaked at 93.4 MiB RSS. The actual serving Node process used about 60–79 MiB RSS; host available RAM was 773 MiB before, 747 MiB after the benchmark, and 770 MiB after container recreation. The synthetic spectator preference survived container recreation. Existing services were left running; the isolated test container was stopped, with its image and volume retained. No native Discord OAuth login was attempted during the isolated Pi test, and the entire Pi was not rebooted because it hosts other services. Native host reboot recovery and higher concurrency remain to be tested with approval.

## Release checks outstanding

- Recheck the upstream browser SDK advisory before public release. The 2026-12-29 dependency update cleared all eight server advisories; both AMD64 and ARM64 production containers report zero server vulnerabilities. The qs override pins 6.16.3 (a patched compatible 6.x release); Vitest 5.1.2 is patched and all 520 tests passed. The full workspace audit still flags two high package entries for [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5): official Discord Embedded SDK 2.5.0 still depends on Zod 3, while the fix is Zod 4.6.6+. [Upstream migration](https://github.com/discord/embedded-app-sdk/pull/398) is pending. Do not force the incompatible Zod major or install an unreviewed SDK fork.

- Native Discord acceptance of the latest three-game DEV Docker build, including Blackjack multiplayer, reconnect, virtual scores and preferences.
- Verify physical Pi host reboot recovery and concurrent-room performance when needed. Native image startup, single-table model benchmarks and container recreation passed.
- Verify the separate PROD Discord application after each authorized production update.

## Pull a tested DEV image on Windows

In testing-dev, keep the existing DEV .env; use the same Compose project and preference volume. After GitHub-hosted DEV CI successfully publishes a public image, run:

    $env:GAME_HUB_IMAGE = 'ghcr.io/ang146/discord-game-hub:dev'
    $env:HOST_PORT = '5173'
    docker compose pull
    docker compose up -d --no-build --wait

This uses the tested image without rebuilding locally. Clear GAME_HUB_IMAGE to return to local build-based acceptance. No PROD credentials are needed on Windows; the Pi never pulls the DEV tag.

## CI and pull-based production CD

The existing DEV tunnel maps activity-dev.icytalenty.uk to the Windows host on 5173; the separate PROD tunnel maps activity.icytalenty.uk to Pi loopback 18080. Both connectors and DNS routes were verified. The production origin is deployed; the DEV origin runs on demand for testing. No inbound router port is required. The PROD cloudflared connector runs separately from the game, with its token in a private file outside Git.

The public repository uses GitHub-hosted runners, not a self-hosted runner on the Pi. The workflow in .github/workflows/ci.yml checks PRs and dev/prod pushes. Only a successful push to dev or prod in the owner's repository can publish that environment's image. PRs and manual CI dispatch do not publish:

1. Test, lint, typecheck, build and smoke-test the AMD64 production container.
2. Build the exact multi-platform candidate (linux/amd64 and linux/arm64), push a commit-tagged image, smoke-test both architectures and sign the candidate digest with the corresponding branch workflow's GitHub OIDC identity.
3. Promote that verified digest to ghcr.io/ang146/discord-game-hub:dev or :prod only if the branch is still current. Each candidate carries the branch and commit in its tag. The Pi verifies the PROD identity only and cannot deploy a DEV-signed image. The first GHCR package may be private by default; deliberately make it public after release approval, before the Pi's anonymous pull. Do not expose credentials or change package visibility before approval.
4. Every five minutes, the Pi inspects the registry digest. An unchanged digest requires no layer download or restart. New digests must pass the exact workflow identity and OIDC issuer check using the pinned official ARM64-capable Cosign image. Pull the immutable digest, then recreate only the game-hub container and check Docker health and the local health endpoint.
5. Keep the previous local image and persistent preference volume. A failed update restores the previous known-good digest; a failed initial deployment stops only the new container. The failed digest is not retried automatically until the registry changes. For an urgent deployment or an intentional retry, SSH to the Pi and run the same script rather than bypassing verification.

### Provision the Pi CD files (after approval)

Use the existing private ~/discord-game-hub-prod directory. Copy deploy/pi/update.sh and deploy/pi/compose.prod.yaml into that directory. Keep its .env at permission 600, containing the PROD Discord Application ID, Client Secret and separately generated `SPECTATOR_SHARING_KEY`; those values are local only. See [Spectator preference encryption](#spectator-preference-encryption) for migration and backup. Do not overwrite tunnel.env or provision a second connector.

Copy deploy/pi/discord-game-hub-deploy.service and .timer into ~/.config/systemd/user/ (create if needed). A systemd user timer requires lingering to survive logout/reboot; run sudo loginctl enable-linger angus on the Pi if not already enabled. Once the first signed PROD image is available and the owner approves deployment:

    cd ~/discord-game-hub-prod
    bash update.sh
    systemctl --user daemon-reload
    systemctl --user enable --now discord-game-hub-deploy.timer
    systemctl --user list-timers discord-game-hub-deploy.timer
    journalctl --user -u discord-game-hub-deploy.service -n 50

Manual check/deploy: bash update.sh. Retry a failed digest: bash update.sh --retry. To pause auto-deployment: systemctl --user disable --now discord-game-hub-deploy.timer. Keep current-image (last healthy image), failed-image (if present), and the named volume. Do not prune the rollback image. Inspect logs and do not force-update if signature verification fails. The local script and timer are not automatically installed or changed by image updates; review and copy changes to them explicitly.

Updates restart in-memory rooms and games; graceful drain/idle-only deployment is deferred. Schedule any breaking deployment for an agreed maintenance window.

### CI/CD verification status

525 gameplay tests, typecheck, lint, build, workflow actionlint and native Pi ARM64 smoke script passed. The CD regression harness covers initial install, unchanged digest, invalid/unsigned image rejection, pull failure, missing rollback image, failed deployment rollback, failed-digest suppression, manual retry, new release and failed initial deployment. Production Compose and systemd user unit syntax were verified on Pi, and the pinned Cosign v3.1.7 ARM64 image runs. This was the pre-release verification baseline. The first authorized production publish, signature verification and Pi deployment subsequently completed, and the five-minute timer was enabled. The production release was confirmed healthy; further changes still require DEV acceptance and explicit production approval.
