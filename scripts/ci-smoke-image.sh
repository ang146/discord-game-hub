#!/usr/bin/env bash
set -euo pipefail

image="${1:?image required}"
platform="${2:?platform required}"
name="game-hub-ci-smoke-$$"
base="http://127.0.0.1:18081"
cleanup() {
  docker rm -f "$name" >/dev/null 2>&1 || true
}
trap cleanup EXIT

if [[ "$image" == *@sha256:* ]]; then
  # A just-pushed digest may not be readable immediately on every registry replica.
  for ((pull_attempt=1; pull_attempt<=6; pull_attempt++)); do
    if docker pull --platform "$platform" "$image"; then
      break
    fi
    if ((pull_attempt == 6)); then
      echo "Image pull failed after six attempts ($platform)" >&2
      exit 1
    fi
    echo "Image not readable yet; retrying ($pull_attempt/6)."
    sleep 10
  done
fi
docker run -d --name "$name" --platform "$platform" --pull never \
  -p 127.0.0.1:18081:3001 \
  -e VITE_DISCORD_CLIENT_ID=123456789012345678 \
  -e SPECTATOR_SHARING_KEY="$(printf '%064d' 1)" \
  -e DISCORD_CLIENT_SECRET=ci-smoke-dummy-not-a-secret \
  "$image" >/dev/null

for ((attempt=0; attempt<45; attempt++)); do
  if [[ "$(docker inspect --format '{{.State.Health.Status}}' "$name")" == healthy ]]; then
    curl --fail --silent --show-error "$base/health" >/dev/null
    curl --fail --silent --show-error "$base/api/config" | grep -Fq '"clientId":"123456789012345678"'
    curl --fail --silent --show-error "$base/" | grep -q '/assets/'
    curl --fail --silent --show-error "$base/socket.io/?EIO=4&transport=polling" | grep -q '"sid"'
    echo "Container smoke passed ($platform)"
    exit 0
  fi
  if [[ "$(docker inspect --format '{{.State.Running}}' "$name")" != true ]]; then
    break
  fi
  sleep 3
done
docker logs "$name" >&2
echo "Container did not become healthy ($platform)" >&2
exit 1
