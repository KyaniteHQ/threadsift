import { z } from "zod";

import { DigestIdSchema } from "../src/core/contract/digest-schema.ts";
import type { DigestId } from "../src/core/contract/digest-schema.ts";
import type { ProposalState } from "../src/core/contract/proposal-contract.ts";
import { parsedJson } from "../src/core/kernel/parsed-json.ts";
import type { Instance } from "./instance.ts";
import { paste, pasteInOrder, until } from "./library-fixtures.ts";
import { seedProposal } from "./proposal-seed.ts";
import type { PromptRecorder } from "./sent-prompts.ts";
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
      .map(
        ({
          id,
          topic,
          token = id,
          savedAt = id,
          title = `Title ${String(id)}`,
          summary = `Summary ${String(id)}.`,
        }) => `
          insert into items (id, source, kind, normalized_url, original_url, saved_at, topic_id)
            values (${String(id)}, 'other', 'link', 'https://example.com/${String(id)}', 'https://example.com/${String(id)}', ${String(savedAt)}, ${topic === null ? "null" : String(topic)});
          insert into digests (id, item_id, title, summary, key_points, generation, created_at)
            values (${String(token)}, ${String(id)}, '${quoted(title)}', '${quoted(summary)}', '["K"]', 0, ${String(savedAt)});`,
      )
      .join("\n"),
  );
}

export const tokenOf = (instance: Instance, itemId: number): DigestId => {
  const [row] = instance.database.rows(
    z.object({ id: DigestIdSchema }),
    "select id from digests where item_id = ?",
    itemId,
  );

  if (row === undefined) throw new Error(`Item ${String(itemId)} has no Digest`);

  return row.id;
};

export function proposeDisagreement(
  instance: Instance,
  [first, second]: readonly [number, number],
  state: ProposalState = "open",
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
    z.object({ id: z.number(), state: z.string(), item_id: z.number().nullable() }),
    "select id, state, item_id from ai_tasks where kind = 'disagreement_proposals' order by id",
  );

export const sentTopicsOf = (text: string) => InputSchema.parse(JSON.parse(text));

export const promptsOf = (provider: PromptRecorder) =>
  provider.prompts().filter((prompt) => parsedJson(InputSchema, prompt) !== null);

export const sentOf = (provider: PromptRecorder) =>
  promptsOf(provider).map((prompt) => sentTopicsOf(prompt));

export async function runWeek(instance: Instance): Promise<void> {
  const settled = () => tasksOf(instance).filter(({ state }) => state !== "running").length;
  const before = settled();

  instance.database.exec(
    "update jobs set state = 'done', claim_expires = null where kind = 'disagreement_proposals'",
  );
  releaseClaim(instance, "disagreement_proposals");
  await nextSweep(instance);
  await until(
    "the weekly disagreement stage claimed its run and its job settled a task or finished",
    () => ({
      claimed: claims(instance, "disagreement_proposals").length,
      tasks: settled(),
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
