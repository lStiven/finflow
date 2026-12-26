#!/usr/bin/env bash
# Prove what changed since <base> and nothing else. The pre-push hook and CI
# both run this, so a push and its PR check the same thing.
#
#   scripts/check-changed.sh <base> [all|backend|web] [--full] [--plan]
#
# `auto` as base is what this branch already has on the remote: a push proves
# what it sends, not all that `dev` holds over `master`. A branch that was never
# pushed is compared with `origin/master`.
#
# What to run is decided by scripts/select_tests.py, never here. The cheap
# checks run whole; only the backend's tests are selected. An empty or unknown
# base runs everything. `--plan` prints the decision and stops.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

base="${1-}"
[ $# -gt 0 ] && shift
area=all
full=()
plan_only=false
for arg in "$@"; do
  case "$arg" in
    all | backend | web) area="$arg" ;;
    --full) full=(--full) ;;
    --plan) plan_only=true ;;
    *)
      echo "no entiendo «$arg»: check-changed.sh <base> [all|backend|web] [--full] [--plan]" >&2
      exit 2
      ;;
  esac
done

if [ "$base" = auto ]; then
  base="$(git rev-parse --verify --quiet '@{upstream}' || echo origin/master)"
fi

fork=""
if [ -n "$base" ]; then
  fork="$(git merge-base HEAD "$base" 2>/dev/null || true)"
  [ -n "$fork" ] || echo "sin commit común con «$base»: corre todo" >&2
fi

# Assigned before the eval: inside it, a selector that crashed would read as an
# empty plan and pass.
plan="$(python3 scripts/select_tests.py plan "$fork" "${full[@]}")"
if $plan_only; then
  printf '%s\n' "$plan"
  exit 0
fi
eval "$plan"
echo "plan: $summary"

if [ "$area" != web ] && [ "$backend" != none ]; then
  just check-static openapi-check
  if $infra; then just infra-check; fi
  if $python_deps; then just py-audit; fi
  if [ "$backend" != static ]; then just test "${backend_tests[@]}"; fi
fi

if [ "$area" != backend ] && [ "$web" != none ]; then
  just web-types-check web-check
  if $web_deps; then just web-audit; fi
fi

echo "check-changed: en verde"
