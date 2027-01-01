#!/usr/bin/env bash
set -euo pipefail

run="GitHub Actions ${GITHUB_RUN_ID:?}/"
message="${run}${GITHUB_RUN_ATTEMPT:?}"
worker=threadsift-live
database_name=threadsift-live
export CF_SEND_TELEMETRY=false

cf() {
  pnpm exec cf "$@"
}

stop() {
  echo "$1" >&2
  exit 1
}

deployments() {
  cf workers deployments list --worker "$worker" |
    jq -ces 'select(length == 1) | .[0].deployments | select(type == "array")'
}

single_version() {
  jq -ers 'select(length == 1) | .[0].versions | select(type == "array" and length == 1)
    | .[0] | select(.percentage == 100) | .version_id
    | select(test("^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$"))'
}

serving_version() {
  deployments | jq -c '.[0]' | single_version
}

check_session() {
  local attempt code
  for ((attempt=1; attempt<=11; attempt++)); do
    if code=$(curl --silent --output /dev/null --write-out '%{http_code}' --max-time 20 "$session_url") && [[ "$code" == 200 ]]; then
      return 0
    fi
    if ((attempt < 11)); then sleep 5; fi
  done
  return 1
}

databases=$(cf d1 list --name "$database_name") ||
  stop 'Nothing was deployed because cf could not list the D1 databases. This does not mean that a database is gone.'
database=$(jq -ers --arg name "$database_name" \
  'select(length == 1) | .[0] | map(select(.name == $name)) | select(length == 1) | .[0].uuid | strings' <<<"$databases") ||
  stop "Nothing was deployed because the D1 database $database_name was not found."

previous=$(deployments | jq -c '.[0]') && version=$(single_version <<<"$previous") || version=''

deploy_output=$(mktemp)
trap 'rm -f "$deploy_output"' EXIT
cf build --mode live
echo "Changing the database now. If this run stops before the deploy ends, the live Worker can be older than its database: run this job again."
cf d1 migrations apply "$database"
deploy_status=0
WRANGLER_OUTPUT_FILE_PATH="$deploy_output" cf deploy --prebuilt --mode live --force --message "$message" || deploy_status=$?
session_url=$(jq -ers 'map(select(.type == "deploy")) | select(length == 1) | .[0].targets[0]
  | select(test("^https://[A-Za-z0-9.-]+(:[0-9]+)?/?\\z")) | rtrimstr("/") + "/api/session"' "$deploy_output") ||
  stop 'Deploy was not checked and rollback was skipped because cf did not report a usable deploy target.'

if ((deploy_status == 0)); then
  if check_session; then exit 0; fi
  echo 'The deployed Worker did not pass the /api/session check.' >&2
else
  echo 'cf deploy failed. Checking whether this run went live.' >&2
fi

[[ -n "$version" ]] || stop 'Rollback skipped because the earlier Worker had no confirmed version serving all traffic.'
if ! jq -e --arg run "$run" '(.annotations["workers/message"] // "")
  | (startswith($run) or startswith("Rollback of " + $run)) | not' <<<"$previous" >/dev/null; then
  stop 'Rollback skipped because the earlier deployment could not be distinguished from this run.'
fi
latest=$(cf d1 query "$database" --sql \
  'SELECT CASE WHEN COUNT(*) = COUNT(unixepoch(applied_at)) THEN COALESCE(MAX(unixepoch(applied_at)), -1) END AS latest FROM d1_migrations' |
  jq -ers 'select(length == 1) | .[0] | select(type == "array" and length == 1) | .[0] | select(.success == true)
    | .results | select(type == "array" and length == 1) | .[0].latest | numbers') ||
  stop 'Rollback skipped because the latest D1 migration time could not be verified.'
jq -e --argjson latest "$latest" '.created_on | sub("\\.[0-9]+Z$"; "Z") | fromdateiso8601 > $latest' <<<"$previous" >/dev/null ||
  stop 'Rollback skipped because the earlier deployment could not be dated after the latest D1 migration.'

current=$(deployments |
  jq -ce --argjson previous "$previous" --arg message "$message" 'select(length >= 2)
    | select(($previous.id | type == "string" and length > 0) and .[1].id == $previous.id)
    | .[0] | select(.annotations["workers/message"] == $message)') &&
  active=$(single_version <<<"$current") && [[ "$active" != "$version" ]] ||
  stop 'Rollback skipped because the deployment history does not confirm this attempt immediately followed the recorded deployment.'

cf workers deployments create --worker "$worker" --bypass-deployment-checks --body "$(jq -nc \
  --arg version "$version" --arg message "Rollback of $message" \
  '{strategy: "percentage", versions: [{version_id: $version, percentage: 100}], annotations: {"workers/message": $message}}')"
restored=$(serving_version) && [[ "$restored" == "$version" ]] ||
  stop 'Rollback could not confirm that the recorded Worker version was restored.'
check_session || stop 'Restored the earlier version but /api/session did not answer 200.'
stop 'Restored the earlier Worker version and /api/session answered 200. The deployment failed.'
