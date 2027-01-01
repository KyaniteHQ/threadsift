import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempDisposableSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, it } from "vitest";

const REPOSITORY = join(import.meta.dirname, "..");

const DATABASE = "11111111-1111-4111-8111-111111111111";
const EARLIER = "22222222-2222-4222-8222-222222222222";
const OTHER = "44444444-4444-4444-8444-444444444444";
const FAILED = "33333333-3333-4333-8333-333333333333";

const FAKE_PNPM = String.raw`#!/bin/sh
echo "$*" >> "$CALLS"
deployment() {
  printf '{"id":"%s","created_on":"2026-12-25T10:00:00.5Z","annotations":{"workers/message":"%s"},"versions":[{"version_id":"%s","percentage":100}]}' "$@"
}
case "$*" in
  *"d1 list"*) [ -z "$BROKEN_LIST" ] || exit 1
    [ -z "$NO_DATABASE" ] || { echo '[]'; exit; }
    echo '[{"uuid":"other","name":"threadsift-old"},{"uuid":"${DATABASE}","name":"threadsift-live"}]' ;;
  *"d1 query"*) echo "[{\"success\":true,\"results\":[{\"latest\":$MIGRATED_AT}]}]" ;;
  *"deployments create"*) touch restored ;;
  *"deployments list"*)
    printf '{"deployments":['
    [ ! -e restored ] || { deployment c 'Rollback' ${EARLIER}; printf ,; }
    [ -z "$OTHER_DEPLOY" ] || [ ! -e live ] || { deployment d 'By hand' ${OTHER}; printf ,; }
    [ ! -e live ] || { deployment b 'GitHub Actions 1/1' ${FAILED}; printf ,; }
    deployment a 'GitHub Actions 0/1' ${EARLIER}
    printf ']}' ;;
  *"cf build"*) [ -z "$BROKEN_BUILD" ] || exit 1 ;;
  *"d1 migrations apply"*) [ -z "$BROKEN_MIGRATION" ] || exit 1 ;;
  *"cf deploy"*)
    [ "$BROKEN_DEPLOY" != "before it is live" ] || exit 1
    touch live
    [ -z "$WRANGLER_OUTPUT_FILE_PATH" ] ||
      echo '{"type":"deploy","targets":["https://live.example"]}' > "$WRANGLER_OUTPUT_FILE_PATH"
    [ -z "$BROKEN_DEPLOY" ] || exit 1 ;;
esac
`;

const HEALTHY = "#!/bin/sh\nprintf 200\n";
const HEALTHY_AFTER_ROLLBACK = "#!/bin/sh\n[ -e restored ] && printf 200 || printf 500\n";

function deployed(
  command: string,
  args: ReadonlyArray<string>,
  folder: string,
  {
    curl = HEALTHY,
    migratedAt = "2026-12-25T09:00:00Z",
    noDatabase = "",
    brokenList = "",
    otherDeploy = "",
    brokenBuild = "",
    brokenMigration = "",
    brokenDeploy = "",
  } = {},
) {
  const calls = join(folder, "calls");

  writeFileSync(join(folder, "pnpm"), FAKE_PNPM, { mode: 0o755 });
  writeFileSync(join(folder, "curl"), curl, { mode: 0o755 });
  writeFileSync(join(folder, "sleep"), "#!/bin/sh\n", { mode: 0o755 });

  const { status, stderr } = spawnSync(command, args, {
    cwd: folder,
    encoding: "utf8",
    env: {
      HOME: folder,
      CALLS: calls,
      NO_DATABASE: noDatabase,
      BROKEN_LIST: brokenList,
      OTHER_DEPLOY: otherDeploy,
      BROKEN_BUILD: brokenBuild,
      BROKEN_MIGRATION: brokenMigration,
      BROKEN_DEPLOY: brokenDeploy,
      MIGRATED_AT: String(Date.parse(migratedAt) / 1000),
      PATH: `${folder}:${process.env["PATH"] ?? ""}`,
      GITHUB_RUN_ID: "1",
      GITHUB_RUN_ATTEMPT: "1",
    },
  });
  const made = readFileSync(calls, "utf8").split("\n");
  const migrated = made.findIndex((call) => call.includes(`d1 migrations apply ${DATABASE}`));
  const built = made.findIndex((call) => call.includes("cf build"));
  const published = made.findIndex((call) => call.includes("cf deploy --prebuilt"));
  const restored = made.find((call) => call.includes("deployments create"));

  return { status, stderr, built, migrated, published, restored, made };
}

