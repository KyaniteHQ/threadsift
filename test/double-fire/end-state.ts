import { createHash } from "node:crypto";

import { z } from "zod";

import type { Loose, Row, World } from "./world.ts";

export type Form = ReadonlyMap<string, ReadonlyArray<string>>;

export interface EndState {
  readonly form: Form;
  readonly problems: ReadonlyArray<string>;
  readonly effects: ReadonlyArray<string>;
  readonly told: ReadonlyArray<Loose>;
}

const ANY = "*";

const SKIPPED = new Set([
  "jobs",
  "ai_tasks",
  "library_changes",
  "guards",
  "file_cleaning",
  "d1_migrations",
  "scheduled_runs",
  "catalog_version",
  "restore_changes",
  "item_revisions",
  "search_vocab",
  "search_words",
  "x_api_spend",
  "x_api_item_spend",
]);

const TIME = /(?:^|_)(?:at|until|expires|added_day)$|^last_|^no_older_on$/u;

const FREE_COLUMNS = new Set([
  "sealed_token",
  "sealed_key",
  "sealed_session",
  "digest_secret",
  "key_digest",
  "proof_digest",
  "callback_hash",
  "run",
  "job_name",
  "claim",
  "mark",
]);

const FREE_CELLS = new Set(
  Object.entries({
    agent_tokens: ["id", "digest"],
    ai_settings_revision: ["revision"],
    database_identity: ["value"],
    digests: ["id"],
    exports: [
      "copy_url",
      "data_bytes",
      "dir_bytes",
      "entries",
      "tally",
      "parts",
      "cursor",
      "changes_from",
      "stream",
      "tail_bytes",
    ],
    highlights: ["added_by"],
    item_file_objects: ["id"],
    log_entries: ["id"],
    media: ["id"],
    restores: ["part_manifest"],
    search_parts: ["id"],
    sessions: ["digest"],
    spent_reset_codes: ["digest"],
    tags: ["id"],
    threadsift_bot: ["token_id"],
    tidyings: ["id"],
    topics: ["id"],
    x_checks: ["id", "ids", "looked", "removed", "refreshed"],
  }).flatMap(([table, columns]) => columns.map((column) => `${table}.${column}`)),
);

const CANCELLED_FREE = new Set(["phase", "cursor", "restored", "dropped", "wrote"]);

const FILE_KEY = /items[/ ]\d+[/ ][a-z]+[- ]\d+[- ]\d+/gu;

const A_TIME = /^\d{13}$/u;

const TABLES =
  "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '_cf_%' and name not like 'search_words_%' order by name";

const NAMES =
  "select 'topic_id ' || id as at, name from topics union all select 'tag_id ' || id, name from tags union all select 'item_id ' || id, normalized_url from items union all select 'related_id ' || id, normalized_url from items";

const NAMED_FILES =
  "select file_key as key from media where file_key is not null union select post_text_key from items where post_text_key is not null";

const WRITING_RUN = "select id, state from restores where wrote = 1 order by id desc limit 1";

const OBJECTS = "select id, restore_id, key, absent from item_file_objects where published = 1";

const SEEN_NOTICES =
  "select task, last_run_at as shown from scheduled_runs where task glob 'seen/*' order by task";

const PROBLEMS = {
  "stuck job": "select id, kind, state, attempts, next_attempt_at from jobs where state <> 'done'",
  "two open jobs":
    "select kind, item_id, count(*) as n from jobs where state <> 'done' group by kind, item_id, export_id, restore_id having n > 1",
  "open AI task":
    "select id, kind, state, job_id, deadline from ai_tasks where state not in ('done', 'failed')",
  "broken reference": "select * from pragma_foreign_key_check",
  "stuck run":
    "select 'export' as run, id, state from exports where state in ('running', 'removing') union all select 'restore', id, state from restores where state in ('running', 'cancelling') union all select 'x check', id, state from x_checks where state = 'running'",
};

type Names = ReadonlyMap<string, string>;

const hashOf = (bytes: Uint8Array): string =>
  `file ${createHash("sha256").update(bytes).digest("hex").slice(0, 12)}`;

async function pairsIn(world: World, sql: string): Promise<Names> {
  const rows = await world.rows(sql);

  return new Map(rows.map(({ at, name }) => [String(at), String(name)]));
}

function maskedCell(table: string, row: Row, column: string, names: Names): Row[string] {
  const value = row[column] ?? null;
  const reference = table === "items" && column === "id" ? "item_id" : column;
  const name = names.get(`${reference} ${String(value)}`);

  if (name !== undefined) return name;

  if (value === null && column !== "last_used_at") return null;

  if (
    TIME.test(column) ||
    FREE_COLUMNS.has(column) ||
    FREE_CELLS.has(`${table}.${column}`) ||
    (table === "restores" && row["state"] === "cancelled" && CANCELLED_FREE.has(column))
  ) {
    return ANY;
  }

  if (typeof value !== "string") return value;

  if (A_TIME.test(value)) return ANY;

  return names.get(`file ${value}`) ?? value.replaceAll(FILE_KEY, "item file");
}

