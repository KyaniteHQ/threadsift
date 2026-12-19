#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
bot="$root/bot"
skill="$bot/skills/threadsift/SKILL.md"
setup_skill="$bot/skills/threadsift-setup/SKILL.md"
sums="$bot/SHA256SUMS"
manifest="$bot/RELEASE.sha256"
expected="$root/src/features/bot/core/expected-bot-release.ts"
mode="${1:-refresh}"
tag_pattern="$(sed -n "s/^TAG='\\(.*\\)'\$/\\1/p" "$bot/scripts/threadsift.sh")"
[[ -n "$tag_pattern" && "$tag_pattern" != *$'\n'* ]] || { echo "bot/scripts/threadsift.sh must hold exactly one TAG='<pattern>' line" >&2; exit 1; }
main_pin='TAG=[^ ;]+ SUMS_SHA256=[^ ;]+'
setup_pin_form="$main_pin SKILL_SHA256=[^ ;]+"

computed_sums() {
  (cd "$bot" && sha256sum setup.md update.md) 
  (cd "$bot/scripts" && sha256sum threadsift.sh)
}

released_path() {
  case "$1" in
    SKILL.md) echo skills/threadsift/SKILL.md ;;
    threadsift.sh) echo scripts/threadsift.sh ;;
    threadsift-*.md) echo "routines/$1" ;;
    *) echo "$1" ;;
  esac
}

computed_manifest() {
  local name digest
  for name in CHANGELOG.md SKILL.md setup.md threadsift-bookmarks.md threadsift-webhook.md threadsift.sh update.md; do
    digest="$(sha256sum < "$bot/$(released_path "$name")")" || return 1
    printf '%s  %s\n' "${digest%% *}" "$name"
  done
}

digest_of() {
  local digest
  digest="$(sha256sum)" || return 1
  printf '%s' "${digest%% *}"
}

manifest_hash() {
  digest_of < "$manifest"
}

computed_manifest_hash() {
  local lines
  lines="$(computed_manifest)" || return 1
  printf '%s\n' "$lines" | digest_of
}

manifest_hash_at() {
  git -C "$root" cat-file -e "$1:bot/RELEASE.sha256" 2> /dev/null || { printf none; return 0; }
  git -C "$root" show "$1:bot/RELEASE.sha256" | digest_of
}

manifest_written() {
  local lines
  lines="$(computed_manifest)" || { echo "a released file of bot/ is missing" >&2; return 1; }
  printf '%s\n' "$lines" > "$manifest"
}

numbered() {
  [[ "bot-v$(< "$bot/VERSION")" =~ $tag_pattern ]] || { echo "bot/VERSION must hold a whole number with no leading zero" >&2; exit 1; }
}

pin_line() {
  local found
  found="$(grep -oE "$2" "$1")" || found=""
  [[ -n "$found" && "$(wc -l <<< "$found")" == 1 ]] || { echo "$1 must hold exactly one pin of the form $2" >&2; return 1; }
  printf '%s' "$found"
}

pinned() {
  local line
  line="$(pin_line "$skill" "$main_pin")" || return 1
  grep -o "$1=[^ ;]*" <<< "$line" | cut -d= -f2
}

setup_pins() {
  printf 'TAG=%s SUMS_SHA256=%s SKILL_SHA256=%s' "$(pinned TAG)" "$(pinned SUMS_SHA256)" "$(digest_of < "$skill")"
}

setup_pinned() {
  pin_line "$setup_skill" "$setup_pin_form"
}

setup_pin() {
  local pins
  pins="$(setup_pins)"
  setup_pinned > /dev/null
  sed -E -i "s/$setup_pin_form/$pins/" "$setup_skill"
}

pins_valid() {
  pin_line "$skill" "$main_pin" > /dev/null && setup_pinned > /dev/null
}

work=""

