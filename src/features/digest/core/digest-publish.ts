import { eq, sql } from "drizzle-orm";

import { supersededTasks } from "../../../core/ai-tasks/ai-task-lifecycle.ts";
import { CommentId } from "../../../core/contract/comment-id.ts";
import type { Digest, ModelDigest } from "../../../core/contract/digest-schema.ts";
import type { JobOutcome } from "../../../core/jobs/job-outcome.ts";
import { MAX_STALE_REQUEUES } from "../../../core/jobs/job-retry.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { startedAhead } from "../../../core/kernel/in-order.ts";
import { aiTasks } from "../../../core/schema/schema.ts";
import type { Stored } from "../../ai/core/guarded-outcome.ts";
import { storedOutcome } from "../../ai/core/guarded-outcome.ts";
import { knownTags, placedDigest } from "../../catalog/core/digest-placed.ts";
import type { PlacedDigest } from "../../catalog/core/digest-placed.ts";
import { anchoredOnKeptComments } from "../../item/core/highlight-publish.ts";
import type { AnchorSnapshot } from "../../item/core/highlight-publish.ts";
import {
  commentsStored,
  highlightedComments,
  keptSelection,
} from "../../item/core/thread-selection.ts";
import { generationCurrent } from "./digest-input.ts";
import type { DigestInput } from "./digest-input.ts";
import { digestWrites } from "./digest-writes.ts";

type CatalogRule =
  | { readonly kind: "checked"; readonly version: number; readonly staleRequeues: number }
  | { readonly kind: "unchecked" };

type DigestSource =
  | { readonly executor: "caller" }
  | {
      readonly executor: "model";
      readonly catalog: CatalogRule;
      readonly submitted: ReadonlyArray<string>;
    };

type PublishedItem = Readonly<Pick<DigestInput, "id" | "generation" | "supplied">>;

function storedDigest(
  item: PublishedItem,
  {
    published,
    commentsRead,
  }: Readonly<{ published: Readonly<Digest>; commentsRead: number | null }>,
) {
  return {
    itemId: item.id,
    title: published.title,
    summary: published.summary,
    keyPoints: published.keyPoints,
    commentsRead,
    generation: item.generation,
    createdAt: Date.now(),
  };
}

export async function digestStored(
  db: Database,
  item: PublishedItem,
  digest: Readonly<Digest>,
  { source, anchors }: Readonly<{ source: DigestSource; anchors?: Readonly<AnchorSnapshot> }>,
) {
  const tagsRead = startedAhead(knownTags(db, digest));
  const snapshot = { itemId: item.id, generation: item.generation };

  const sent = digest.keptComments ?? [];
  const asked = source.executor === "model" ? submittedAmong(sent, source.submitted) : sent;
  const comments = await highlightedComments(db, snapshot, asked);

  const keptComments =
    source.executor === "model"
      ? asked
      : submittedAmong(
          sent,
          comments.map(({ id }) => id),
        );

  const published = { ...digest, keptComments };
  const kept = keptSelection(db, snapshot, keptComments, comments);
  const placed = placedDigest(db, digest, await tagsRead);
  const origin = digestOrigin(source, published, placed);

  return {
    also: sql`${origin.catalog} and ${placed.current}`,
    writes: digestWrites(db, {
      stored: storedDigest(item, origin),
      placed,
      kept,
    }),
    result: published,
    settle: (outcome) => anchoredOnKeptComments(db, outcome, snapshot, anchors),
  } satisfies Stored<ModelDigest>;
}

export async function publishedByCaller(
  db: Database,
  item: PublishedItem,
  digest: Readonly<Digest>,
  { jobId, anchors }: Readonly<{ jobId: number; anchors: Readonly<AnchorSnapshot> }>,
): Promise<JobOutcome> {
  const stored = await digestStored(db, item, digest, {
    source: { executor: "caller" },
    anchors,
  });

  return storedOutcome(db, stored, {
    current: sql`${generationCurrent(item)} and ${commentsStored({ itemId: item.id, generation: item.generation }, stored.result.keptComments)}`,
    closing: [supersededTasks(db, eq(aiTasks.jobId, jobId))],
  });
}

function catalogGuard(rule: CatalogRule, placed: Readonly<PlacedDigest>) {
  switch (rule.kind) {
    case "checked":
      return rule.staleRequeues >= MAX_STALE_REQUEUES ? sql`1` : placed.knownAt(rule.version);
    case "unchecked":
      return sql`1`;
    default:
      return rule satisfies never;
  }
}

function submittedAmong(
  ids: ReadonlyArray<string>,
  submitted: ReadonlyArray<string>,
): ReadonlyArray<string> {
  const allowed = new Set(submitted);

  return [...new Set(ids)].filter((id) => allowed.has(id) && CommentId.safeParse(id).success);
}

function digestOrigin(
  source: DigestSource,
  published: Readonly<Digest>,
  placed: Readonly<PlacedDigest>,
) {
  switch (source.executor) {
    case "caller":
      return {
        published,
        catalog: sql`1`,
        commentsRead: null,
      };
    case "model":
      return {
        published,
        catalog: catalogGuard(source.catalog, placed),
        commentsRead: source.submitted.length,
      };
    default:
      return source satisfies never;
  }
}
