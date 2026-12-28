#!/usr/bin/env bash
set -uo pipefail

warn() {
  echo "hooks:install: $*" >&2
}

ours() {
  [[ -L $1 && $(readlink "$1") == /nix/store/*-threadsift-$2 ]]
}

present() {
  [[ -e $1 || -L $1 ]]
}

install_hook() {
  local name=$1 target=$2
  local hook=$hooks/$name next=$hooks/.$name.$$
  if [[ -L $hook && $(readlink "$hook") == "$target" ]]; then
    return
  fi
  if present "$hook" && ! ours "$hook" "$name"; then
    warn "$hook was not written by this task, so it stays in place"
    return
  fi
  if ! ln -sfn "$target" "$next" || ! mv -fT "$next" "$hook"; then
    rm -f "$next"
    warn "could not install $hook"
    return
  fi
  if ! nix-store --add-root "$hook" --indirect --realise "$target" > /dev/null; then
    warn "$hook is installed, but no garbage collector root keeps $target"
  fi
}

if ! hooks=$(git rev-parse --path-format=absolute --git-path hooks 2> /dev/null); then
  warn "not a git checkout, so no hooks are installed"
  exit 0
fi
if ! mkdir -p "$hooks" 2> /dev/null; then
  warn "cannot create $hooks, so no hooks are installed"
  exit 0
fi
install_hook pre-commit "$1"
install_hook pre-push "$2"
exit 0