building() {
  work="$(mktemp -d)"
  trap 'rm -rf -- "${work:?}"' EXIT
  mkdir -p "$work/src/features/bot/core"
  cp -R "$bot" "$work/bot"
  [[ ! -f "$expected" ]] || cp "$expected" "$work/src/features/bot/core/expected-bot-release.ts"
  built_from="$bot"
  built_expected="$expected"
  bot="$work/bot"
  skill="$bot/skills/threadsift/SKILL.md"
  setup_skill="$bot/skills/threadsift-setup/SKILL.md"
  sums="$bot/SHA256SUMS"
  manifest="$bot/RELEASE.sha256"
  expected="$work/src/features/bot/core/expected-bot-release.ts"
}

installed() {
  local name
  for name in VERSION SHA256SUMS RELEASE.sha256 CHANGELOG.md skills/threadsift/SKILL.md skills/threadsift-setup/SKILL.md; do
    cp -- "$bot/$name" "$built_from/$name"
  done
  mkdir -p "$(dirname "$built_expected")"
  cp -- "$expected" "$built_expected"
}

sums_hash() {
  digest_of < "$sums"
}

setup_skill_at() {
  git -C "$root" show "$1:bot/skills/threadsift-setup/SKILL.md" 2> /dev/null | digest_of
}

setup_skill_unchanged_since() {
  [[ "$(setup_skill_at "$1")" == "$(digest_of < "$setup_skill")" ]] || { echo "the setup skill changed after $2; run tools/bot-release.sh release" >&2; return 1; }
}

sums_at() {
  git -C "$root" show "$1:bot/SHA256SUMS"
}

released_commit() {
  local tag="$1" ref="refs/tags/$1" refspec refs commit depth="" status=0
  refspec="$ref"
  if [[ "$mode" != published ]]; then
    if git -C "$root" rev-parse -q --verify "$ref^{commit}" 2> /dev/null; then
      return 0
    fi
    refspec="$ref:$ref"
  fi
  refs="$(git -C "$root" ls-remote --exit-code --tags origin "$ref" "$ref^{}" 2> /dev/null)" || status=$?
  if [[ "$status" == 0 ]]; then
    commit="$(awk -v ref="$ref" '$2 == ref { oid = $1 } $2 == ref "^{}" { peeled = $1 } END { if (!oid) exit 2; print (peeled ? peeled : oid) }' <<< "$refs")" || status=$?
  fi
  case "$status" in
    0) ;;
    2)
      if [[ "$mode" == published ]]; then
        echo "the bot release $tag that this Instance expects is not tagged on origin; push the tag before releasing the Instance" >&2
        return 1
      fi
      return 0
      ;;
    *)
      echo "could not look up the tag $tag on origin (git exit $status), so the release state is unknown" >&2
      return 1
      ;;
  esac
  if ! git -C "$root" cat-file -e "$commit^{commit}" 2> /dev/null; then
    if [[ "$(git -C "$root" rev-parse --is-shallow-repository)" == true ]]; then
      depth=--depth=1
    fi
    git -C "$root" fetch --quiet --no-tags ${depth:+"$depth"} origin "$refspec" > /dev/null 2>&1 || { echo "could not fetch the tag $tag from origin" >&2; return 1; }
  fi
  echo "$commit"
}

expected_module() {
  printf 'export const EXPECTED_BOT_RELEASE = {\n  tag: "%s",\n  manifestSha256: "%s",\n} as const;\n' \
    "$(pinned TAG)" "$(manifest_hash)"
}

expected_written() {
  mkdir -p "$(dirname "$expected")"
  expected_module > "$expected"
}

pin() {
  local tag="$1" hash="$2"
  sed -E -i "s/$main_pin/TAG=$tag SUMS_SHA256=$hash/" "$skill"
}

