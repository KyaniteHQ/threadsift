#!/usr/bin/env bash
set -uo pipefail

unset GIT_DIR GIT_WORK_TREE GIT_COMMON_DIR
input=$(cat)
project=$(realpath "${CLAUDE_PROJECT_DIR:?}")
cd "$project" || exit 1

if ! command -v node >/dev/null; then
  if ! command -v direnv >/dev/null; then
    echo "lint-fix: node is not on PATH and direnv is not installed; open the session from the devenv shell" >&2
    exit 1
  fi
  direnv_log=$(mktemp)
  trap 'unlink "$direnv_log"' EXIT
  env_script=$(direnv export bash 2>"$direnv_log") || {
    echo "lint-fix: direnv could not load $project/.envrc:" >&2
    cat "$direnv_log" >&2
    exit 1
  }
  eval "$env_script"
fi

file=$(node -e 'process.stdout.write(JSON.parse(require("node:fs").readFileSync(0, "utf8")).tool_input?.file_path ?? "")' <<<"$input") || exit 1
[[ -n $file && -f $file ]] || exit 0
real=$(realpath "$file")
checkout=$(git -C "$(dirname "$real")" rev-parse --show-toplevel 2>/dev/null) || exit 0
common_of() { realpath "$(git -C "$1" rev-parse --path-format=absolute --git-common-dir)"; }
[[ $(common_of "$checkout") == "$(common_of "$project")" ]] || exit 0
cd "$checkout" || exit 1
[[ -x node_modules/.bin/oxlint ]] || exit 0
rel=${real#"$checkout"/}

without_unfinished_edit_errors() {
  local missing='typescript\(TS(2304|2305|2307|2503|2552|2724|18004)\)'
  local pending="eslint\\(no-unused-vars\\)|typescript\\(TS(6133|6192|6196)\\)|$missing"
  ! grep -qE "^[^:]+:[0-9]+:[0-9]+: (error|warning) $missing" <<<"$1" || pending+='|typescript\((no-unsafe-|no-redundant-type-constituents\))'
  grep -vE "^[^:]+:[0-9]+:[0-9]+: (error|warning) ($pending)" <<<"$1"
}

lint=$(./node_modules/.bin/oxlint --fix --format=agent --no-error-on-unmatched-pattern "$rel" 2>&1)
lint_status=$?
fmt=$(./node_modules/.bin/oxfmt --no-error-on-unmatched-pattern "$rel" 2>&1)
fmt_status=$?

case $lint_status in
  0 | 1) ;;
  *)
    printf 'lint-fix: oxlint exited %s on %s:\n%s\n' "$lint_status" "$rel" "$lint" >&2
    exit 1
    ;;
esac

if ((lint_status == 1)); then
  lint=$(without_unfinished_edit_errors "$lint") || lint_status=0
fi
if ((lint_status == 0 && fmt_status == 0)); then exit 0; fi
((lint_status == 0)) || printf '%s\n' "$lint" >&2
((fmt_status == 0)) || printf 'oxfmt could not format %s:\n%s\n' "$rel" "$fmt" >&2
exit 2
