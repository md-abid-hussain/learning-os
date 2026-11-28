#!/usr/bin/env bash
# The CI gate, run on this machine. GitHub Actions stopped starting jobs on Nov 28, 2026 (account billing), and the owner
# asked for local runs instead. This mirrors .github/workflows/app.yml step for step, then adds the full test and type
# runs CLAUDE.md asks for. Run it from the repo root on the exact commit you will merge, and paste the summary it prints
# into the pull request.
#
#   bash scripts/ci-local.sh
#
# Exit code 0 means every step passed. Keep this file in step with app.yml when the workflow changes.
set -uo pipefail
cd "$(git rev-parse --show-toplevel)"

sha=$(git rev-parse HEAD)
dirty=$(git status --porcelain --untracked-files=no | head -1)
log_dir=$(mktemp -d)
results=()
failed=0

step() {
  local name="$1"; shift
  local log="$log_dir/$(echo "$name" | tr -c 'a-zA-Z0-9' '-').log"
  local start=$SECONDS
  if "$@" >"$log" 2>&1; then
    results+=("PASS  $name ($((SECONDS - start)) s)")
  else
    results+=("FAIL  $name ($((SECONDS - start)) s), log: $log")
    failed=1
    tail -n 30 "$log"
  fi
}

dev_code_check() {
  if grep -rIl --include='*.js' -e 'dev/kit' -e 'FIREBASE_APPCHECK_DEBUG_TOKEN' apps/app/dist/assets; then
    echo "A development-only route or App Check debug code is in the production bundle"; return 1
  fi
}

extension_check() {
  VITE_WEB_APP_URL=https://learning-os-ai.web.app VITE_FIREBASE_API_KEY=ci VITE_FIREBASE_AUTH_DOMAIN=ci \
    VITE_FIREBASE_PROJECT_ID=ci VITE_FIREBASE_APP_ID=ci VITE_FIREBASE_MESSAGING_SENDER_ID=ci \
    pnpm --filter @learning-os/extension build || return 1
  if grep -q localhost apps/extension/dist/manifest.json; then
    echo "The production extension manifest lists a local address in externally_connectable"; return 1
  fi
}

export CI=true
# The runner has no git-ignored env files, so blank every VITE_ variable they set: Vite lets the process environment win
# over .env files, and the bundle checks below then see what CI sees (no Firebase config, no reCAPTCHA site key).
for env_file in apps/app/.env.local apps/app/.env.development.local apps/extension/.env.local; do
  [ -f "$env_file" ] || continue
  while IFS='=' read -r key _; do
    key="${key%%[[:space:]]*}"
    case "$key" in VITE_*) export "$key=" ;; esac
  done < "$env_file"
done

# app.yml, in order
step "Install (frozen lockfile)" pnpm install --frozen-lockfile
step "Unit tests (app)" pnpm --filter @learning-os/app test
step "Types (app)" pnpm --filter @learning-os/app typecheck
step "Build (app)" pnpm --filter @learning-os/app build
step "No development-only code in the production bundle" dev_code_check
step "Extension production manifest has no local address" extension_check
# CLAUDE.md gate: every package, not only the app
step "Unit tests (all packages)" pnpm test
step "Types (all packages)" pnpm typecheck

echo
echo "Local CI for $sha${dirty:+ (with uncommitted changes)} on $(node --version), $(uname -s)"
printf '%s\n' "${results[@]}"
[ "$failed" = 0 ] && echo "RESULT: PASS" || echo "RESULT: FAIL"
exit "$failed"