case "$mode" in
  refresh)
    numbered
    pins_valid
    tag="$(pinned TAG)"
    commit="$(released_commit "$tag")"
    if [[ -n "$commit" && ( "$(computed_sums | digest_of)" != "$(sums_at "$commit" | digest_of)" || "$(computed_manifest_hash)" != "$(manifest_hash_at "$commit")" ) ]]; then
      echo "a released file changed after $tag; run tools/bot-release.sh release" >&2
      exit 1
    fi
    [[ -z "$commit" ]] || setup_skill_unchanged_since "$commit" "$tag" || exit 1
    building
    computed_sums > "$sums"
    pin "$(pinned TAG)" "$(sums_hash)"
    setup_pin
    manifest_written
    expected_written
    installed
    ;;
  release)
    numbered
    pins_valid
    [[ "$(grep -c '^## Unreleased$' "$bot/CHANGELOG.md")" == 1 ]] || { echo "bot/CHANGELOG.md must hold exactly one Unreleased heading" >&2; exit 1; }
    building
    version=$(( $(< "$bot/VERSION") + 1 ))
    echo "$version" > "$bot/VERSION"
    computed_sums > "$sums"
    pin "bot-v$version" "$(sums_hash)"
    setup_pin
    sed -E -i "s/^## Unreleased$/## Unreleased\n\n## bot-v$version/" "$bot/CHANGELOG.md"
    manifest_written
    expected_written
    installed
    echo "bot-v$version"
    ;;
  check)
    numbered
    version="$(< "$bot/VERSION")"
    tag="$(pinned TAG)"
    [[ "$tag" =~ $tag_pattern ]] || { echo "SKILL.md pins $tag, which is not a bot-v<N> tag" >&2; exit 1; }
    [[ "$tag" == "bot-v$version" ]] || { echo "SKILL.md pins tag $tag but bot/VERSION is $version" >&2; exit 1; }
    [[ "$(computed_sums | digest_of)" == "$(sums_hash)" ]] || { echo "bot/SHA256SUMS does not match setup.md, update.md and scripts/threadsift.sh; run tools/bot-release.sh" >&2; exit 1; }
    [[ "$(pinned SUMS_SHA256)" == "$(sums_hash)" ]] || { echo "SKILL.md pins another SHA256SUMS hash; run tools/bot-release.sh" >&2; exit 1; }
    commit="$(released_commit "$tag")"
    if [[ -n "$commit" ]]; then
      [[ "$(sums_at "$commit" | digest_of)" == "$(pinned SUMS_SHA256)" ]] || { echo "a hashed file changed after $tag, so the bootstrap line cannot install it; run tools/bot-release.sh release" >&2; exit 1; }
      [[ "$(manifest_hash_at "$commit")" == "$(manifest_hash)" ]] || { echo "a released file changed after $tag, so no bot can install it; run tools/bot-release.sh release" >&2; exit 1; }
      setup_skill_unchanged_since "$commit" "$tag" || exit 1
    fi
    [[ "$(setup_pinned)" == "$(setup_pins)" ]] || { echo "the setup skill pins another release or another skill hash than SKILL.md; run tools/bot-release.sh" >&2; exit 1; }
    [[ "$(computed_manifest_hash)" == "$(manifest_hash)" ]] || { echo "bot/RELEASE.sha256 does not match the released files of bot/; run tools/bot-release.sh" >&2; exit 1; }
    [[ -f "$expected" && "$(expected_module)" == "$(< "$expected")" ]] || { echo "the bot release the Instance expects is not the tag and hashes of bot/; run tools/bot-release.sh" >&2; exit 1; }
    ;;
  published)
    tag="$(pinned TAG)"
    commit="$(released_commit "$tag")"
    [[ "$(manifest_hash_at "$commit")" == "$(manifest_hash)" ]] || { echo "the tag $tag on origin holds other released files than bot/RELEASE.sha256 names" >&2; exit 1; }
    ;;
  *)
    echo "usage: tools/bot-release.sh [refresh|release|check|published]" >&2
    exit 64
    ;;
esac
