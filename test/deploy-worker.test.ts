import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempDisposableSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

const REPOSITORY = join(import.meta.dirname, "..");

const KEY = "ab".repeat(32);

const USABLE = { THREADSIFT_SECRET_KEY: KEY, SETUP_CODE: "s".repeat(32) } as const;

const KEY_RULE = "THREADSIFT_SECRET_KEY must be 64 hex characters";
const SETUP_RULE = "SETUP_CODE must be at least 32 characters";
const RESET_RULE = "OWNER_RESET_CODE must be at least 32 characters";
const FLAG_RULE = "THREADSIFT_OPENROUTER_MAX_PRICE_ZERO must be true or false";

const REFUSED = [
  {
    name: "a key one character short",
    secrets: { ...USABLE, THREADSIFT_SECRET_KEY: KEY.slice(1) },
    rules: [KEY_RULE],
  },
  {
    name: "a key with a character that is not hex",
    secrets: { ...USABLE, THREADSIFT_SECRET_KEY: `${KEY.slice(1)}g` },
    rules: [KEY_RULE],
  },
  {
    name: "a key one character too long",
    secrets: { ...USABLE, THREADSIFT_SECRET_KEY: `${KEY}a` },
    rules: [KEY_RULE],
  },
  {
    name: "an empty setup code",
    secrets: { ...USABLE, SETUP_CODE: "" },
    rules: ["SETUP_CODE is empty"],
  },
  {
    name: "an empty key",
    secrets: { ...USABLE, THREADSIFT_SECRET_KEY: "" },
    rules: ["THREADSIFT_SECRET_KEY is empty"],
  },
  {
    name: "a setup code of 31 characters",
    secrets: { ...USABLE, SETUP_CODE: "s".repeat(31) },
    rules: [SETUP_RULE],
  },
  {
    name: "a reset code of 31 characters",
    secrets: { ...USABLE, OWNER_RESET_CODE: "r".repeat(31) },
    rules: [RESET_RULE],
  },
  ...(["true", "false"] as const).map((flag) => ({
    name: `a short reset code beside the price flag value ${flag}`,
    secrets: {
      ...USABLE,
      OWNER_RESET_CODE: "r".repeat(31),
      THREADSIFT_OPENROUTER_MAX_PRICE_ZERO: flag,
    },
    rules: [RESET_RULE],
  })),
  {
    name: "a reset code of 32 characters beside a price flag that is no flag value",
    secrets: {
      ...USABLE,
      OWNER_RESET_CODE: "r".repeat(32),
      THREADSIFT_OPENROUTER_MAX_PRICE_ZERO: "yes",
    },
    rules: [FLAG_RULE],
  },
  {
    name: "every rule broken at once",
    secrets: {
      THREADSIFT_DEMO_MODE: "yes",
      THREADSIFT_SECRET_KEY: "",
      SETUP_CODE: "short",
      OWNER_RESET_CODE: "short",
      THREADSIFT_OPENROUTER_MAX_PRICE_ZERO: "yes",
    },
    rules: [
      "THREADSIFT_SECRET_KEY is empty",
      SETUP_RULE,
      RESET_RULE,
      FLAG_RULE,
      "THREADSIFT_DEMO_MODE must be true or false",
    ],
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

const FAKE_PNPM = [
  "#!/bin/sh",
  'echo "$*" >> "$CALLS"',
  'case "$*" in',
  "  *'deployments status'*) exit 1 ;;",
  "  *--dry-run*) ;;",
  '  *"wrangler deploy"* | *" deploy --keep-vars"*)',
  '    [ -z "$WRANGLER_OUTPUT_FILE_PATH" ] ||',
  `      echo '{"type":"deploy","targets":["https://live.example"]}' > "$WRANGLER_OUTPUT_FILE_PATH" ;;`,
  "esac",
].join("\n");

function deployed(command: string, args: ReadonlyArray<string>, folder: string) {
  const calls = join(folder, "calls");

  writeFileSync(join(folder, "pnpm"), FAKE_PNPM, { mode: 0o755 });
  writeFileSync(join(folder, "curl"), "#!/bin/sh\nprintf 200\n", { mode: 0o755 });

  const { status, stderr } = spawnSync(command, args, {
    cwd: folder,
    encoding: "utf8",
    env: {
      HOME: folder,
      CALLS: calls,
      PATH: `${folder}:${process.env["PATH"] ?? ""}`,
      GITHUB_RUN_ID: "1",
      GITHUB_RUN_ATTEMPT: "1",
    },
  });

  assert.equal(status, 0, stderr);

  const made = readFileSync(calls, "utf8").split("\n");
  const migrated = made.findIndex((call) => call.includes("d1 migrations apply DB --remote"));
  const published = made.findIndex(
    (call) => call.includes("deploy --keep-vars") && !call.includes("--dry-run"),
  );

  return { migrated, published, made };
}

describe("a Worker deploy brings the database up to date before the new code serves it", () => {
  it("applies the D1 migrations before it deploys with pnpm run deploy, also for a database named by its id", () => {
    using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-deploy-"));
    const secrets = join(folder.path, "secrets.json");

    writeFileSync(secrets, JSON.stringify(USABLE));
    writeFileSync(
      join(folder.path, "wrangler.jsonc"),
      JSON.stringify({
        name: "threadsift",
        d1_databases: [{ binding: "DB", database_name: "copy", database_id: "0".repeat(32) }],
      }),
    );

    const { migrated, published } = deployed(
      process.execPath,
      [join(REPOSITORY, "tools", "deploy-worker.ts"), "--secrets-file", secrets],
      folder.path,
    );

    assert.ok(migrated >= 0 && migrated < published, `${String(migrated)} ${String(published)}`);
  });

  it("applies the D1 migrations before it deploys the live Worker", () => {
    using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-deploy-"));
    const { migrated, published, made } = deployed(
      "bash",
      [join(REPOSITORY, "tools", "live-deploy.sh")],
      folder.path,
    );

    assert.ok(migrated >= 0 && migrated < published, `${String(migrated)} ${String(published)}`);
    assert.match(made[migrated] ?? "", / --env live(?: |$)/u);
    assert.match(made[published] ?? "", / --env live(?: |$)/u);
  });
});
