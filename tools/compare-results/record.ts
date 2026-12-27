import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { expect } from "vitest";
import { z } from "zod";

import { Instance, ORIGIN } from "../../test/instance.ts";
import { RESULTS_FOLDER, shapeOf } from "./recording.ts";
import type { Recording } from "./recording.ts";

const TablesSchema = z.array(z.object({ name: z.string() }));

const recorder = Symbol.for("threadsift.compare-results");

const folder = z.string().min(1).parse(process.env[RESULTS_FOLDER]);

const hashOf = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");

const byShape = (one: string, other: string) => {
  const [left, right] = [shapeOf(one), shapeOf(other)];

  if (left === right) return 0;

  return left < right ? -1 : 1;
};

const cellOf = (_: string, value: unknown) =>
  value instanceof Uint8Array ? `${String(value.length)} bytes ${hashOf(value)}` : value;

const DATABASE_WAIT_MS = 5000;

function tablesOf(file: string): Recording["parts"] {
  using database = new DatabaseSync(file, { readOnly: true, timeout: DATABASE_WAIT_MS });

  const tables = TablesSchema.parse(
    database
      .prepare(
        "select name from pragma_table_list where schema = 'main' and type = 'table' and name not like 'sqlite_%' and name <> 'd1_migrations' order by name",
      )
      .all(),
  );

  return Object.fromEntries(
    tables.map(({ name }) => [
      `table ${name}`,
      database
        .prepare(`select * from "${name}"`)
        .all()
        .map((row) => JSON.stringify(row, cellOf))
        .toSorted(byShape),
    ]),
  );
}

function filesOf(data: string): Recording["parts"] {
  if (!existsSync(data)) return {};

  const files: Recording["parts"] = {};

  for (const entry of readdirSync(data, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;

    const path = join(entry.parentPath, entry.name);

    (files[`file ${shapeOf(relative(data, path))}`] ??= []).push(hashOf(readFileSync(path)));
  }

  return Object.fromEntries(
    Object.entries(files).map(([name, hashes]) => [name, hashes.toSorted()]),
  );
}

const closed = new Map<string, number>();

function nameOf(): string {
  const { testPath = "", currentTestName = "a hook" } = expect.getState();
  const test = `${relative(process.cwd(), testPath)} > ${currentTestName}`;
  const count = (closed.get(test) ?? 0) + 1;

  closed.set(test, count);

  return `${test} #${String(count)}`;
}

const isText = (type: string | null) => type === null || /json|^text\//u.test(type);

function partOf(input: string | URL | Request, init: RequestInit = {}): string {
  const request = input instanceof Request ? input : new Request(new URL(input, ORIGIN), init);
  const { pathname, search } = new URL(request.url);
  const by = request.headers.has("authorization") ? " with a token" : "";

  return shapeOf(`${request.method} ${pathname}${search}${by}`);
}

function watchedBody(answer: Response, onRead: (body: string) => void): Response {
  if (answer.body === null) return answer;

  const chunks: Array<Uint8Array> = [];
  const type = answer.headers.get("content-type");

  const body = answer.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform: (chunk, controller) => {
        chunks.push(chunk.slice());
        controller.enqueue(chunk);
      },
      flush: () => {
        const bytes = Buffer.concat(chunks);

        onRead(isText(type) ? bytes.toString("utf8") : hashOf(bytes));
      },
    }),
  );

  return new Response(body, answer);
}

function watched(instance: Instance): Instance {
  const answers = new Map<string, Array<string>>();
  const { app } = instance;
  const { request } = app;
  const close = instance.close.bind(instance);
  const lastRead = new Map<string, number>();
  let writes = 0;

  app.request = async (input, init, ...rest) => {
    const answer = await request(input, init, ...rest);
    const part = partOf(input, init);
    const lines = answers.get(part) ?? [];
    const head = `${String(answer.status)} ${JSON.stringify([...answer.headers])}`;
    const isRead = part.startsWith("GET ");

    if (!isRead) writes += 1;

    const isPoll = isRead && lastRead.get(part) === writes;
    const at = isPoll ? lines.length - 1 : lines.length;

    lines[at] = head;
    lastRead.set(part, writes);
    answers.set(part, lines);

    return watchedBody(answer, (body) => {
      if (lines[at] === head) lines[at] = `${head} ${body}`;
    });
  };

  instance.close = () => {
    const recording: Recording = {
      instance: nameOf(),
      parts: {
        ...tablesOf(instance.databaseFile),
        ...filesOf(join(dirname(instance.databaseFile), "data")),
        ...Object.fromEntries(answers),
      },
    };

    writeFileSync(join(folder, `${hashOf(recording.instance)}.json`), JSON.stringify(recording));

    return close();
  };

  return instance;
}

if (!Reflect.has(Instance, recorder)) {
  Reflect.set(Instance, recorder, true);

  const buildsTheTemplate = await Instance.start();
  const start = Instance.start.bind(Instance);

  await buildsTheTemplate.close();
  Instance.start = async (options) => watched(await start(options));
}
