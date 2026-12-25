#!/usr/bin/env bash
set -euo pipefail

[[ $# -eq 1 || $# -eq 2 ]] || {
  echo "usage: tools/image-build.sh <tag> [label]" >&2
  exit 64
}
tag=$1
labels=()
[[ $# -eq 1 ]] || labels=(--label "$2")
cd "$(dirname "${BASH_SOURCE[0]}")/.."

policy=$(mktemp)
trap 'rm -f "$policy"' EXIT
printf '%s' '{"default":[{"type":"insecureAcceptAnything"}]}' > "$policy"

pull=(--pull=never)
while read -r image; do
  if [[ $image != *@sha256:* ]] || ! podman image exists "$image"; then pull=(); fi
done < <(awk '$1 == "FROM" { for (i = 2; $i ~ /^--/; i++); if (!($i in stages)) print $i; stages[$(i + 2)] }' Containerfile)
podman build "${pull[@]}" ${THREADSIFT_SINGLE_LAYER:+--layers=false} --jobs 0 --signature-policy "$policy" "${labels[@]}" \
  ${THREADSIFT_CACHE_FROM:+--cache-from "$THREADSIFT_CACHE_FROM"} \
  ${THREADSIFT_CACHE_TO:+--cache-to "$THREADSIFT_CACHE_TO"} \
  --tag "$tag" --file Containerfile .
