#!/usr/bin/env bash
set -euo pipefail

usage='usage: tools/worker-local.sh <state dir> <port> [wrangler dev flags]'
export WRANGLER_HIDE_BANNER=true
state=${1:?$usage}
port=${2:?$usage}
shift 2
pnpm exec wrangler d1 migrations apply DB --local --persist-to "$state"
exec pnpm exec wrangler dev --local --port "$port" --persist-to "$state" "$@"