function masked(table: string, row: Row, names: Names): string {
  return JSON.stringify(
    Object.fromEntries(
      Object.keys(row).map((column) => [column, maskedCell(table, row, column, names)]),
    ),
  );
}

function fileLine(key: string, bytes: Uint8Array): string {
  return key.startsWith("exports/") ? "exports" : `${key.split("/", 1).join("")} ${hashOf(bytes)}`;
}

async function storedAt(world: World): Promise<ReadonlyMap<string, string | null>> {
  const [named = [], runs = [], objects = []] = await world.reads([
    NAMED_FILES,
    WRITING_RUN,
    OBJECTS,
  ]);
  const [run] = runs;

  return new Map(
    named.map((row) => {
      const key = String(row["key"]);
      const copy = objects.find(
        (each) => each["key"] === key && each["restore_id"] === run?.["id"],
      );

      if (run === undefined || run["state"] === "cancelled") return [key, key];

      if (copy === undefined) return [key, key];

      const folder = key.split("/")[1] ?? "";

      return [
        key,
        copy["absent"] === 1
          ? null
          : `objects/${folder}/${String(copy["restore_id"])}-${String(copy["id"])}`,
      ];
    }),
  );
}

function fileProblems(
  named: ReadonlyMap<string, string | null>,
  files: ReadonlyMap<string, Uint8Array>,
): ReadonlyArray<string> {
  const used = new Set(named.values());

  return [
    ...Array.from(named).flatMap(([key, place]) =>
      place === null || files.has(place) ? [] : [`lost file ${key} at ${place}`],
    ),
    ...Array.from(files.keys()).flatMap((key) =>
      key.startsWith("exports/") || used.has(key) ? [] : [`left file ${key}`],
    ),
  ];
}

async function bucketProblems(world: World): Promise<ReadonlyArray<string>> {
  const { bucket, uploads } = world.outside;
  const rows = await world.rows(
    "select copy_url, copy_state from exports where copy_url is not null and copy_state <> 'removed'",
  );
  const copies = rows.map((row) => ({
    path: new URL(String(row["copy_url"])).pathname,
    isGood: row["copy_state"] === "good",
  }));
  const named = new Set(copies.map(({ path }) => path));

  return [
    ...copies.flatMap(({ path, isGood }) =>
      isGood && !bucket.has(path) ? [`lost copy ${path}`] : [],
    ),
    ...Array.from(bucket.keys()).flatMap((path) =>
      named.has(path) ? [] : [`left copy ${path} that no Export names`],
    ),
    ...Array.from(uploads.values()).flatMap(({ id, sizes }) =>
      sizes.length > 0 ? [`left ${String(sizes.length)} parts of ${id}`] : [],
    ),
  ];
}

async function uncounted(world: World): Promise<ReadonlyArray<string>> {
  const [spent] = await world.rows(
    "select coalesce(sum(micros + check_micros), 0) as micros from x_api_spend",
  );
  const micros = Number(spent?.["micros"]);
  const { billed } = world.outside.x;

  return micros < billed ? [`counted ${String(micros)} of ${String(billed)} billed by X`] : [];
}

export async function endStateOf(world: World): Promise<EndState> {
  const files = await world.files();
  const named = await storedAt(world);
  const names = new Map([
    ...(await pairsIn(world, NAMES)),
    ...Array.from(named, ([key, place]) => {
      const bytes = files.get(place ?? "");

      return [`file ${key}`, bytes === undefined ? "no file" : hashOf(bytes)] as const;
    }),
  ]);
  const form = new Map<string, ReadonlyArray<string>>();
  const problems: Array<string> = [];
  const told: Array<Loose> = [];

  const tables = (await world.rows(TABLES)).flatMap(({ name }) =>
    SKIPPED.has(String(name)) ? [] : [String(name)],
  );
  const whole = await world.reads(tables.map((table) => `select * from ${table}`));
  const wrong = await world.reads(Object.values(PROBLEMS));

  for (const [at, table] of tables.entries()) {
    form.set(table, (whole[at] ?? []).map((row) => masked(table, row, names)).toSorted());
  }

  form.set("files", Array.from(files, ([key, bytes]) => fileLine(key, bytes)).toSorted());

  form.set(
    "notices",
    (await world.rows(SEEN_NOTICES)).map((row) => JSON.stringify(row)),
  );

  for (const [at, what] of Object.keys(PROBLEMS).entries()) {
    for (const row of wrong[at] ?? []) problems.push(`${what} ${JSON.stringify(row)}`);
  }

  for (const telling of world.tells) {
    if ((await world.rows(telling.sql)).length > 0) told.push(telling);
  }

  return {
    form,
    told,
    problems: [
      ...problems,
      ...fileProblems(named, files),
      ...(await bucketProblems(world)),
      ...(await uncounted(world)),
    ],
    effects: world.outside.sent.flatMap(({ method, url, body }) =>
      method === "GET" && !url.startsWith("https://x-api")
        ? []
        : [
            `${method} ${url} ${body}`
              .replaceAll(/tst_[\w-]+/gu, ANY)
              .replaceAll(/"taskId":\d+/gu, "")
              .replaceAll(/(threadsift-[\d-]{10})-[\w-]+/gu, "$1"),
          ],
    ),
  };
}

