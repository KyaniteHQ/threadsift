import { z } from "zod";

import type { CliRunner, PictureMaker } from "../../src/core/kernel/ai-runtime.ts";
import type { Database } from "../../src/core/kernel/database.ts";
import type { FileStore } from "../../src/core/kernel/file-store.ts";
import {
  NetworkFailure,
  networkResponseOf,
  wireResponseOf,
} from "../../src/core/kernel/network.ts";
import type { Network } from "../../src/core/kernel/network.ts";
import type { PageReader } from "../../src/core/kernel/page-reader.ts";
import type { Env } from "../../src/targets/worker/ports.ts";
import { bytesOf } from "./local-cloudflare.ts";
import type { D1, D1Statement } from "./local-cloudflare.ts";
import { modelAnswer } from "./outside.ts";
import type { Outside } from "./outside.ts";
import type { Stage } from "./stage.ts";

const WRITES = /\b(?:insert|update|delete|replace)\b/iu;

const TABLE = /\b(insert into|update|delete from|from) ["`]?(\w+)/giu;

const NOW = "julianday('now')";

const PICTURE = new TextEncoder().encode("RIFF....WEBPVP8 a picture that the stand-in made");

function labelOf(sql: string): string {
  const verbs = [...sql.matchAll(TABLE)];
  const writes = verbs.filter(([, verb]) => verb?.toLowerCase() !== "from");
  const [first] = writes.length > 0 ? writes : verbs;

  return first === undefined
    ? sql.slice(0, 40)
    : `${(first[1] ?? "").toLowerCase()} ${first[2] ?? ""}`;
}

const statementCall = (sql: string) =>
  ({ kind: "db", label: labelOf(sql), writes: WRITES.test(sql) }) as const;

const batchCall = (statements: ReadonlyArray<string>) =>
  ({
    kind: "db",
    label: `batch(${statements.map((sql) => labelOf(sql)).join(", ")})`,
    writes: statements.some((sql) => WRITES.test(sql)),
  }) as const;

const atTheClock = (sql: string): string =>
  sql.replaceAll(NOW, `(${String(Date.now())} / 86400000.0 + 2440587.5)`);

const LOST = () => new Error("D1_ERROR: Network connection lost.");

const LOST_FILE = () =>
  new Error("put: We encountered an internal error. Please try again. (10001)");

const TIMED_OUT = () => new NetworkFailure("timeout", "the answer did not come in time");

const ABORTED = () => new DOMException("The operation timed out.", "TimeoutError");

const NO_ANSWER = () => new Error("the program ended without an answer");

export function gatedBinding(stage: Stage, inner: D1): Env["DB"] {
  const originals = new WeakMap<
    object,
    { readonly sql: string; readonly statement: D1Statement }
  >();
  const wrapped = (sql: string, statement: D1Statement): D1Statement => {
    const made = {
      bind: (...values: ReadonlyArray<unknown>) => wrapped(sql, statement.bind(...values)),
      run: () => stage.call(statementCall(sql), () => statement.run(), LOST),
      all: () => stage.call(statementCall(sql), () => statement.all(), LOST),
      raw: () => stage.call(statementCall(sql), () => statement.raw(), LOST),
    };

    originals.set(made, { sql, statement });

    return made;
  };

  return {
    prepare: (sql) => {
      const query = atTheClock(sql);

      return wrapped(query, inner.prepare(query));
    },
    batch: (statements) => {
      const known = statements.flatMap((statement) => originals.get(statement) ?? []);

      return stage.call(
        batchCall(known.map(({ sql }) => sql)),
        () => inner.batch(known.map(({ statement }) => statement)),
        LOST,
      );
    },
  };
}

interface Query {
  readonly sql: string;
}

type Execute = (
  sql: string,
  params: ReadonlyArray<unknown>,
  rowMode?: "array" | "object",
) => Promise<object | undefined>;

interface Executors {
  run: Execute;
  all: Execute;
  get: Execute;
  batch: (queries: ReadonlyArray<Query>) => Promise<object>;
}

const DatabaseSchema = z.object({ session: z.object({ client: z.custom<Executors>() }) });

export function gatedConnection(stage: Stage, db: Database): Database {
  const { client } = DatabaseSchema.parse(db).session;
  const { batch } = client;
  const gated =
    (execute: Execute): Execute =>
    (sql, params, rowMode) =>
      stage.call(statementCall(sql), () => execute(atTheClock(sql), params, rowMode), LOST);

  client.run = gated(client.run);
  client.all = gated(client.all);
  client.get = gated(client.get);
  client.batch = (queries) =>
    stage.call(
      batchCall(queries.map(({ sql }) => sql)),
      () => batch(queries.map((query) => ({ ...query, sql: atTheClock(query.sql) }))),
      LOST,
    );

  return db;
}

export function gatedFiles(stage: Stage, files: FileStore): FileStore {
  return {
    put: (key, bytes) =>
      stage.call(
        { kind: "files", label: `put ${key}`, writes: true },
        () => files.put(key, bytes),
        LOST_FILE,
      ),
    get: (key, range) =>
      stage.call(
        { kind: "files", label: `get ${key}`, writes: false },
        async () => {
          const body = await files.get(key, range);

          return body === null ? null : new Blob([await bytesOf(body)]).stream();
        },
        LOST_FILE,
      ),
    delete: (keys) =>
      stage.call(
        { kind: "files", label: `delete ${keys.join(" ")}`, writes: true },
        () => files.delete(keys),
        LOST_FILE,
      ),
    list: (prefix, cursor, limit) =>
      stage.call(
        { kind: "files", label: `list ${prefix}`, writes: false },
        () => files.list(prefix, cursor, limit),
        LOST_FILE,
      ),
  };
}

export function countedPages(stage: Stage, pages: PageReader): PageReader {
  return {
    ...pages,
    title: (...asked) => stage.working(() => pages.title(...asked)),
    article: (...asked) => stage.working(() => pages.article(...asked)),
    page: (...asked) => stage.working(() => pages.page(...asked)),
  };
}

export function gatedNetwork(stage: Stage, outside: Outside): Network {
  const sent = (method: string, url: string, init: RequestInit, lost: () => Error) =>
    stage.call(
      { kind: "network", label: `${method} ${url}`, writes: method !== "GET" && method !== "HEAD" },
      () => {
        init.signal?.throwIfAborted();

        const streamed = { duplex: "half" };

        return outside.answer(new Request(url, { ...init, ...streamed, method, signal: null }));
      },
      lost,
    );

  return {
    request: (url, init) => sent(init.method ?? "GET", url, init, ABORTED),
    get: async (url, signal, headers) =>
      networkResponseOf(wireResponseOf(await sent("GET", url, { signal, headers }, TIMED_OUT))),
    post: async (url, body, signal, headers) =>
      networkResponseOf(
        wireResponseOf(await sent("POST", url, { body, signal, headers }, TIMED_OUT)),
      ),
  };
}

export function standInProgram(stage: Stage, outside: Outside): CliRunner {
  return {
    provider: "claude-code",
    recommendation: { model: "stand-in", effort: "low" },
    modelList: { source: "fixed", models: [], unset: {} },
    inPlace: (_, work) => work(),
    run: (task) =>
      stage.call(
        { kind: "ai", label: "model run", writes: false },
        () => {
          const input = task.input.slice(task.input.lastIndexOf("\n") + 1);

          outside.sent.push({ method: "RUN", url: "model", body: "" });

          return Promise.resolve({ kind: "done", result: task.schema.parse(modelAnswer(input)) });
        },
        NO_ANSWER,
      ),
    resolve: () => ({ kind: "cli", model: "stand-in", effort: "low" }),
    signedIn: () => Promise.resolve(true),
    stop: () => {},
  };
}

export function standInPictures(stage: Stage, outside: Outside): PictureMaker {
  return () =>
    stage.call(
      { kind: "ai", label: "picture run", writes: false },
      () => {
        outside.sent.push({ method: "RUN", url: "picture", body: "" });

        return Promise.resolve({ kind: "made", webp: PICTURE.slice() });
      },
      NO_ANSWER,
    );
}

const SLOW_CRYPTO = ["importKey", "encrypt", "decrypt", "sign", "verify", "digest"] as const;

const CryptoCallSchema = z.custom<(...given: ReadonlyArray<unknown>) => Promise<object>>();

let onStage: Stage | null = null;

export function cryptoCountsFor(stage: Stage): void {
  onStage = stage;
}

function counted(real: z.infer<typeof CryptoCallSchema>) {
  return (...given: ReadonlyArray<unknown>) =>
    onStage === null ? real(...given) : onStage.working(() => real(...given));
}

export function watchCrypto(): () => void {
  const { subtle } = crypto;

  for (const name of SLOW_CRYPTO) {
    const value = counted(CryptoCallSchema.parse(subtle[name]).bind(subtle));

    Object.defineProperty(subtle, name, { configurable: true, value });
  }

  return () => {
    onStage = null;
    for (const name of SLOW_CRYPTO) Reflect.deleteProperty(subtle, name);
  };
}
