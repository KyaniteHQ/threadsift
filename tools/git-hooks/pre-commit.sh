#!/usr/bin/env bash
set -euo pipefail

mapfile -d '' -t staged < <(git diff --cached --name-only -z --diff-filter=d)
wait "$!"
((${#staged[@]})) || exit 0

exec prek run --config "$THREADSIFT_HOOKS_CONFIG" --stage manual --files "${staged[@]/#/./}"
