import { createHash } from "node:crypto";

import { z } from "zod";

import { HOUR_MS } from "../src/core/contract/time-units.ts";
import { picksFor } from "./bot-task-fixtures.ts";
import type { BotLibrary } from "./bot-task-fixtures.ts";
import { snapshotBefore } from "./instance-database.ts";
import type { Instance, Json } from "./instance.ts";

export { jobRow } from "./job-fixtures.ts";

const TaskRowSchema = z.object({
  id: z.number(),
  state: z.string(),
  refusal: z.string().nullable(),
  status: z.number().nullable(),
  result: z.string().nullable(),
  callback_hash: z.string().nullable(),
  job_id: z.number().nullable(),
  context: z.string().nullable(),
  sent_at: z.number().nullable(),
  answered_at: z.number().nullable(),
  deadline: z.number(),
  attempts: z.number(),
  executor: z.string(),
  kind: z.string(),
});

export function taskRows(instance: Instance, where = "1 = 1", ...params: ReadonlyArray<number>) {
  return instance.database.rows(
    TaskRowSchema,
    `select id, state, refusal, status, result, callback_hash, job_id, context, sent_at, answered_at, deadline, attempts, executor, kind from ai_tasks where ${where} order by id`,
    ...params,
  );
}

export function taskRow(instance: Instance, id: number) {
  const [row] = taskRows(instance, "id = ?", id);

  if (row === undefined) throw new Error(`no task ${String(id)}`);

  return row;
}

export function reclaimed(instance: Instance, job: Readonly<{ id: number }>): void {
  instance.database.exec(
    "update jobs set state = 'running', claim_expires = ? where id = ?",
    Date.now() + HOUR_MS,
    job.id,
  );
}

export function insertedTask(
  instance: Instance,
  { kind, executor, token }: Readonly<{ kind: string; executor: string; token: string }>,
): number {
  instance.database.exec(
    "insert into ai_tasks (kind, inputs, input_revision, executor, attempts, deadline, state, callback_hash) values (?, '{}', 0, ?, 1, ?, 'running', ?)",
    kind,
    executor,
    Date.now() + HOUR_MS,
    digestOfToken(token),
  );

  const [row] = instance.database.rows(
    z.object({ id: z.number() }),
    "select id from ai_tasks where callback_hash = ?",
    digestOfToken(token),
  );

  if (row === undefined) throw new Error("the task was not stored");

  return row.id;
}

export function digestOfToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function topicFailures(instance: Instance) {
  return instance.database.rows(
    z.object({ topic_id: z.number(), failure: z.string().nullable() }),
    "select topic_id, failure from topic_pages order by topic_id",
  );
}

const LIBRARY_TABLES = [
  "digests",
  "topic_pages",
  "proposals",
  "topic_checks",
  "log_entries",
] as const;

export function libraryDump(instance: Instance, jobId: number): string {
  return JSON.stringify([
    ...LIBRARY_TABLES.map((table) =>
      instance.database.rows(z.looseObject({}), `select * from ${table} order by 1`),
    ),
    instance.database.rows(
      z.looseObject({}),
      "select * from ai_tasks where job_id = ? order by 1",
      jobId,
    ),
  ]);
}

const PageSchema = z.object({
  overview: z.string(),
  revision: z.number(),
  built_from: z.array(z.object({ item: z.number(), digest: z.number() })),
});

export function topicPage(instance: Instance, topicId: number) {
  const [page] = instance.database.rows(
    z.object({ overview: z.string(), revision: z.number(), built_from: z.string() }),
    "select overview, revision, built_from from topic_pages where topic_id = ?",
    topicId,
  );

  return page === undefined
    ? null
    : PageSchema.parse({ ...page, built_from: z.json().parse(JSON.parse(page.built_from)) });
}

interface AnsweredPick {
  readonly library: BotLibrary;
  readonly job: number;
  readonly task: number;
}

export const ANSWERED_PICK: AnsweredPick = {
  library: { source: 1, candidates: [2, 3] },
  job: 5,
  task: 21,
};

export const RETAGGED_PICK: AnsweredPick = {
  library: { source: 3, candidates: [2, 1] },
  job: 6,
  task: 22,
};

const FAR = 4_000_000_000_000;

const quoted = (value: Json): string => `'${JSON.stringify(value).replaceAll("'", "''")}'`;

const seenAt = (id: number, tags: ReadonlyArray<string>) => ({
  id,
  digest: 10 + id,
  storedTags: JSON.stringify(tags),
  storedTopic: "Lattices",
});

function seededItem(id: number, tags: ReadonlyArray<string>): string {
  const address = `https://example.com/answered/${String(id)}`;
  const title = `Quasar lattice ${String(id)}`;
  const digest = { title, topic: "Lattices", tags, summary: "A summary.", keyPoints: ["One"] };

  return `
    insert into items (id, source, kind, normalized_url, original_url, saved_at, title, post_text, topic_id)
      values (${String(id)}, 'article', 'article', '${address}', '${address}', 1, '${title}', 'Text.', 1);
    insert into digests (id, item_id, digest, title, topic, generation, created_at)
      values (${String(10 + id)}, ${String(id)}, ${quoted(digest)}, '${title}', 'Lattices', 0, 1);
    insert into item_tags (item_id, tag_id) select ${String(id)}, id from tags where name in (select value from json_each(${quoted(tags)}));`;
}

function seededPick({ library, job, task }: AnsweredPick): string {
  const [picked, other] = library.candidates;
  const context = {
    source: seenAt(library.source, ["quasar", "decoder"]),
    sent: [seenAt(picked, ["quasar"]), seenAt(other, ["quasar"])],
  };

  return `
    insert into jobs (id, kind, item_id, state, next_attempt_at)
      values (${String(job)}, 'related_pick', ${String(library.source)}, 'queued', ${String(FAR)});
    insert into ai_tasks (id, kind, inputs, input_revision, executor, attempts, deadline, state, result, item_id, job_id, context, sent_at, answered_at)
      values (${String(task)}, 'related_pick', '{}', ${String(10 + library.source)}, 'grok-bot', 1, ${String(FAR)}, 'running', ${quoted(picksFor(picked))}, ${String(library.source)}, ${String(job)}, ${quoted(context)}, 1, 2);`;
}

export function picksAnsweredBeforeDigestColumns(): Uint8Array {
  return snapshotBefore(
    "0011_digest_columns.sql",
    `
    insert into topics (id, key, name) values (1, 'lattices', 'Lattices');
    insert into tags (id, key, name) values (1, 'quasar', 'quasar'), (2, 'decoder', 'decoder');
    ${seededItem(1, ["quasar", "decoder"])}
    ${seededItem(2, ["quasar"])}
    ${seededItem(3, ["quasar"])}
    ${seededPick(ANSWERED_PICK)}
    ${seededPick(RETAGGED_PICK)}`,
  );
}
