import { z } from "zod";

import type { Instance } from "./instance.ts";
import { paste, pasteInOrder, until } from "./library-fixtures.ts";
import { seedProposal } from "./proposal-seed.ts";
import { claims, jobsOf, nextSweep, releaseClaim } from "./weekly-claim-fixtures.ts";

export interface Seeded {
  readonly id: number;
  readonly topic: number | null;
  readonly token?: number;
  readonly savedAt?: number;
  readonly title?: string;
  readonly summary?: string;
}

const quoted = (text: string): string => text.replaceAll("'", "''");

export function seedTopics(instance: Instance, names: Readonly<Record<number, string>>): void {
  for (const [id, name] of Object.entries(names)) {
    instance.database.exec(
      "insert into topics (id, key, name) values (?, ?, ?)",
      Number(id),
      name.toLowerCase(),
      name,
    );
  }
}

export function seedDigested(instance: Instance, seeds: ReadonlyArray<Readonly<Seeded>>): void {
  instance.database.script(
    seeds
      .map(({ id, topic, token = id, savedAt = id, title = `Title ${String(id)}`, summary }) => {
        const stored = JSON.stringify({
          title,
          topic: "T",
          tags: [],
          summary: summary ?? `Summary ${String(id)}.`,
          keyPoints: ["K"],
          keptComments: [],
        });

        return `
          insert into items (id, source, kind, normalized_url, original_url, saved_at, topic_id)
            values (${String(id)}, 'other', 'link', 'https://example.com/${String(id)}', 'https://example.com/${String(id)}', ${String(savedAt)}, ${topic === null ? "null" : String(topic)});
          insert or ignore into ai_tasks (id, kind, inputs, input_revision, executor, attempts, deadline, state, item_id)
            values (${String(token)}, 'digest', '{}', 0, 'caller', 1, 0, 'done', ${String(id)});
          insert into digests (item_id, digest, title, topic, task_id, generation, created_at)
            values (${String(id)}, '${quoted(stored)}', '${quoted(title)}', 'T', ${String(token)}, 0, ${String(savedAt)});`;
      })
      .join("\n"),
  );
}

export const tokenOf = (instance: Instance, itemId: number): number => {
  const [row] = instance.database.rows(
    z.object({ task_id: z.number() }),
    "select task_id from digests where item_id = ?",
    itemId,
  );

  if (row === undefined) throw new Error(`Item ${String(itemId)} has no Digest`);

  return row.task_id;
};

export function proposeDisagreement(
  instance: Instance,
  [first, second]: readonly [number, number],
  state = "open",
): number {
  return seedProposal(
    instance,
    "items-disagree",
    {
      fromItemId: first,
      intoItemId: second,
      fromDigest: tokenOf(instance, first),
      intoDigest: tokenOf(instance, second),
    },
    { reason: "They give opposite advice.", state },
  );
}

export const disagreementRows = (instance: Instance) =>
  instance.database.rows(
    z.object({
      id: z.number(),
      from_item_id: z.number(),
      into_item_id: z.number(),
      from_digest: z.number(),
      into_digest: z.number(),
      state: z.string(),
      reason: z.string().nullable(),
    }),
    "select id, from_item_id, into_item_id, from_digest, into_digest, state, reason from proposals join items_disagree_proposals on proposal_id = id order by id",
  );

export const checksOf = (instance: Instance) =>
  instance.database.rows(
    z.object({ topic_id: z.number(), members: z.string() }),
    "select topic_id, members from topic_checks order by topic_id",
  );

const InputSchema = z.object({
  topics: z.array(
    z.object({
      id: z.number(),
      name: z.string(),
      items: z.array(z.object({ id: z.number(), title: z.string(), summary: z.string() })),
    }),
  ),
  decided: z.array(z.tuple([z.number(), z.number()])),
});

export const tasksOf = (instance: Instance) =>
  instance.database.rows(
    z.object({ id: z.number(), inputs: z.string(), item_id: z.number().nullable() }),
    "select id, inputs, item_id from ai_tasks where kind = 'disagreement_proposals' order by id",
  );

export const sentOf = (instance: Instance) =>
  tasksOf(instance).map(({ inputs }) => InputSchema.parse(JSON.parse(inputs)));

export async function runWeek(instance: Instance): Promise<void> {
  const before = tasksOf(instance).length;

  instance.database.exec(
    "update jobs set state = 'done', claim_expires = null where kind = 'disagreement_proposals'",
  );
  releaseClaim(instance, "disagreement_proposals");
  await nextSweep(instance);
  await until(
    "the weekly disagreement stage claimed its run and its job sent a task or finished",
    () => ({
      claimed: claims(instance, "disagreement_proposals").length,
      tasks: tasksOf(instance).length,
      open: jobsOf(instance, "disagreement_proposals").filter(({ state }) => state !== "done")
        .length,
    }),
    ({ claimed, tasks, open }) => claimed === 1 && (tasks > before || open === 0),
  );
}

export interface Pasted {
  readonly topic: string;
  readonly title?: string;
  readonly summary?: string;
  readonly noDigest?: boolean;
}

export function pasteItems(
  instance: Instance,
  specs: ReadonlyArray<Readonly<Pasted>>,
): Promise<ReadonlyArray<number>> {
  return pasteInOrder(
    instance,
    specs.map((spec, at) => [
      `disagree/${String(at)}`,
      {
        title: spec.title ?? `Title ${String(at + 1)}`,
        topic: spec.topic,
        summary: spec.summary ?? `Summary ${String(at + 1)}.`,
        noDigest: spec.noDigest === true,
        url: `https://example.com/disagree/${String(at)}`,
      },
    ]),
  );
}

export async function replaceDigest(
  instance: Instance,
  itemId: number,
  fixture: Readonly<Pick<Pasted, "topic" | "title" | "summary">>,
): Promise<void> {
  const before = tokenOf(instance, itemId);

  const [stored] = instance.database.rows(
    z.object({ original_url: z.string() }),
    "select original_url from items where id = ?",
    itemId,
  );

  if (stored === undefined) throw new Error(`Item ${String(itemId)} is not saved`);

  await paste(instance, "replaced", {
    title: fixture.title ?? `Title ${String(itemId)}`,
    topic: fixture.topic,
    summary: fixture.summary ?? "A replaced summary.",
    url: stored.original_url,
  });
  await until(
    `Item ${String(itemId)} has a new Digest`,
    () => tokenOf(instance, itemId),
    (token) => token !== before,
  );
}

export const taskState = (instance: Instance, id: number): string | undefined =>
  instance.database.rows(
    z.object({ state: z.string() }),
    "select state from ai_tasks where id = ?",
    id,
  )[0]?.state;

export const membersText = (instance: Instance, itemIds: ReadonlyArray<number>): string =>
  itemIds.map((id) => `${String(id)}:${String(tokenOf(instance, id))}`).join(",");
