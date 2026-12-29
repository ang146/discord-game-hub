#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
mkdir "$work/bin" "$work/deploy"
cp "$root/deploy/pi/update.sh" "$root/deploy/pi/compose.prod.yaml" "$work/deploy/"
printf 'VITE_DISCORD_CLIENT_ID=123456789012345678\nDISCORD_CLIENT_SECRET=test-dummy\nSPECTATOR_SHARING_KEY=0000000000000000000000000000000000000000000000000000000000000001\n' > "$work/deploy/.env"
export MOCK_DIR="$work"
export PATH="$work/bin:$PATH"

cat > "$work/bin/docker" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >> "$MOCK_DIR/calls"
case "$1" in
  buildx) printf '%s' "$MOCK_DIGEST" ;;
  run) [[ "${MOCK_BAD_SIGNATURE:-0}" != 1 ]] ;;
  pull) [[ "${MOCK_PULL_FAIL:-0}" != 1 ]] ;;
  image) [[ "${MOCK_MISSING_OLD:-0}" != 1 ]] ;;
  compose)
    if [[ " $* " == *" config "* ]]; then
      exit 0
    elif [[ " $* " == *" up "* ]]; then
      printf '%s\n' "$GAME_HUB_IMAGE" > "$MOCK_DIR/active"
      [[ "$GAME_HUB_IMAGE" != "${MOCK_BAD_IMAGE:-}" ]]
    elif [[ " $* " == *" stop "* ]]; then
      printf 'stopped\n' > "$MOCK_DIR/active"
    else
      exit 2
    fi
    ;;
  *) exit 2 ;;
esac
EOF
cat > "$work/bin/curl" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF
chmod +x "$work/bin/docker" "$work/bin/curl"

image="ghcr.io/ang146/discord-game-hub"
digest_a="sha256:$(printf '%064d' 1)"
digest_b="sha256:$(printf '%064d' 2)"
digest_c="sha256:$(printf '%064d' 3)"
a="$image@$digest_a"
b="$image@$digest_b"
c="$image@$digest_c"
export MOCK_DIGEST="$digest_a"
run() { bash "$work/deploy/update.sh" "$@" >/dev/null 2>&1; }
expect_failure() {
  if run "$@"; then echo "Expected failure, got success" >&2; exit 1; fi
}
assert_current() { [[ "$(cat "$work/deploy/current-image")" == "$1" ]]; }
assert_active() { [[ "$(cat "$work/active")" == "$1" ]]; }
assert_no_up() { ! grep -q 'compose.* up ' "$work/calls"; }
clear_calls() { : > "$work/calls"; }

# Initial successful deployment writes the digest and activates the image.
run
assert_current "$a"
assert_active "$a"
grep -q 'verify --certificate-identity' "$work/calls"
grep -q 'pull --platform linux/arm64' "$work/calls"

# Same digest does one cheap inspection, without pull/verify or recreation.
clear_calls
run
[[ "$(wc -l < "$work/calls")" == 1 ]]

# Invalid/unsigned/unavailable images leave the current service untouched.
clear_calls
export MOCK_DIGEST=invalid
expect_failure
assert_current "$a"
assert_no_up

clear_calls
export MOCK_DIGEST="$digest_b" MOCK_BAD_SIGNATURE=1
expect_failure
assert_no_up
! grep -q '^pull ' "$work/calls"
assert_active "$a"
unset MOCK_BAD_SIGNATURE

clear_calls
export MOCK_PULL_FAIL=1
expect_failure
assert_current "$a"
assert_no_up
unset MOCK_PULL_FAIL

clear_calls
export MOCK_MISSING_OLD=1
expect_failure
assert_current "$a"
assert_no_up
unset MOCK_MISSING_OLD

# Failed update automatically restores the previous digest and skips repeated attempts.
clear_calls
export MOCK_BAD_IMAGE="$b"
expect_failure
assert_current "$a"
assert_active "$a"
[[ "$(cat "$work/deploy/failed-image")" == "$b" ]]
clear_calls
run
[[ "$(wc -l < "$work/calls")" == 1 ]]

# Manual --retry retries the failed digest, while a new digest is accepted automatically.
unset MOCK_BAD_IMAGE
run --retry
assert_current "$b"
assert_active "$b"
[[ ! -f "$work/deploy/failed-image" ]]
export MOCK_DIGEST="$digest_c"
run
assert_current "$c"
assert_active "$c"

# Failed first deployment stops only the candidate; no current state is recorded.
rm -f -- "$work/deploy/current-image"
export MOCK_DIGEST="$digest_a" MOCK_BAD_IMAGE="$a"
expect_failure
[[ ! -f "$work/deploy/current-image" ]]
assert_active stopped
[[ "$(cat "$work/deploy/failed-image")" == "$a" ]]
echo "Pull-deployment tests passed (initial, unchanged, invalid, unsigned, pull failure, missing rollback, rollback, retry, new release, first failure)"