describe("a live deploy that cannot finish leaves the database as it is", () => {
  it("leaves the live database as it is when the build fails", () => {
    const { status, migrated, published } = live({ brokenBuild: "yes" });

    assert.equal(status, 1);
    assert.equal(migrated, -1);
    assert.equal(published, -1);
  });

  it("publishes nothing when a migration fails", () => {
    const { status, migrated, published } = live({ brokenMigration: "yes" });

    assert.equal(status, 1);
    assert.ok(migrated >= 0);
    assert.equal(published, -1);
  });

  it("stops before the live deploy when the live database is gone", () => {
    const { status, stderr, published } = live({ noDatabase: "yes" });

    assert.equal(status, 1);
    assert.match(stderr, /threadsift-live was not found/u);
    assert.equal(published, -1);
  });

  it("calls the live database lost only when Cloudflare answered without it", () => {
    const { status, stderr, built } = live({ brokenList: "yes" });

    assert.equal(status, 1);
    assert.match(stderr, /could not list the D1 databases/u);
    assert.doesNotMatch(stderr, /was not found/u);
    assert.equal(built, -1);
  });
});

function live(options?: Parameters<typeof deployed>[3]) {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-deploy-"));

  return deployed("bash", [join(REPOSITORY, "tools", "live-deploy.sh")], folder.path, options);
}

describe("the live deploy puts the earlier Worker back when the new one does not answer", () => {
  it("applies the D1 migrations first and leaves a Worker that answers", () => {
    const { status, stderr, built, migrated, published, restored, made } = live();

    assert.equal(status, 0, stderr);
    assert.ok(built >= 0 && built < migrated && migrated < published, made.join("\n"));
    assert.match(made[built] ?? "", / --mode live\b/u);
    assert.match(made[published] ?? "", / --mode live\b/u);
    assert.equal(restored, undefined);
  });

  it("fails and sends all traffic to the earlier version", () => {
    const { status, stderr, restored } = live({ curl: HEALTHY_AFTER_ROLLBACK });

    assert.equal(status, 1);
    assert.match(stderr, /Restored the earlier Worker version and \/api\/session answered 200/u);
    assert.match(restored ?? "", new RegExp(`"version_id":"${EARLIER}","percentage":100`, "u"));
  });

  it("fails, and puts nothing back, when the deploy itself fails before the new Worker is live", () => {
    const { status, stderr, published, restored } = live({ brokenDeploy: "before it is live" });

    assert.equal(status, 1);
    assert.ok(published >= 0);
    assert.match(stderr, /cf did not report a usable deploy target/u);
    assert.equal(restored, undefined);
  });

  it("puts the earlier version back when the deploy fails after the new Worker is live, although that one answers", () => {
    const { status, stderr, restored } = live({ brokenDeploy: "after it is live" });

    assert.equal(status, 1);
    assert.match(stderr, /cf deploy failed/u);
    assert.match(restored ?? "", new RegExp(`"version_id":"${EARLIER}","percentage":100`, "u"));
  });

  it("does not undo a deployment that somebody else made meanwhile", () => {
    const { status, stderr, restored } = live({ curl: HEALTHY_AFTER_ROLLBACK, otherDeploy: "yes" });

    assert.equal(status, 1);
    assert.match(stderr, /does not confirm this attempt immediately followed/u);
    assert.equal(restored, undefined);
  });

  it("does not go back past a migration, because the earlier code may not read the new schema", () => {
    const { status, stderr, restored } = live({
      curl: HEALTHY_AFTER_ROLLBACK,
      migratedAt: "2026-12-25T11:00:00Z",
    });

    assert.equal(status, 1);
    assert.match(stderr, /could not be dated after the latest D1 migration/u);
    assert.equal(restored, undefined);
  });
});
