import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";

import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { z } from "zod";

import { databaseOf, instanceDatabase } from "./instance-database.ts";

const ACKNOWLEDGED = 200;

const WRITER = `
const [module, file, migrations] = process.argv.slice(1);
const { openDatabase } = await import(module);
const { topics } = await import(module.replace("targets/node/database.ts", "core/schema/schema.ts"));
const { db } = openDatabase(file, migrations);
for (let at = 1; ; at += 1) {
  await db.batch([
    db.insert(topics).values({ key: "a" + at, name: "A" }),
    db.insert(topics).values({ key: "b" + at, name: "B" }),
  ]);
  await new Promise((resolve, reject) => {
    process.stdout.write(at + "\\n", (error) => (error ? reject(error) : resolve()));
  });
}
`;

const KeySchema = z.object({ key: z.string() });

const urlOf = (path: string) => new URL(path, import.meta.url);

it("keeps every write it answered, and no half of one, when the process is killed", async () => {
  using database = instanceDatabase();
  const writer = spawn(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      WRITER,
      urlOf("../src/targets/node/database.ts").href,
      database.file,
      urlOf("../migrations").pathname,
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  const ended = once(writer, "exit");
  let answered = 0;

  for await (const line of createInterface({ input: writer.stdout })) {
    answered = Number(line);
    if (answered === ACKNOWLEDGED) writer.kill("SIGKILL");
  }

  assert.deepEqual(await ended, [null, "SIGKILL"]);

  const keys = new Set(
    databaseOf(database.file)
      .rows(KeySchema, "select key from topics")
      .map(({ key }) => key),
  );
  const missing = Array.from({ length: answered }, (_, at) => String(at + 1)).filter(
    (at) => !keys.has(`a${at}`) || !keys.has(`b${at}`),
  );

  assert.ok(answered >= ACKNOWLEDGED, String(answered));
  assert.deepEqual(missing, []);
  assert.equal([...keys].filter((key) => key.startsWith("a")).length * 2, keys.size);
});

it("syncs the write-ahead log at each commit, so that a power cut loses no answered write", async () => {
  using database = instanceDatabase();

  await expect(database.db.all(sql`pragma journal_mode`)).resolves.toStrictEqual([
    { journal_mode: "wal" },
  ]);
  await expect(database.db.all(sql`pragma synchronous`)).resolves.toStrictEqual([
    { synchronous: 2 },
  ]);
});
