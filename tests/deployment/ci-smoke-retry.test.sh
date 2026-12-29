#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
mkdir "$work/bin"
export MOCK_DIR="$work"
export PATH="$work/bin:$PATH"

cat > "$work/bin/docker" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >> "$MOCK_DIR/calls"
case "$1" in
  pull)
    count="$(grep -c '^pull ' "$MOCK_DIR/calls")"
    [[ "$count" -gt "${MOCK_FAIL_PULLS:-0}" ]]
    ;;
  inspect) printf 'healthy\n' ;;
  run|rm) ;;
  *) exit 2 ;;
esac
EOF
cat > "$work/bin/curl" <<'EOF'
#!/usr/bin/env bash
case "$*" in
  *api/config*) printf '{"clientId":"123456789012345678"}' ;;
  *socket.io*) printf '{"sid":"mock-session"}' ;;
  *health*) printf '{"status":"ok"}' ;;
  *) printf '<script src="/assets/index.js"></script>' ;;
esac
EOF
cat > "$work/bin/sleep" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF
chmod +x "$work/bin/"*
remote="ghcr.io/ang146/discord-game-hub@sha256:$(printf '%064d' 1)"
run() { bash "$root/scripts/ci-smoke-image.sh" "$1" linux/amd64 >/dev/null 2>&1; }

# Local image should not download from a registry.
run discord-game-hub:ci
! grep -q '^pull ' "$work/calls"

# GHCR may need a few attempts before an uploaded manifest becomes visible.
: > "$work/calls"
export MOCK_FAIL_PULLS=2
run "$remote"
[[ "$(grep -c '^pull ' "$work/calls")" == 3 ]]
grep -q '^run ' "$work/calls"

# A missing/inaccessible image still fails CI after the bounded retry budget.
: > "$work/calls"
export MOCK_FAIL_PULLS=999
if run "$remote"; then echo "Expected persistent failure" >&2; exit 1; fi
[[ "$(grep -c '^pull ' "$work/calls")" == 6 ]]
! grep -q '^run ' "$work/calls"
echo "CI smoke pull retry tests passed (local, transient, persistent)"
