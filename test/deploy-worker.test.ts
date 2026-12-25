import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempDisposableSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, it } from "vitest";

const REPOSITORY = join(import.meta.dirname, "..");

const KEY = "ab".repeat(32);
const USABLE = { THREADSIFT_SECRET_KEY: KEY, SETUP_CODE: "s".repeat(32) } as const;

const KEY_RULE = "THREADSIFT_SECRET_KEY must be 64 hex characters";
const SETUP_RULE = "SETUP_CODE must be at least 32 characters";
const RESET_RULE = "OWNER_RESET_CODE must be at least 32 characters";

const REFUSED = [
  {
    name: "a short key, setup code and reset code",
    secrets: {
      THREADSIFT_SECRET_KEY: KEY.slice(1),
      SETUP_CODE: "s".repeat(31),
      OWNER_RESET_CODE: "r".repeat(31),
    },
    rules: [KEY_RULE, SETUP_RULE, RESET_RULE],
  },
];

function dryRun(secrets: Readonly<Record<string, string>>) {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-deploy-secrets-"));
  const path = join(folder.path, "secrets.json");

  writeFileSync(path, JSON.stringify(secrets));

  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    ["tools/deploy-worker.ts", "--dry-run", "--secrets-file", path],
    { cwd: REPOSITORY, encoding: "utf8", env: { HOME: folder.path, PATH: "" } },
  );

  return { status, stdout, stderr, path };
}

describe("the deploy tool refuses a secrets file the Instance could not use, before it builds or deploys", () => {
  for (const { name, secrets, rules } of REFUSED) {
    it(`stops for ${name} and names each broken rule`, () => {
      const { path, ...result } = dryRun(secrets);

      assert.deepEqual(result, {
        status: 1,
        stdout: "",
        stderr: `Unusable secrets in ${path}: ${rules.join("; ")}.\n`,
      });
    });
  }
});

const DATABASE = "11111111-1111-4111-8111-111111111111";
const EARLIER = "22222222-2222-4222-8222-222222222222";
const OTHER = "44444444-4444-4444-8444-444444444444";
const FAILED = "33333333-3333-4333-8333-333333333333";

