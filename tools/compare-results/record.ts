import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { expect } from "vitest";
import { z } from "zod";

import { Instance } from "../../test/instance.ts";
import type { Answer } from "../../test/instance.ts";
import { RESULTS_FOLDER } from "./recording.ts";
import type { Recording } from "./recording.ts";

const MASKS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bv2\.[\w-]{12,}\.[\w-]+/gu, "<sealed>"],
  [/\b1[6-9]\d{11}\b/gu, "<time>"],
  [/\b20\d\d-\d\d-\d\dT[\d:.]+Z\b/gu, "<time>"],
  [/\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b/giu, "<uuid>"],
  [/threadsift-test-\w+/gu, "<folder>"],
  [/(?:127\.0\.0\.1|localhost):\d{4,5}/gu, "<server>"],
  [/\bts[a-z]_[\w-]{20,}/gu, "<token>"],
  [/\b(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{32,}={0,2}/gu, "<token>"],
];

const TablesSchema = z.array(z.object({ name: z.string() }));

const recorder = Symbol.for("threadsift.compare-results");

const folder = z.string().min(1).parse(process.env[RESULTS_FOLDER]);

const hashOf = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");

const masked = (text: string) =>
  MASKS.reduce((left, [pattern, name]) => left.replaceAll(pattern, name), text);

const cellOf = (_: string, value: unknown) =>
  value instanceof Uint8Array ? `${String(value.length)} bytes ${hashOf(value)}` : value;

function tablesOf(file: string): Recording["parts"] {
  using database = new DatabaseSync(file, { readOnly: true });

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
        .map((row) => masked(JSON.stringify(row, cellOf)))
        .toSorted(),
    ]),
  );
}

function filesOf(data: string): Array<string> {
  if (!existsSync(data)) return [];

  return readdirSync(data, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const path = join(entry.parentPath, entry.name);

      return `${masked(relative(data, path))} ${hashOf(readFileSync(path))}`;
    })
    .toSorted();
}

const closed = new Map<string, number>();

function nameOf(): string {
  const { testPath = "", currentTestName = "a hook" } = expect.getState();
  const test = `${relative(process.cwd(), testPath)} > ${currentTestName}`;
  const count = (closed.get(test) ?? 0) + 1;

  closed.set(test, count);

  return `${test} #${String(count)}`;
}

function watched(instance: Instance): Instance {
  const answers = new Map<string, Set<string>>();
  const send = instance.send.bind(instance);
  const sendWithToken = instance.sendWithToken.bind(instance);
  const close = instance.close.bind(instance);

  const note = (request: string, { status, body }: Answer) => {
    const part = masked(request);
    const seen = answers.get(part) ?? new Set<string>();

    answers.set(part, seen.add(masked(`${String(status)} ${body}`)));
  };

  instance.send = async (method, path, ...rest) => {
    const answer = await send(method, path, ...rest);

    note(`${method} ${path}`, answer);

    return answer;
  };

  instance.sendWithToken = async (token, method, path, ...rest) => {
    const answer = await sendWithToken(token, method, path, ...rest);

    note(`token ${method} ${path}`, answer);

    return answer;
  };

  instance.close = () => {
    const recording: Recording = {
      instance: nameOf(),
      parts: {
        ...tablesOf(instance.databaseFile),
        files: filesOf(join(dirname(instance.databaseFile), "data")),
        ...Object.fromEntries([...answers].map(([part, seen]) => [part, [...seen].toSorted()])),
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