const CellsSchema = z.record(z.string(), z.union([z.string(), z.number(), z.null()]));

const cellsOf = (row: string): ReadonlyMap<string, string> =>
  new Map(
    Object.entries(CellsSchema.parse(JSON.parse(row))).map(([name, value]) => [
      name,
      JSON.stringify(value),
    ]),
  );

function changedCells(row: string, other: string): ReadonlyArray<string> {
  const before = cellsOf(other);

  return Array.from(cellsOf(row)).flatMap(([name, value]) => {
    const old = before.get(name) ?? "nothing";

    return old === value ? [] : [`${name} ${value.slice(0, 160)} not ${old.slice(0, 160)}`];
  });
}

const LABELS = ["id", "item_id", "kind", "name", "role", "day", "normalized_url"];

function labelOf(row: string): string {
  const cells = cellsOf(row);

  return LABELS.flatMap((name) => {
    const value = cells.get(name);

    return value === undefined ? [] : [`${name}=${value}`];
  }).join(" ");
}

function tableDifference(
  table: string,
  rows: ReadonlyArray<string>,
  others: ReadonlyArray<string>,
): ReadonlyArray<string> {
  const missing = [...others];
  const extra = rows.filter((row) => {
    const at = missing.indexOf(row);

    if (at !== -1) missing.splice(at, 1);

    return at === -1;
  });
  const lines = extra.map((row) => {
    const [nearest] =
      table === "files"
        ? []
        : missing
            .map((other) => ({ other, changed: changedCells(row, other) }))
            .toSorted((one, two) => one.changed.length - two.changed.length);

    if (nearest === undefined || nearest.changed.length > cellsOf(row).size / 2) {
      return `+ ${table} ${row.slice(0, 600)}`;
    }

    missing.splice(missing.indexOf(nearest.other), 1);

    return `~ ${table} ${labelOf(row)}: ${nearest.changed.join(", ")}`;
  });

  return [...lines, ...missing.map((row) => `- ${table} ${row.slice(0, 600)}`)];
}

export function difference(seen: Form, allowed: Form): ReadonlyArray<string> {
  return Array.from(seen).flatMap(([table, rows]) =>
    tableDifference(table, rows, allowed.get(table) ?? []),
  );
}

const MOVES: Readonly<Record<string, Readonly<Record<string, ReadonlyArray<string>>>>> = {
  jobs: { queued: ["running", "done"], running: ["queued", "done"], done: [] },
  ai_tasks: {
    running: ["done", "failed", "reported"],
    reported: ["failed"],
    done: [],
    failed: [],
  },
  exports: {
    running: ["ready", "failed", "removing"],
    ready: ["failed", "removing"],
    failed: ["removing"],
    removing: ["expired"],
    expired: [],
  },
  restores: {
    uploading: ["running", "cancelled", "failed"],
    running: ["paused", "failed", "done", "cancelling", "cancelled"],
    paused: ["running", "cancelling", "cancelled"],
    failed: ["cancelling", "cancelled"],
    cancelling: ["cancelled", "cancel-failed"],
    "cancel-failed": ["cancelling"],
    done: [],
    cancelled: [],
  },
};

const WATCHED = new RegExp(`\\b(?:${Object.keys(MOVES).join("|")})\\b`, "u");

const STATES = Object.keys(MOVES)
  .map((table) => `select '${table} ' || id as at, state as name from ${table}`)
  .join(" union all ");

export async function watchMoves(world: World): Promise<ReadonlyArray<string>> {
  const illegal: Array<string> = [];
  let before = await pairsIn(world, STATES);

  world.stage.onStep = async ({ kind, writes, label }) => {
    if (kind !== "db" || !writes || !WATCHED.test(label)) return;

    const after = await pairsIn(world, STATES);

    for (const [name, state] of after) {
      const old = before.get(name);
      const [table = ""] = name.split(" ");

      if (old !== undefined && old !== state && MOVES[table]?.[old]?.includes(state) !== true) {
        illegal.push(`illegal move of ${name} from ${old} to ${state} in ${label}`);
      }
    }

    before = after;
  };

  return illegal;
}
