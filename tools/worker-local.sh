#!/usr/bin/env bash
set -euo pipefail

usage='usage: tools/worker-local.sh <state dir> <port> [cf dev flags]'
export CF_SEND_TELEMETRY=false WRANGLER_HIDE_BANNER=true
state=${1:?$usage}
port=${2:?$usage}
shift 2
database=00000000-0000-4000-8000-000000000000
pnpm exec cf d1 migrations apply "$database" --local --persist-to "$state"
exec pnpm exec cf dev --mode local -- --local --port "$port" --persist-to "$state" "$@"
