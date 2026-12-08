#!/usr/bin/env bash
set -euo pipefail

remote=$1
default_branch=refs/heads/main
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE

scratch=$(mktemp -d "${TMPDIR:-/tmp}/threadsift-pre-push.XXXXXX")
checkout=$scratch/checkout
store=
child=

finish() {
  git worktree remove --force "$checkout" 2> /dev/null || true
  rm -rf "${scratch:?}"
}

stop() {
  if [[ -n $child ]]; then
    kill -TERM "$child" 2> /dev/null || true
    wait "$child" 2> /dev/null || true
  fi
  exit 143
}

trap finish EXIT
trap stop TERM INT HUP

step() {
  local name=$1 short=$2
  shift 2
  local log=$scratch/$name.log start=$SECONDS status=0 kept
  (cd "$checkout" && exec "$@") < /dev/null > "$log" 2>&1 &
  child=$!
  wait "$child" || status=$?
  child=
  if ((status == 0)); then
    echo "pre-push: $name passed in $((SECONDS - start)) s"
    return
  fi
  kept=$(mktemp "${TMPDIR:-/tmp}/threadsift-pre-push-$short-$name.XXXXXX")
  cp "$log" "$kept"
  tail -n 100 "$log"
  echo "pre-push: $name failed in $((SECONDS - start)) s; the whole output is in $kept"
  return 1
}

has_new_commits() {
  local commit=$1 remote_ref=$2 remote_sha=$3 new
  if [[ ! $remote_sha =~ ^0+$ ]] && git cat-file -e "$remote_sha^{commit}" 2> /dev/null; then
    if git merge-base --is-ancestor "$commit" "$remote_sha"; then
      return 1
    fi
    return 0
  fi
  [[ $remote_ref != "$default_branch" ]] || return 0
  new=$(git rev-list -n 1 "$commit" --not --remotes="$remote") || return 0
  [[ -n $new ]]
}

skip_reason() {
  local commit=$1 remote_ref=$2 remote_sha=$3
  if [[ $remote_ref != "$default_branch" ]]; then
    echo "$remote_ref is not $default_branch, and the CI gate runs the tests before a branch can merge"
  elif [[ ! $remote_sha =~ ^0+$ ]] && git cat-file -e "$remote_sha^{commit}" 2> /dev/null &&
    [[ -x $checkout/tools/docs-skip.sh ]] &&
    git diff --no-renames --name-only -z "$remote_sha" "$commit" -- | "$checkout/tools/docs-skip.sh" classify; then
    echo "the push to $remote_ref changes only files on the docs-only skip list"
  fi
}

verify() {
  local commit=$1 refs=$2 short remote_ref remote_sha reason tests=false
  local -a reasons=()
  short=$(git rev-parse --short "$commit")
  [[ -n $store ]] || store=$(pnpm store path)
  echo "pre-push: checking $short in a clean checkout of that commit"
  git worktree add --quiet --detach "$checkout" "$commit" < /dev/null
  step install "$short" pnpm install --frozen-lockfile --prefer-offline --store-dir "$store"
  step check "$short" pnpm run check
  while read -r remote_ref remote_sha; do
    reason=$(skip_reason "$commit" "$remote_ref" "$remote_sha")
    if [[ -z $reason ]]; then
      tests=true
    else
      reasons+=("$reason")
    fi
  done <<< "$refs"
  if [[ $tests == true ]]; then
    step test "$short" pnpm test
  else
    printf 'pre-push: tests skipped, because %s\n' "${reasons[@]}"
  fi
  git worktree remove --force "$checkout"
}

declare -A refs_of=()
commits=()
while read -r _local_ref local_sha remote_ref remote_sha; do
  [[ ! $local_sha =~ ^0+$ ]] || continue
  commit=$(git rev-parse --verify --quiet "$local_sha^{commit}") || continue
  has_new_commits "$commit" "$remote_ref" "$remote_sha" || continue
  [[ -n ${refs_of[$commit]:-} ]] || commits+=("$commit")
  refs_of[$commit]+="$remote_ref $remote_sha"$'\n'
done

for commit in "${commits[@]}"; do
  verify "$commit" "${refs_of[$commit]%$'\n'}"
done
