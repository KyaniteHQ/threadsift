#!/usr/bin/env bash
set -euo pipefail

usage='usage: tools/update-names.sh <names of the copy> <names of the release> <pull request body>'
copy=${1:?$usage}
release=${2:?$usage}
body=${3:?$usage}

for file in "$copy" "$release"; do
  jq -e 'type == "object" and all(.[]; type == "string" and length > 0)' "$file" >/dev/null || {
    echo "Expected an object of names in $file" >&2
    exit 1
  }
done

jq -e 'has("worker") and has("database") and has("bucket") and has("queue")' "$copy" >/dev/null || {
  echo "The copy must name its worker, database, bucket and queue" >&2
  exit 1
}

merged=$(jq -n --slurpfile copy "$copy" --slurpfile release "$release" \
  '$release[0] | with_entries(.value = ($copy[0][.key] // .value))')
added=$(jq -nr --slurpfile copy "$copy" --slurpfile release "$release" \
  '$release[0] | to_entries[] | select($copy[0][.key] == null) | "- `\(.key)`: `\(.value)`"')

printf '%s\n' "$merged" > "$release"
if [[ -n "$added" ]]; then
  printf '\nThe deploy creates these new resources. Change a name that your account already uses before you merge:\n\n%s\n' "$added" >> "$body"
fi
