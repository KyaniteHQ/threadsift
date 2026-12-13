import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { z } from "zod";

import type { OverviewGapProposal, ProposalPage } from "../src/core/contract/proposal-contract.ts";
import { SECOND_MS } from "../src/core/contract/time-units.ts";
import { failRefresh } from "./fetchers/held.mts";
import type { Instance } from "./instance.ts";
import { inOrder, paste, pasteInOrder, until } from "./library-fixtures.ts";
import { listening } from "./loopback-server.ts";
import { seedTopicItems } from "./pin-fixtures.ts";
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

export const gapTopics = (instance: Instance): ReadonlyArray<string> =>
  instance.database
    .rows(
      z.object({ name: z.string() }),
      "select topics.name as name from proposals join overview_gap_proposals on proposal_id = proposals.id join topics on topics.id = topic_id order by proposals.id",
    )
    .map(({ name }) => name);

export function proposeGap(instance: Instance, topic: string, state = "open"): number {
  return seedProposal(
    instance,
    "overview-gap",
    { topicId: topicId(instance, topic) },
    { reason: "plain-check", state },
  );
}

export function pasteInto(instance: Instance, topic: string, slugs: ReadonlyArray<string>) {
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

export function addTopics(
  instance: Instance,
  topics: ReadonlyArray<Readonly<{ id: number; name: string; items: number; from: number }>>,
): void {
  topics.forEach(({ id, name, items, from }) => {
    instance.database.exec("insert into topics (id, name, key) values (?, ?, ?)", id, name, name);
    seedTopicItems(instance, { topicId: id, name, from, items });
  });
}

export function storePage(
  instance: Instance,
  topic: string,
  {
    builtFrom,
    overview = "An overview.",
    failure = null,
  }: Readonly<{
    builtFrom: "all" | ReadonlyArray<number>;
    failure?: string | null;
    overview?: string;
  }>,
): void {
  const only = builtFrom === "all" ? "" : `and digests.item_id in (${builtFrom.join(", ")})`;

  instance.database.exec(
    `insert or replace into topic_pages (topic_id, overview, revision, built_from, failure, updated_at)
     select topics.id, ?, 1, coalesce((select json_group_array(json_object('item', digests.item_id, 'digest', digests.task_id)) from digests join items on items.id = digests.item_id where items.topic_id = topics.id ${only}), '[]'), ?, 1
     from topics where topics.name = ?`,
    overview,
    failure,
    topic,
  );
}

const OPEN_JOBS = {
  queued: "'queued', 0, 0, 9999999999999, null",
  running: "'running', 0, 0, 1, 9999999999999",
} as const;

export const overviewJobStatement = (
  itemId: number,
  state: keyof typeof OPEN_JOBS = "queued",
): string =>
  `insert into jobs (kind, item_id, address, state, attempts, stale_requeues, next_attempt_at, claim_expires, topic_id) select 'topic_overview', id, original_url, ${OPEN_JOBS[state]}, topic_id from items where id = ${String(itemId)}`;

export function queueOverview(
  instance: Instance,
  itemId: number,
  state: keyof typeof OPEN_JOBS = "queued",
): void {
  instance.database.exec(overviewJobStatement(itemId, state));
}

export const body = (error: string) => JSON.stringify({ error });

export const jobOwners = (instance: Instance) =>
  overviewJobs(instance).map(({ item_id }) => item_id);

export const jobTopicsOf = (instance: Instance, itemId: number) =>
  instance.database
    .rows(
      z.object({ name: z.string() }),
      "select topics.name as name from jobs join topics on topics.id = jobs.topic_id where jobs.kind = 'topic_overview' and jobs.item_id = ? order by jobs.id",
      itemId,
    )
    .map(({ name }) => name);

export const rowStates = (instance: Instance) =>
  gapRows(instance).map(({ id, state }) => [id, state]);

export const overviewJobsById = (instance: Instance) =>
  instance.database.rows(
    z.object({ id: z.number(), topic_id: z.number().nullable(), state: z.string() }),
    "select id, topic_id, state from jobs where kind = 'topic_overview' order by id",
  );

export const overviewJobs = (instance: Instance) =>
  instance.database.rows(
    z.object({ id: z.number(), item_id: z.number(), state: z.string() }),
    "select id, item_id, state from jobs where kind = 'topic_overview' order by id",
  );

export const RETRY_AFTER_SECONDS = 3600;

export const RETRY_AFTER_MS = RETRY_AFTER_SECONDS * SECOND_MS;

export const waitingOverviews = (instance: Instance) =>
  instance.database.rows(
    z.object({ id: z.number(), attempts: z.number(), next_attempt_at: z.number() }),
    "select id, attempts, next_attempt_at from jobs where kind = 'topic_overview' and state = 'queued' order by id",
  );

export const runningOverview = (instance: Instance): number | undefined =>
  instance.database.rows(
    z.object({ id: z.number() }),
    "select id from jobs where kind = 'topic_overview' and state = 'running'",
  )[0]?.id;

export const digestWait = (instance: Instance, itemId: number) =>
  instance.database.rows(
    z.object({ attempts: z.number(), next_attempt_at: z.number() }),
    "select attempts, next_attempt_at from jobs where kind = 'digest' and item_id = ? and state = 'queued'",
    itemId,
  )[0];

const generationOf = (instance: Instance, itemId: number): number | undefined =>
  instance.database.rows(
    z.object({ generation: z.number() }),
    "select generation from items where id = ?",
    itemId,
  )[0]?.generation;

export const failureOf = (instance: Instance, topic: string): string | null | undefined =>
  instance.database.rows(
    z.object({ failure: z.string().nullable() }),
    "select topic_pages.failure as failure from topic_pages join topics on topics.id = topic_pages.topic_id where topics.name = ?",
    topic,
  )[0]?.failure;

export function gapsOf(page: Readonly<ProposalPage>): ReadonlyArray<OverviewGapProposal> {
  return page.proposals.filter((row) => row.kind === "overview-gap");
}

export function sole(gaps: ReadonlyArray<OverviewGapProposal>): OverviewGapProposal {
  const [first, ...rest] = gaps;

  assert.ok(first !== undefined && rest.length === 0, "one overview-gap row is listed");

  return first;
}

const HELD_TEXT = "The held Item's own text";

export const HELD_URL = "https://held.test/item";

export const HELD_FETCHER = new URL("./fetchers/held.mts", import.meta.url).href;

async function refreshWithDigest(instance: Instance, title: string): Promise<void> {
  const digest = {
    title,
    topic: "Reading",
    tags: [],
    summary: "A short summary.",
    keyPoints: ["One point"],
    keptComments: [],
  };
  const { status } = await instance.send("POST", "/api/items", { url: HELD_URL, digest });

  assert.ok(status >= 200 && status < 300, String(status));
}

const fetchOpen = (instance: Instance, itemId: number): boolean =>
  instance.database.rows(
    z.object({ id: z.number() }),
    "select id from jobs where kind = 'fetch' and item_id = ? and state in ('queued', 'running')",
    itemId,
  ).length > 0;

export const retryAfterProvider = async (instance: Instance) => {
  let open = 0;
  let peak = 0;
  let heldRequests = 0;
  const answers = new Map<number, number>();
  const held = Promise.withResolvers<void>();

  const server = await listening(async (request) => {
    const prompt = await request.text();
    const overviewJob = prompt.includes("Revise the overview of one Topic")
      ? runningOverview(instance)
      : undefined;

    if (prompt.includes(HELD_TEXT)) {
      heldRequests += 1;
      await held.promise;
    }

    if (overviewJob !== undefined) {
      open += 1;
      peak = Math.max(peak, open);
      await delay(1500);
      open -= 1;
      answers.set(overviewJob, Date.now());
    }

    return new Response("{}", {
      status: 429,
      headers: { "retry-after": String(RETRY_AFTER_SECONDS) },
    });
  });

  return {
    server,
    answers,
    release: held.resolve,
    peak: () => peak,
    heldRequests: () => heldRequests,
  };
};

export async function refusedAfterInputMoved(
  instance: Instance,
  provider: Readonly<Awaited<ReturnType<typeof retryAfterProvider>>>,
): Promise<Readonly<{ itemId: number; released: number }>> {
  const held = { title: "held", url: HELD_URL, noDigest: true, unsettled: true };
  const itemId = await paste(instance, "held", { ...held, postText: HELD_TEXT });
  await until("the Digest request reaches the Provider", provider.heldRequests, (n) => n === 1);
  const generation = generationOf(instance, itemId) ?? 0;

  await paste(instance, "held", { ...held, postText: `${HELD_TEXT}, replaced` });
  await until(
    "the replacement is published",
    () => generationOf(instance, itemId) ?? 0,
    (now) => now > generation,
  );
  await refreshWithDigest(instance, "Held");
  const released = Date.now();
  provider.release();

  await until("the refusal is written", () => digestWait(instance, itemId), Boolean);
  failRefresh();
  await until(
    "the refresh fails",
    () => fetchOpen(instance, itemId),
    (open) => !open,
  );

  return { itemId, released };
}
