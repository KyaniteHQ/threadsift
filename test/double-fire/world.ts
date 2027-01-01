import {
  mkdirSync,
  mkdtempDisposableSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { vi } from "vitest";
import { z } from "zod";

import { abandonRunning, runJob, startNextDue } from "../../src/core/compose/jobs.ts";
import { scheduledTick } from "../../src/core/compose/tick.ts";
import { OPENING_REQUESTS } from "../../src/core/contract/request-waits.ts";
import {
  RESTORE_DIRECTORY_ENTRIES,
  RESTORE_ROW_BYTES,
} from "../../src/core/contract/restore-contract.ts";
import { HOUR_MS, MINUTE_MS } from "../../src/core/contract/time-units.ts";
import type { Ports } from "../../src/core/kernel/ports.ts";
import { logRecovery } from "../../src/features/access/core/log-recovery.ts";
import { createApp } from "../../src/http/app.ts";
import { dataFileStore } from "../../src/targets/node/file-store.ts";
import { threadPageReader } from "../../src/targets/node/page-reader.ts";
import { portsOf } from "../../src/targets/shared/ports.ts";
import type { TargetAdapters } from "../../src/targets/shared/ports.ts";
import { settingsOf } from "../../src/targets/shared/settings.ts";
import type { SettingVariables } from "../../src/targets/shared/settings.ts";
import { workerAdapters } from "../../src/targets/worker/ports.ts";
import { instanceDatabase } from "../instance-database.ts";
import type { Json } from "./facts.ts";
import {
  countedPages,
  cryptoCountsFor,
  gatedBinding,
  gatedConnection,
  gatedFiles,
  gatedNetwork,
  standInPictures,
  standInProgram,
} from "./gates.ts";
import { LocalCloudflare, filesIn } from "./local-cloudflare.ts";
import { BotTaskSchema, Outside } from "./outside.ts";
import type { OutsideState } from "./outside.ts";
import { Stage, pickFrom } from "./stage.ts";
import type { Random } from "./stage.ts";

export type Target = "container" | "cloudflare";

export const ORIGIN = "https://instance.test";

export const SETUP_CODE = "s".repeat(32);

export const RESET_CODE = "r".repeat(32);

const START = Date.UTC(2027, 2, 1, 10);

const VARIABLES: SettingVariables = {
  SETUP_CODE,
  OWNER_RESET_CODE: RESET_CODE,
  THREADSIFT_SECRET_KEY: "0".repeat(64),
  THREADSIFT_PUBLIC_ORIGIN: ORIGIN,
  THREADSIFT_X_API_ORIGIN: "https://x-api.test",
  THREADSIFT_BOT_RELEASE_ORIGIN: "https://bot-release.test",
};

const COPY_VARIABLES: SettingVariables = {
  THREADSIFT_BACKUP_ENDPOINT: "https://bucket.test",
  THREADSIFT_BACKUP_BUCKET: "copies",
  THREADSIFT_BACKUP_ACCESS_KEY_ID: "copy-key-id",
  THREADSIFT_BACKUP_SECRET_ACCESS_KEY: "copy-secret-key",
};

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const STORM_FAULTS = ["die-before", "die-after", "lose-answer"] as const;

const CLAIM_WAIT_MS = 1000;

const MOST_ROUNDS = 400;

const QUICK_ROUNDS = 90;

const AFTER_THE_END_MS = 72 * HOUR_MS;

export interface Loose {
  readonly why: string;
  readonly line: RegExp;
}

export interface Telling extends Loose {
  readonly sql: string;
}

interface WorldOptions {
  readonly copies?: boolean | undefined;
  readonly pictures?: boolean | undefined;
}

interface Who {
  readonly cookie: string | null;
  readonly library: string | null;
}

interface Message {
  readonly jobId: number;
  readonly dueAt: number;
}

export interface Snapshot {
  readonly database: Uint8Array;
  readonly files: ReadonlyMap<string, Uint8Array>;
  readonly outside: OutsideState;
  readonly messages: ReadonlyArray<Message>;
  readonly now: number;
  readonly who: Who;
  readonly copies: boolean;
}

export interface Answer {
  readonly status: number;
  readonly body: string;
}

const RowsSchema = z.array(z.record(z.string(), z.union([z.string(), z.number(), z.null()])));

export type Row = z.infer<typeof RowsSchema>[number];

interface Stored {
  readonly adapters: Pick<TargetAdapters, "db" | "files" | "limits">;
  readonly reads: (queries: ReadonlyArray<string>) => Promise<ReadonlyArray<ReadonlyArray<Row>>>;
  readonly exec: (sql: string) => Promise<void>;
  readonly files: () => Promise<ReadonlyMap<string, Uint8Array>>;
  readonly snapshot: () => Uint8Array;
  readonly close: () => void;
}

const pages = threadPageReader();

let runtime: LocalCloudflare | null = null;

export async function stopRuntimes(): Promise<void> {
  const started = runtime;

  runtime = null;
  pages.stop();
  await started?.stop();
}

function filesUnder(folder: string): ReadonlyMap<string, Uint8Array> {
  mkdirSync(folder, { recursive: true });

  return new Map(
    readdirSync(folder, { withFileTypes: true, recursive: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .map((file) => [relative(folder, file), readFileSync(file)]),
  );
}

function container(stage: Stage, from: Snapshot | null): Stored {
  const database = instanceDatabase(from?.database);
  const folder = join(database.dataDir, "files");

  for (const [key, bytes] of from?.files ?? []) {
    mkdirSync(dirname(join(folder, key)), { recursive: true });
    writeFileSync(join(folder, key), bytes);
  }

  const direct = new DatabaseSync(database.file);

  return {
    adapters: {
      db: gatedConnection(stage, database.db),
      files: dataFileStore(database.dataDir),
      limits: {
        configHome: "environment",
        openingRequestLimit: OPENING_REQUESTS.container,
        restoreRowLimit: RESTORE_ROW_BYTES.container,
        restoreEntryLimit: RESTORE_DIRECTORY_ENTRIES.container,
        startedAt: 0,
      },
    },
    reads: (queries) =>
      Promise.resolve(queries.map((sql) => RowsSchema.parse(direct.prepare(sql).all()))),
    exec: (sql) => {
      direct.exec(sql);

      return Promise.resolve();
    },
    files: () => Promise.resolve(filesUnder(folder)),
    snapshot: () => {
      const copy = join(dirname(database.file), "snapshot.db");

      rmSync(copy, { force: true });
      direct.exec(`vacuum into '${copy}'`);

      return readFileSync(copy);
    },
    close: () => {
      direct.close();
      database[Symbol.dispose]();
    },
  };
}

async function cloudflare(stage: Stage, from: Snapshot): Promise<Stored> {
  using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-double-fire-"));
  const file = join(folder.path, "snapshot.db");

  writeFileSync(file, from.database);
  runtime ??= new LocalCloudflare();

  const { DB, FILES } = await runtime.loaded(file, from.files);

  return {
    adapters: workerAdapters({
      DB: gatedBinding(stage, DB),
      FILES,
      JOBS: { sendBatch: () => Promise.resolve() },
      ASSETS: { fetch: () => Promise.resolve(new Response()) },
    }),
    reads: async (queries) =>
      (await DB.batch(queries.map((sql) => DB.prepare(sql)))).map(({ results }) =>
        RowsSchema.parse(results),
      ),
    exec: async (sql) => {
      await DB.prepare(sql).run();
    },
    files: () => filesIn(FILES),
    snapshot: () => {
      throw new Error("a snapshot is taken of a container");
    },
    close: () => {},
  };
}

interface Parts {
  readonly target: Target;
  readonly stage: Stage;
  readonly outside: Outside;
  readonly stored: Stored;
  readonly messages: Array<Message>;
  readonly copies: boolean;
}

function portsFor(
  { target, stage, outside, stored, messages, copies }: Parts,
  pictures: boolean,
): Promise<Ports> {
  const isContainer = target === "container";

  return portsOf(settingsOf({ ...VARIABLES, ...(copies ? COPY_VARIABLES : null) }), {
    ...stored.adapters,
    files: gatedFiles(stage, stored.adapters.files),
    sizedBody: (body) => body,
    network: gatedNetwork(stage, outside),
    pages: countedPages(stage, pages),
    jobs: {
      wake: () => {},
      enqueue: (jobIds, delayMs) => {
        const send = () => {
          const dueAt = Date.now() + delayMs;

          messages.push(...jobIds.map((jobId) => ({ jobId, dueAt })));

          return Promise.resolve();
        };

        return isContainer
          ? send()
          : stage.call(
              { kind: "queue", label: `enqueue ${jobIds.join(" ")}`, writes: true },
              send,
              () => new Error("Queue sendBatch failed: Internal Server Error"),
            );
      },
    },
    fetchers: [],
    ai: {
      cli: isContainer ? [standInProgram(stage, outside)] : [],
      unavailable: [],
      pictures: pictures && isContainer ? standInPictures(stage, outside) : null,
    },
  });
}

const DueSchema = z.array(z.object({ at: z.number().nullable() }));

export class World {
  readonly target: Target;
  readonly stage: Stage;
  readonly outside: Outside;
  readonly messages: Array<Message>;
  tells: ReadonlyArray<Telling> = [];
  who: Who;
  private storm: Random | null = null;
  private faultsLeft = 0;
  private givenCookie: string | null = null;
  private readonly parts: Parts;
  private readonly ports: Ports;
  private readonly app: ReturnType<typeof createApp>;

  private constructor(parts: Parts, ports: Ports, who: Who) {
    this.parts = parts;
    this.target = parts.target;
    this.stage = parts.stage;
    this.outside = parts.outside;
    this.messages = parts.messages;
    this.ports = ports;
    this.who = who;
    this.app = createApp(
      ports,
      this.target === "container" ? logRecovery(ports.crypto, () => {}) : null,
    );
  }

  static async start(
    target: Target,
    from: Snapshot | null = null,
    { copies = from?.copies ?? false, pictures = false }: WorldOptions = {},
  ): Promise<World> {
    vi.clearAllTimers();
    vi.setSystemTime(from?.now ?? START);

    const stage = new Stage();

    cryptoCountsFor(stage);

    const parts = {
      target,
      stage,
      outside: new Outside(from?.outside),
      messages: [...(from?.messages ?? [])],
      stored:
        target === "container" || from === null
          ? container(stage, from)
          : await cloudflare(stage, from),
      copies,
    };

    return new World(
      parts,
      await portsFor(parts, pictures),
      from?.who ?? { cookie: null, library: null },
    );
  }

  get reads(): Stored["reads"] {
    return this.parts.stored.reads;
  }

  async rows(sql: string): Promise<ReadonlyArray<Row>> {
    const [rows = []] = await this.reads([sql]);

    return rows;
  }

  get exec(): Stored["exec"] {
    return this.parts.stored.exec;
  }

  get files(): Stored["files"] {
    return this.parts.stored.files;
  }

  writeRoutes(): ReadonlyArray<string> {
    const routes = this.app.routes.flatMap(({ method, path }) =>
      WRITE_METHODS.has(method) ? [`${method} ${path}`] : [],
    );

    return [...new Set(routes)];
  }

  close(): void {
    this.parts.stored.close();
  }

  async snapshot(): Promise<Snapshot> {
    return {
      database: this.parts.stored.snapshot(),
      files: await this.files(),
      outside: this.outside.state(),
      messages: [...this.messages],
      now: Date.now(),
      who: this.who,
      copies: this.parts.copies,
    };
  }

  fetch(path: string, init: RequestInit): Promise<Response> {
    return Promise.resolve(this.app.fetch(new Request(`${ORIGIN}${path}`, init)));
  }

  private ownerHeaders(): Record<string, string> {
    return {
      origin: ORIGIN,
      "sec-fetch-site": "same-origin",
      ...(this.who.cookie === null ? null : { cookie: this.who.cookie }),
      ...(this.who.library === null ? null : { "threadsift-database": this.who.library }),
    };
  }

  async send(
    method: string,
    path: string,
    body: Json = null,
    contentType = "application/json",
  ): Promise<Answer> {
    const response = await this.fetch(path, {
      method,
      headers: {
        ...this.ownerHeaders(),
        ...(body === null ? null : { "content-type": contentType }),
      },
      body: body === null ? null : JSON.stringify(body),
    });
    const [cookie] = response.headers.getSetCookie();

    if (cookie !== undefined) this.givenCookie = cookie.split(";")[0] ?? null;

    return { status: response.status, body: await response.text() };
  }

  async sendBytes(method: string, path: string, bytes: Uint8Array): Promise<Answer> {
    const response = await this.fetch(path, {
      method,
      headers: { ...this.ownerHeaders(), "content-type": "application/octet-stream" },
      body: bytes.slice(),
    });

    return { status: response.status, body: await response.text() };
  }

  async sendForm(path: string, fields: Readonly<Record<string, string>>): Promise<Answer> {
    const response = await this.fetch(path, {
      method: "POST",
      headers: this.ownerHeaders(),
      body: new URLSearchParams(fields),
    });

    return { status: response.status, body: await response.text() };
  }

  async fromBot(method: string, path: string, body: Json, token: string): Promise<Answer> {
    const response = await this.fetch(path, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body === null ? null : { "content-type": "application/json" }),
      },
      body: body === null ? null : JSON.stringify(body),
    });

    return { status: response.status, body: await response.text() };
  }

  downloaded(path: string): Promise<Uint8Array> {
    return this.alone(async () => {
      const response = await this.fetch(path, { headers: this.ownerHeaders() });

      if (response.status !== 200) throw new Error(`${path} answered ${String(response.status)}`);

      return new Uint8Array(await response.arrayBuffer());
    });
  }

  keepCookie(): void {
    this.who = { ...this.who, cookie: this.givenCookie };
  }

  async alone<Value>(work: () => Promise<Value>): Promise<Value> {
    const ending = (await this.stage.run({ world: work })).get("world");

    if (ending?.kind === "value") return ending.value;

    throw ending?.kind === "error" ? ending.error : new Error("the world died");
  }

  async done(method: string, path: string, body: Json = null): Promise<string> {
    const answer = await this.alone(() => this.send(method, path, body));

    if (answer.status > 299) {
      throw new Error(`${method} ${path} answered ${String(answer.status)}: ${answer.body}`);
    }

    return answer.body;
  }

  async read<Schema extends z.ZodType>(
    schema: Schema,
    method: string,
    path: string,
    body: Json = null,
  ): Promise<z.infer<Schema>> {
    return schema.parse(JSON.parse(await this.done(method, path, body)));
  }

  pass(ms: number): void {
    if (ms > 0) vi.advanceTimersByTime(ms);
  }

  async restarted(): Promise<void> {
    if (this.target === "container") await this.alone(() => abandonRunning(this.ports));
  }

  deliver(jobId: number): Promise<void> {
    return runJob(this.ports, jobId);
  }

  async nextJob(): Promise<boolean> {
    const job = await startNextDue(this.ports, () => this.ports, []);

    await job?.finished;

    return job !== null;
  }

  tick(): Promise<void> {
    return scheduledTick(this.ports);
  }

  stormFrom(random: Random): void {
    this.storm = random;
    this.faultsLeft = 1;
  }

  workedOnce(): Promise<boolean> {
    return this.storm === null ? this.workedCalmly() : this.workedInStorm(this.storm);
  }

  private async workedCalmly(): Promise<boolean> {
    if (this.target === "container") return this.alone(() => this.nextJob());

    const at = this.messages.findIndex(({ dueAt }) => dueAt <= Date.now());
    const [message] = at === -1 ? [] : this.messages.splice(at, 1);

    if (message === undefined) return false;

    await this.alone(() => this.deliver(message.jobId));

    return true;
  }

  private stormMessage(random: Random): (() => Promise<boolean>) | null {
    if (this.target === "container") return () => this.nextJob();

    const due = this.messages.filter(({ dueAt }) => dueAt <= Date.now());
    const message = due[random.below(Math.max(due.length, 1))];

    if (message === undefined) return null;

    if (!random.chance(0.2)) this.messages.splice(this.messages.indexOf(message), 1);

    return async () => {
      await this.deliver(message.jobId);

      return true;
    };
  }

  private stormFault(random: Random) {
    if (this.faultsLeft === 0 || !random.chance(0.3)) return null;

    this.faultsLeft -= 1;

    const how = STORM_FAULTS[random.below(STORM_FAULTS.length)] ?? "die-after";

    return { actor: "one", at: 1 + random.below(12), how };
  }

  private async workedInStorm(random: Random): Promise<boolean> {
    const work = this.stormMessage(random);

    if (work === null) return false;

    const endings = await this.stage.run(
      random.chance(0.5) ? { one: work, two: work } : { one: work },
      { fault: this.stormFault(random) ?? undefined, pick: pickFrom(random) },
    );

    if (endings.get("one")?.kind === "dead") {
      await this.restarted();

      return true;
    }

    return [...endings.values()].some((ending) => ending.kind === "value" && ending.value);
  }

  private async botAnswered(): Promise<boolean> {
    const { storm } = this;
    const task = this.outside.nextTask(storm);

    if (task === null) return false;

    const answer = () =>
      this.outside.answerTask(task, (method, path, body, token) =>
        this.fromBot(method, path, body, token),
      );

    if (storm?.chance(0.5) === true) {
      await this.stage.run({ one: answer, two: answer }, { pick: pickFrom(storm) });
    } else {
      await this.alone(answer);
    }

    return true;
  }

  answerAtOnce(): void {
    const { outside } = this;

    outside.rule = async (request, body) => {
      if (new URL(request.url).host !== "bot.test" || !body.includes("callbackToken")) return null;

      await outside.answerTask(
        BotTaskSchema.parse(JSON.parse(body)),
        (method, path, answer, token) => this.fromBot(method, path, answer, token),
      );

      return new Response("{}");
    };
  }

  async worked(): Promise<void> {
    while ((await this.workedOnce()) || (await this.botAnswered()));
  }

  async elapse(forMs: number): Promise<void> {
    const until = Date.now() + forMs;

    while (Date.now() < until) {
      await this.worked();
      this.pass(Math.min(MINUTE_MS, until - Date.now()));
      await this.alone(() => this.tick());
    }
  }

  private async nextDue(): Promise<number | null> {
    const [next] = DueSchema.parse(
      await this.rows(
        "select min(at) as at from (select case state when 'running' then claim_expires else next_attempt_at end as at from jobs where state <> 'done' union all select next_try_at from waiting_links)",
      ),
    );

    return next?.at ?? null;
  }

  private async runs(): Promise<boolean> {
    const open = await this.rows(
      "select id from x_checks where state = 'running' union all select id from exports where state in ('running', 'removing')",
    );

    return open.length > 0;
  }

  async drain(forMs: number): Promise<void> {
    const until = Date.now() + forMs;

    for (let round = 0; round < MOST_ROUNDS; round += 1) {
      await this.worked();

      const now = Date.now();
      const due = await this.nextDue();
      const isRunning = now < until + 2 * HOUR_MS && (await this.runs());

      if (now >= until && due === null && !isRunning) return;

      if (now >= until + AFTER_THE_END_MS) return;

      const step = now + (round < QUICK_ROUNDS ? 1 : 30) * MINUTE_MS;
      const at = isRunning ? step : due === null ? until : Math.max(due + CLAIM_WAIT_MS, step);

      this.pass((now >= until ? at : Math.min(at, until)) - now);
      await this.alone(() => this.tick());
    }

    throw new Error("the work did not end");
  }
}
