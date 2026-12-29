import { z } from "zod";

import type { ProposalState } from "../src/core/contract/proposal-contract.ts";
import { TopicPageSchema } from "../src/core/contract/topic-overview-contract.ts";
import type { topicPages } from "../src/core/schema/schema.ts";
import type { Instance } from "./instance.ts";
import { inOrder, pasteInOrder } from "./library-fixtures.ts";
import { seedProposal } from "./proposal-seed.ts";
import { topicId } from "./topic-accept-fixtures.ts";

const GapSchema = z.object({
  id: z.number(),
  topic_id: z.number(),
  state: z.string(),
  reason: z.string().nullable(),
});

export const gapRows = (instance: Instance) =>
  instance.database.rows(
    GapSchema,
    "select id, topic_id, state, reason from proposals join overview_gap_proposals on proposal_id = id order by id",
  );

export function proposeGap(
  instance: Instance,
  topic: string,
  state: ProposalState = "open",
): number {
  return seedProposal(instance, "overview-gap", { topicId: topicId(instance, topic) }, { state });
}

function pasteInto(instance: Instance, topic: string, slugs: ReadonlyArray<string>) {
  return pasteInOrder(
    instance,
    slugs.map((slug) => [slug, { title: slug, topic }] as const),
  );
}

export async function pasteTopics(
  instance: Instance,
  topics: Readonly<Record<string, ReadonlyArray<string>>>,
): Promise<Readonly<Record<string, ReadonlyArray<number>>>> {
  const made: Record<string, ReadonlyArray<number>> = {};

  await inOrder(Object.entries(topics), async ([topic, slugs]) => {
    made[topic] = await pasteInto(instance, topic, slugs);
  });

  return made;
}

export function storePage(
  instance: Instance,
  topic: string,
  {
    builtFrom,
    overview = "An overview.",
    failure = null,
  }: Readonly<
    Partial<Pick<typeof topicPages.$inferSelect, "overview" | "failure">> & {
      builtFrom: "all" | ReadonlyArray<number>;
    }
  >,
): void {
  const only = builtFrom === "all" ? "" : `and digests.item_id in (${builtFrom.join(", ")})`;

  instance.database.exec(
    `insert or replace into topic_pages (topic_id, overview, revision, built_from, failure)
     select topics.id, ?, 1, coalesce((select json_group_array(json_object('item', digests.item_id, 'digest', digests.id)) from digests join items on items.id = digests.item_id where items.topic_id = topics.id ${only}), '[]'), ?
     from topics where topics.name = ?`,
    overview,
    failure,
    topic,
  );
}

export const body = (error: string) => JSON.stringify({ error });

export const overviewOf = async (instance: Instance, key: string) =>
  (await instance.read("GET", `/api/topics/${key}`, TopicPageSchema)).overview;

export const jobTopics = (instance: Instance) =>
  instance.database
    .rows(
      z.object({ name: z.string() }),
      "select topics.name as name from jobs join topics on topics.id = jobs.topic_id where jobs.kind = 'topic_overview' order by jobs.id",
    )
    .map(({ name }) => name);

export const rowStates = (instance: Instance) =>
  gapRows(instance).map(({ id, state }) => [id, state]);

export const overviewJobs = (instance: Instance) =>
  instance.database.rows(
    z.object({ id: z.number(), topic_id: z.number(), state: z.string() }),
    "select id, topic_id, state from jobs where kind = 'topic_overview' order by id",
  );

export const failureOf = (instance: Instance, topic: string): string | null | undefined =>
  instance.database.rows(
    z.object({ failure: z.string().nullable() }),
    "select topic_pages.failure as failure from topic_pages join topics on topics.id = topic_pages.topic_id where topics.name = ?",
    topic,
  )[0]?.failure;
