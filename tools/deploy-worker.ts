import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { z } from "zod";

import names from "../cloudflare.names.json" with { type: "json" };
import { shortOperatorCodes } from "../src/core/contract/setup-code.ts";
import { SECRET_KEY_PATTERN } from "../src/core/kernel/sealed-secret.ts";
import { FlagSchema, settingVariablesOf } from "../src/targets/shared/settings.ts";

const REQUIRED_SECRETS = ["THREADSIFT_SECRET_KEY", "SETUP_CODE"] as const;
const CF = ["exec", "cf"];
const WORKER_NOT_FOUND = '"code":10007';
const SecretsSchema = z.record(z.string(), z.string());
const { values } = parseArgs({
  options: { "secrets-file": { type: "string" }, "dry-run": { type: "boolean" } },
});
const DatabasesSchema = z.array(z.object({ uuid: z.string(), name: z.string() }));
const StoredSecretsSchema = z.array(z.object({ name: z.string() }));
const DatabaseSchema = z.object({ uuid: z.string() });

class DeployError extends Error {}

function unusableSecrets(secrets: Readonly<z.infer<typeof SecretsSchema>>): ReadonlyArray<string> {
  const set = settingVariablesOf(secrets);
  const key = set.THREADSIFT_SECRET_KEY;
  const flags = ["THREADSIFT_OPENROUTER_MAX_PRICE_ZERO", "THREADSIFT_DEMO_MODE"] as const;

  return [
    ...REQUIRED_SECRETS.flatMap((name) => (secrets[name] === "" ? [`${name} is empty`] : [])),
    ...(key === undefined || SECRET_KEY_PATTERN.test(key)
      ? []
      : ["THREADSIFT_SECRET_KEY must be 64 hex characters"]),
    ...shortOperatorCodes(set),
    ...flags.flatMap((name) =>
      set[name] === undefined || FlagSchema.safeParse(set[name]).success
        ? []
        : [`${name} must be ${Object.values(FlagSchema.enum).join(" or ")}`],
    ),
  ];
}

function secretsOf(path: string): z.infer<typeof SecretsSchema> {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    throw new DeployError(`Cannot read secrets file ${path}. Check its path and read permissions.`);
  }

  const invalid = `Invalid JSON secrets file ${path}. Use {"THREADSIFT_SECRET_KEY":"<64 hex characters>","SETUP_CODE":"<setup code>"}.`;
  try {
    const secrets = SecretsSchema.safeParse(JSON.parse(text));
    if (!secrets.success) throw new DeployError(invalid);
    const unusable = unusableSecrets(secrets.data);
    if (unusable.length > 0) {
      throw new DeployError(`Unusable secrets in ${path}: ${unusable.join("; ")}.`);
    }
    return secrets.data;
  } catch (error) {
    if (error instanceof DeployError) throw error;
    throw new DeployError(invalid);
  }
}

function pnpm(
  args: ReadonlyArray<string>,
  {
    capture = false,
    expectedError = null,
    env = {},
  }: Readonly<{
    capture?: boolean;
    expectedError?: string | null;
    env?: Readonly<Record<string, string>>;
  }> = {},
): string | null {
  const result = spawnSync("pnpm", args, {
    encoding: "utf8",
    env: { ...process.env, CF_SEND_TELEMETRY: "false", ...env },
    stdio: ["ignore", capture ? "pipe" : "inherit", capture ? "pipe" : "inherit"],
  });
  if (result.error) {
    throw new DeployError("Cannot start pnpm. Check that pnpm is installed and on PATH.");
  }
  if (result.status !== 0) {
    if (expectedError !== null && result.stderr.includes(expectedError)) return null;
    process.stderr.write(`${result.stdout ?? ""}${result.stderr ?? ""}`);
    process.exit(result.status ?? 1);
  }
  return result.stdout ?? "";
}

function cfJson<Answer>(schema: z.ZodType<Answer>, args: ReadonlyArray<string>): Answer {
  return schema.parse(JSON.parse(pnpm([...CF, ...args], { capture: true }) ?? "null"));
}

function storedSecrets(): ReadonlyArray<string> | null {
  const answer = pnpm([...CF, "workers", "secrets", "list", "--worker", names.worker], {
    capture: true,
    expectedError: WORKER_NOT_FOUND,
  });

  return answer === null
    ? null
    : StoredSecretsSchema.parse(JSON.parse(answer)).map(({ name }) => name);
}

function databaseId(): string {
  const databases = cfJson(DatabasesSchema, ["d1", "list", "--name", names.database]);
  const existing = databases.find(({ name }) => name === names.database);

  if (existing !== undefined) return existing.uuid;
  if (storedSecrets() !== null) {
    throw new DeployError(
      `The Worker ${names.worker} exists, but its D1 database ${names.database} does not. Correct the names in cloudflare.names.json.`,
    );
  }

  return cfJson(DatabaseSchema, ["d1", "create", "--name", names.database]).uuid;
}

function checkSecrets(supplied: Readonly<z.infer<typeof SecretsSchema>>): void {
  const missing = REQUIRED_SECRETS.filter((name) => supplied[name] === undefined);
  if (missing.length === 0) return;
  if (values["dry-run"] === true) {
    throw new DeployError(
      `Cannot verify inherited secrets in --dry-run: ${missing.join(", ")}. Supply them with --secrets-file for an offline check.`,
    );
  }
  const stored = storedSecrets();
  const absent = missing.filter((name) => stored?.includes(name) !== true);
  if (absent.length > 0) {
    throw new DeployError(
      `Missing required secrets: ${absent.join(", ")}. Supply them with --secrets-file.`,
    );
  }
}

function deploy(): void {
  const secretsFile = values["secrets-file"];
  const supplied = secretsFile === undefined ? {} : secretsOf(secretsFile);
  checkSecrets(supplied);

  const deployArgs = [
    ...CF,
    "deploy",
    "--prebuilt",
    "--force",
    ...(secretsFile === undefined ? [] : ["--secrets-file", secretsFile]),
  ];
  const env = { THREADSIFT_SUPPLIED_SECRETS: Object.keys(supplied).join(" ") };
  pnpm(["run", "build"]);
  pnpm([...CF, "build"], { env });
  pnpm([...deployArgs, "--dry-run"], { env });
  if (values["dry-run"] === true) return;

  pnpm([...CF, "d1", "migrations", "apply", databaseId()]);
  pnpm(deployArgs, { env });
}

try {
  deploy();
} catch (error) {
  if (!(error instanceof DeployError)) throw error;
  process.stderr.write(`${error.message}\n`);
  process.exit(1);
}
