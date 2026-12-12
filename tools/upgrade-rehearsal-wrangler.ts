import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, openSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const WRANGLER = resolve(import.meta.dirname, "..", "node_modules", ".bin", "wrangler");

const POLL_MS = 15;

const MAX_OUTPUT_BYTES = 1 << 30;

const KILL_DEADLINE_MS = 120_000;

const DATABASE_ID = "00000000-0000-0000-0000-000000000000";

export interface Place {
  readonly dir: string;
  readonly state: string;
}

export interface Ran {
  readonly status: number;
  readonly output: string;
  readonly ms: number;
}

function guarded(place: Readonly<Place>, args: ReadonlyArray<string>): void {
  const local = args.includes("--local");
  const persist = args[args.indexOf("--persist-to") + 1] ?? "";
  const outside = relative(place.dir, resolve(persist)).startsWith("..");
  const remote = args.some((arg) => ["--remote", "--env", "-e", "--preview"].includes(arg));

  if (!local || outside || remote) {
    throw new Error(`refusing a wrangler call that could leave ${place.dir}`);
  }
}

function environment(place: Readonly<Place>) {
  const home = join(place.dir, "home");

  mkdirSync(home, { recursive: true });

  return {
    PATH: process.env["PATH"] ?? "",
    HOME: home,
    XDG_CONFIG_HOME: join(home, ".config"),
    CI: "1",
    WRANGLER_SEND_METRICS: "false",
  };
}

export function configFor(place: Readonly<Place>, migrations: string, name: string): string {
  const file = join(place.dir, `wrangler-${name}.jsonc`);

  writeFileSync(
    file,
    JSON.stringify({
      name: "rehearsal",
      compatibility_date: "2026-11-19",
      d1_databases: [
        {
          binding: "DB",
          database_name: "rehearsal",
          database_id: DATABASE_ID,
          migrations_dir: migrations,
        },
      ],
    }),
  );

  return file;
}

function localArguments(
  place: Readonly<Place>,
  config: string,
  rest: ReadonlyArray<string>,
): ReadonlyArray<string> {
  return ["d1", ...rest, "--local", "--persist-to", place.state, "--config", config];
}

export function wrangler(place: Readonly<Place>, config: string, rest: ReadonlyArray<string>): Ran {
  const args = localArguments(place, config, rest);
  const started = performance.now();

  guarded(place, args);
  const result = spawnSync(WRANGLER, args, {
    encoding: "utf8",
    env: environment(place),
    maxBuffer: MAX_OUTPUT_BYTES,
  });

  return {
    status: result.status ?? -1,
    output: `${result.stdout}${result.stderr}`,
    ms: performance.now() - started,
  };
}

export function sqliteOf(place: Readonly<Place>): string {
  const folder = join(place.state, "v3", "d1", "miniflare-D1DatabaseObject");
  const files = readdirSync(folder).filter(
    (name) => name.endsWith(".sqlite") && name !== "metadata.sqlite",
  );

  if (files.length !== 1) throw new Error(`expected one local D1 database in ${folder}`);

  return join(folder, files[0] ?? "");
}

export interface Kill {
  readonly killed: boolean;
  readonly detail: string;
}

export async function killedAfterFiles(
  place: Readonly<Place>,
  config: string,
  files: number,
): Promise<Kill> {
  const args = localArguments(place, config, ["migrations", "apply", "DB"]);
  const log = join(place.dir, "killed-apply.log");

  guarded(place, args);
  const child = spawn(WRANGLER, args, {
    detached: true,
    stdio: ["ignore", openSync(log, "w"), openSync(log, "a")],
    env: environment(place),
  });
  const deadline = Date.now() + KILL_DEADLINE_MS;
  let seen = 0;

  while (child.exitCode === null && child.signalCode === null && Date.now() < deadline) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- The ledger is polled every few milliseconds until it reaches the kill point.
    await sleep(POLL_MS);
    seen = filesDone(log);

    if (seen >= files && child.pid !== undefined) {
      process.kill(-child.pid, "SIGKILL");
      // oxlint-disable-next-line eslint/no-await-in-loop -- The process group must be gone before the state is read.
      await sleep(500);

      return { killed: true, detail: `killed after ${String(seen)} files were reported done` };
    }
  }

  if (child.exitCode === null && child.pid !== undefined) {
    process.kill(-child.pid, "SIGKILL");
  }

  return {
    killed: false,
    detail: `Wrangler ended with ${String(child.exitCode)} after ${String(seen)} files were reported done: ${readFileSync(log, "utf8").slice(-300)}`,
  };
}

function filesDone(log: string): number {
  return readFileSync(log, "utf8").split("commands executed successfully").length - 1;
}