const FAKE_PNPM = String.raw`#!/bin/sh
echo "$* secrets=$THREADSIFT_SUPPLIED_SECRETS" >> "$CALLS"
deployment() {
  printf '{"id":"%s","created_on":"2026-12-25T10:00:00.5Z","annotations":{"workers/message":"%s"},"versions":[{"version_id":"%s","percentage":100}]}' "$@"
}
case "$*" in
  *"secrets list"*)
    [ -z "$NO_WORKER" ] || { echo '{"error":{"errors":[{"code":10007}]}}' >&2; exit 1; }
    echo '[]' ;;
  *"d1 create"*) echo '{"uuid":"${DATABASE}"}' ;;
  *"d1 list"*) [ -z "$NO_DATABASE" ] || { echo '[]'; exit; }
    echo '[{"uuid":"other","name":"threadsift-old"},{"uuid":"${DATABASE}","name":"threadsift"},{"uuid":"${DATABASE}","name":"threadsift-live"}]' ;;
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
  *--dry-run*) ;;
  *"cf deploy"*)
    touch live
    [ -z "$WRANGLER_OUTPUT_FILE_PATH" ] ||
      echo '{"type":"deploy","targets":["https://live.example"]}' > "$WRANGLER_OUTPUT_FILE_PATH" ;;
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
    noWorker = "",
    otherDeploy = "",
    brokenBuild = "",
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
      NO_WORKER: noWorker,
      OTHER_DEPLOY: otherDeploy,
      BROKEN_BUILD: brokenBuild,
      MIGRATED_AT: String(Date.parse(migratedAt) / 1000),
      PATH: `${folder}:${process.env["PATH"] ?? ""}`,
      GITHUB_RUN_ID: "1",
      GITHUB_RUN_ATTEMPT: "1",
    },
  });
  const made = readFileSync(calls, "utf8").split("\n");
  const migrated = made.findIndex((call) => call.includes(`d1 migrations apply ${DATABASE}`));
  const built = made.findIndex((call) => call.includes("cf build"));
  const published = made.findIndex(
    (call) => call.includes("cf deploy --prebuilt") && !call.includes("--dry-run"),
  );
  const restored = made.find((call) => call.includes("deployments create"));

  return { status, stderr, built, migrated, published, restored, made };
}

describe("a Worker deploy brings the database up to date before the new code serves it", () => {
  it("applies the D1 migrations before it deploys with pnpm run deploy, and uploads each supplied secret", () => {
    using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-deploy-"));
    const secrets = join(folder.path, "secrets.json");

    writeFileSync(secrets, JSON.stringify({ ...USABLE, OWNER_RESET_CODE: "r".repeat(32) }));

    const { status, stderr, built, migrated, published, made } = deployed(
      process.execPath,
      [join(REPOSITORY, "tools", "deploy-worker.ts"), "--secrets-file", secrets],
      folder.path,
    );

    assert.equal(status, 0, stderr);
    assert.ok(built >= 0 && built < migrated && migrated < published, made.join("\n"));
    assert.match(made[built] ?? "", /secrets=.*\bOWNER_RESET_CODE\b/u);
  });

  it("creates the database of a first install and migrates it before the deploy", () => {
    using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-deploy-"));
    const secrets = join(folder.path, "secrets.json");

    writeFileSync(secrets, JSON.stringify(USABLE));

    const { status, stderr, migrated, published, made } = deployed(
      process.execPath,
      [join(REPOSITORY, "tools", "deploy-worker.ts"), "--secrets-file", secrets],
      folder.path,
      { noDatabase: "yes", noWorker: "yes" },
    );
    const created = made.findIndex((call) => call.includes("d1 create --name threadsift"));

    assert.equal(status, 0, stderr);
    assert.ok(created >= 0 && created < migrated && migrated < published);
  });

  it("stops when the Worker exists without its database, so a wrong name does not start an empty library", () => {
    using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-deploy-"));
    const secrets = join(folder.path, "secrets.json");

    writeFileSync(secrets, JSON.stringify(USABLE));

    const { status, stderr, published, made } = deployed(
      process.execPath,
      [join(REPOSITORY, "tools", "deploy-worker.ts"), "--secrets-file", secrets],
      folder.path,
      { noDatabase: "yes" },
    );

    assert.equal(status, 1);
    assert.match(stderr, /exists, but its D1 database threadsift does not/u);
    assert.equal(published, -1);
    assert.ok(!made.some((call) => call.includes("d1 create")));
  });

  it("leaves the database as it is when the build of pnpm run deploy fails", () => {
    using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-deploy-"));
    const secrets = join(folder.path, "secrets.json");

    writeFileSync(secrets, JSON.stringify(USABLE));

    const { status, migrated, published } = deployed(
      process.execPath,
      [join(REPOSITORY, "tools", "deploy-worker.ts"), "--secrets-file", secrets],
      folder.path,
      { brokenBuild: "yes" },
    );

    assert.equal(status, 1);
    assert.equal(migrated, -1);
    assert.equal(published, -1);
  });

  it("leaves the live database as it is when the build fails", () => {
    const { status, migrated, published } = live({ brokenBuild: "yes" });

    assert.equal(status, 1);
    assert.equal(migrated, -1);
    assert.equal(published, -1);
  });

  it("stops before the live deploy when the live database is gone", () => {
    const { status, published } = live({ noDatabase: "yes" });

    assert.equal(status, 1);
    assert.equal(published, -1);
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
    assert.match(made[built] ?? "", / --mode live /u);
    assert.match(made[published] ?? "", / --mode live /u);
    assert.equal(restored, undefined);
  });

  it("fails and sends all traffic to the earlier version", () => {
    const { status, stderr, restored } = live({ curl: HEALTHY_AFTER_ROLLBACK });

    assert.equal(status, 1);
    assert.match(stderr, /Restored the earlier Worker version and \/api\/session answered 200/u);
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
