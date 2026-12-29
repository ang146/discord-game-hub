#!/usr/bin/env bash
set -euo pipefail
umask 077

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
image="ghcr.io/ang146/discord-game-hub"
signer="https://github.com/ang146/discord-game-hub/.github/workflows/ci.yml@refs/heads/prod"
issuer="https://token.actions.githubusercontent.com"
# Cosign v3.1.7 official multi-platform manifest, including ARM64.
cosign_image="ghcr.io/sigstore/cosign/cosign@sha256:14c59b6bf8c81a92558aef3628978860e0ca4997797cff8d1bb363d61266134d"
retry=false
case "${1:-}" in
  "") ;;
  --retry) retry=true ;;
  *) echo "Usage: $0 [--retry]" >&2; exit 2 ;;
esac

log() { printf '[game-hub-prod] %s\n' "$*"; }
valid_digest() { [[ "$1" =~ ^sha256:[0-9a-f]{64}$ ]]; }
valid_ref() { [[ "$1" == "$image@"* ]] && valid_digest "${1#"$image@"}"; }
save_state() {
  local temp
  temp="$(mktemp ".state.XXXXXXXX")"
  printf '%s\n' "$2" > "$temp"
  mv -f -- "$temp" "$1"
}
compose() {
  local ref="$1"
  shift
  GAME_HUB_IMAGE="$ref" docker compose --project-name game-hub-prod \
    --env-file .env -f compose.prod.yaml "$@"
}
health() { curl --fail --silent --show-error --max-time 10 http://127.0.0.1:18080/health >/dev/null; }
activate() {
  compose "$1" up -d --no-build --pull never --wait --wait-timeout 120 game-hub && health
}

# Manual and scheduled invocations share the same lock.
exec 9>.deploy.lock
if ! flock -n 9; then
  log "Deployment already running."
  exit 0
fi
if [[ ! -f .env ]]; then
  log "Missing production .env; no changes made." >&2
  exit 1
fi

current=""
if [[ -f current-image ]]; then
  IFS= read -r current < current-image
  if ! valid_ref "$current"; then
    log "Invalid current-image state; refusing to update." >&2
    exit 1
  fi
fi

# Inspect the multi-platform index digest without downloading layers.
digest="$(docker buildx imagetools inspect "$image:prod" --format '{{.Manifest.Digest}}')"
if ! valid_digest "$digest"; then
  log "Invalid registry digest; no changes made." >&2
  exit 1
fi
candidate="$image@$digest"
if [[ "$candidate" == "$current" ]]; then
  log "Already deployed: $digest"
  exit 0
fi
if [[ "$retry" == false && -f failed-image && "$(cat failed-image)" == "$candidate" ]]; then
  log "Previously failed digest; waiting for a new release or manual --retry."
  exit 0
fi

log "Verifying production workflow signature for $digest."
docker run --rm --cap-drop ALL --security-opt no-new-privileges "$cosign_image" verify \
  --certificate-identity "$signer" --certificate-oidc-issuer "$issuer" "$candidate" >/dev/null

# Validate configuration and pull the exact, already verified image before stopping the running one.
compose "$candidate" config --quiet
docker pull --platform linux/arm64 "$candidate"
if [[ -n "$current" ]]; then
  # Refuse to replace a known-good image that cannot be rolled back locally.
  docker image inspect "$current" >/dev/null
fi

log "Deploying $digest."
if activate "$candidate"; then
  save_state current-image "$candidate"
  rm -f -- failed-image
  log "Healthy: $digest"
  exit 0
fi

if [[ -n "$current" ]]; then
  log "Health check failed; reverting to $current." >&2
  if activate "$current"; then
    log "Previous image restored." >&2
  else
    log "Rollback failed; manual attention required." >&2
  fi
else
  log "First deployment failed; stopping only the new game container." >&2
  compose "$candidate" stop game-hub || true
fi
save_state failed-image "$candidate"
exit 1
