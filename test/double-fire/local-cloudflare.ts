import { DatabaseSync } from "node:sqlite";

import { Miniflare } from "miniflare";
import { z } from "zod";

import type { FilesBucket } from "../../src/targets/worker/file-store.ts";

export interface D1Statement {
  readonly bind: (...values: ReadonlyArray<unknown>) => D1Statement;
  readonly run: () => Promise<object>;
  readonly all: () => Promise<{ readonly results: unknown }>;
  readonly raw: () => Promise<object>;
}

export interface D1 {
  readonly prepare: (sql: string) => D1Statement;
  readonly batch: (
    statements: ReadonlyArray<D1Statement>,
  ) => Promise<ReadonlyArray<{ readonly results: unknown }>>;
}

export interface Bindings {
  readonly DB: D1;
  readonly FILES: FilesBucket;
}

const SHADOW = /^(?:search_words_|_cf_)/u;

const LAST_LOADED = ["item_revisions", "library_changes"];

const BOUND_CHARACTERS = 1_900_000;

const PAGE = { limit: 1000 } as const;

const SchemaRows = z.array(z.object({ type: z.string(), name: z.string(), sql: z.string() }));

const SequenceRows = z.array(z.object({ name: z.string(), seq: z.number() }));

type SchemaRow = z.infer<typeof SchemaRows>[number];

function schemaOf(source: DatabaseSync): ReadonlyArray<SchemaRow> {
  return SchemaRows.parse(
    source
      .prepare(
        "select type, name, sql from sqlite_master where sql is not null and name not like 'sqlite_%' order by case type when 'table' then 1 when 'index' then 2 else 3 end, rowid",
      )
      .all(),
  ).filter(({ name }) => !SHADOW.test(name));
}

function boundTogether(rows: ReadonlyArray<string>): ReadonlyArray<string> {
  const bound: Array<string> = [];

  for (const row of rows) {
    const last = bound.at(-1);

    if (last === undefined || last.length + row.length > BOUND_CHARACTERS) bound.push(row);
    else bound[bound.length - 1] = `${last},${row}`;
  }

  return bound;
}

function filling(source: DatabaseSync, d1: D1, table: string): ReadonlyArray<D1Statement> {
  const all = source.prepare(`select * from "${table}"`);
  const columns = all.columns().map(({ name }) => name);
  const rows = all.all().map((row) => columns.map((column) => row[column]));
  const cells = columns.map((_, at) => `json_extract(value, '$[${String(at)}]')`).join(", ");
  const names = columns.map((column) => `"${column}"`).join(", ");

  return boundTogether(rows.map((row) => JSON.stringify(row))).map((bound) =>
    d1
      .prepare(`insert into "${table}" (${names}) select ${cells} from json_each(?)`)
      .bind(`[${bound}]`),
  );
}

export class LocalCloudflare {
  private readonly runtime = new Miniflare({
    cf: false,
    workers: [
      {
        config: {
          name: "double-fire",
          compatibilityDate: "2026-11-19",
          env: {
            DB: { type: "d1", name: "double-fire", id: "local" },
            FILES: { type: "r2", name: "double-fire" },
          },
          manifest: {
            mainModule: "index.js",
            modules: { "index.js": { type: "esm", contents: "export default {}" } },
          },
        },
      },
    ],
  });
  private hasSchema = false;

  stop(): Promise<void> {
    return this.runtime.dispose();
  }

  async loaded(database: string, files: ReadonlyMap<string, Uint8Array>): Promise<Bindings> {
    const bindings = await this.runtime.getBindings<Bindings>();

    using source = new DatabaseSync(database, { readOnly: true });

    await this.loadRows(source, bindings.DB);
    await loadFiles(files, bindings.FILES);

    return bindings;
  }

  private async loadRows(source: DatabaseSync, d1: D1): Promise<void> {
    const schema = schemaOf(source);

    if (!this.hasSchema) {
      await d1.batch(schema.map(({ sql }) => d1.prepare(sql)));
      this.hasSchema = true;
    }

    const tables = schema.flatMap(({ type, name, sql }) =>
      type === "table" && !/^create virtual/iu.test(sql) && !LAST_LOADED.includes(name)
        ? [name]
        : [],
    );
    const triggers = schema.filter(({ type }) => type === "trigger");
    const sequences = SequenceRows.parse(
      source.prepare("select name, seq from sqlite_sequence").all(),
    );

    await d1.batch([
      d1.prepare("pragma defer_foreign_keys = true"),
      ...triggers.map(({ name }) => d1.prepare(`drop trigger "${name}"`)),
      ...[...LAST_LOADED, ...tables.toReversed()].map((name) =>
        d1.prepare(`delete from "${name}"`),
      ),
      ...[...tables, ...LAST_LOADED].flatMap((name) => filling(source, d1, name)),
      d1.prepare("insert into search_words(search_words) values ('rebuild')"),
      d1.prepare("delete from sqlite_sequence"),
      d1
        .prepare(
          "insert into sqlite_sequence (name, seq) select json_extract(value, '$.name'), json_extract(value, '$.seq') from json_each(?)",
        )
        .bind(JSON.stringify(sequences)),
      ...triggers.map(({ sql }) => d1.prepare(sql)),
    ]);
  }
}

async function loadFiles(
  files: ReadonlyMap<string, Uint8Array>,
  bucket: FilesBucket,
): Promise<void> {
  const { objects } = await bucket.list({ prefix: "", ...PAGE });

  if (objects.length > 0) await bucket.delete(objects.map(({ key }) => key));

  await Promise.all(Array.from(files, ([key, bytes]) => bucket.put(key, bytes)));
}

export async function filesIn(bucket: FilesBucket): Promise<ReadonlyMap<string, Uint8Array>> {
  const { objects } = await bucket.list({ prefix: "", ...PAGE });
  const held = await Promise.all(
    objects.map(async ({ key }) => {
      const object = await bucket.get(key);

      return [key, object === null ? new Uint8Array() : await bytesOf(object.body)] as const;
    }),
  );

  return new Map(held);
}

export async function bytesOf(body: ReadableStream<Uint8Array>): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Array<Uint8Array> = [];

  for await (const chunk of body) chunks.push(chunk);

  return new Uint8Array(Buffer.concat(chunks));
}
