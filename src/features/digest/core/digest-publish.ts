import { eq, sql } from "drizzle-orm";

import { CommentId } from "../../../core/contract/comment-id.ts";
import type { Digest, ModelDigest } from "../../../core/contract/digest-schema.ts";
import { supersededTasks } from "../../../core/kernel/ai-task-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { guardedOutcome } from "../../../core/kernel/guarded-outcome.ts";
import type { JobOutcome } from "../../../core/kernel/job-outcome.ts";
import { MAX_STALE_REQUEUES } from "../../../core/kernel/job-retry.ts";
import { aiTasks, items } from "../../../core/kernel/schema.ts";
import type { Stored } from "../../ai/core/ai-kind-types.ts";
import { anchoredOutcome, commentIdsOf } from "../../item/core/highlight-publish.ts";
import type { AnchorSnapshot, Publication } from "../../item/core/highlight-publish.ts";
import {
  eligibleAmong,
  highlightedComments,
  selectedBodies,
} from "../../thread/core/thread-selection.ts";
import { catalogCurrent, pinnedCatalog, storedTagNames } from "../../wiki/core/catalog.ts";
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
      readonly taskId: number;
      readonly provider: string;
      readonly model: string | null;
      readonly catalog: CatalogRule;
      readonly submitted: ReadonlyArray<string>;
    };

type PublishedItem = Readonly<Pick<DigestInput, "id" | "generation" | "supplied">>;

function storedDigest(
  item: PublishedItem,
  {
    published,
    commentsRead,
    taskId,
    provider,
    model,
  }: Readonly<{
    published: Readonly<Digest>;
    commentsRead: number | null;
    taskId: number | null;
    provider: string | null;
    model: string | null;
  }>,
) {
  return {
    itemId: item.id,
    title: published.title,
    summary: published.summary,
    keyPoints: published.keyPoints,
    commentsRead,
    taskId,
    provider,
    model,
    generation: item.generation,
    createdAt: Date.now(),
  };
}

function keptCommentsPublication(
  db: Database,
  snapshot: Readonly<{ itemId: number; generation: number }>,
): Publication {
  return {
    owner: eq(items.id, snapshot.itemId),
    displayed: async (current) => ({
      comments: await highlightedComments(db, snapshot, commentIdsOf(current)),
    }),
  };
}

export async function digestStored(
  db: Database,
  item: PublishedItem,
  digest: Readonly<Digest>,
  { source, anchors }: Readonly<{ source: DigestSource; anchors?: Readonly<AnchorSnapshot> }>,
) {
  const { pinned, entries } = await pinnedCatalog(db, digest);
  const snapshot = { itemId: item.id, generation: item.generation };

  const submitted =
    source.executor === "model"
      ? source.submitted
      : await eligibleAmong(db, snapshot, digest.keptComments ?? []);

  const origin = digestOrigin(source, digest, entries, submitted);
  const { published } = origin;
  const ids = published.keptComments ?? [];
  const kept = { ids, bodies: ids.length === 0 ? [] : await selectedBodies(db, snapshot, ids) };

  const tagNames = await storedTagNames(db, entries);

  return {
    also: sql`${origin.catalog} and ${pinned.current} and ${tagNames.current}`,
    writes: digestWrites(db, {
      stored: storedDigest(item, origin),
      entries,
      kept,
      tagNames: tagNames.names,
    }),
    result: published,
    settle: (outcome) =>
      anchoredOutcome(db, outcome, keptCommentsPublication(db, snapshot), anchors),
  } satisfies Stored<ModelDigest>;
}

export async function publishedByCaller(
  db: Database,
  item: PublishedItem,
  digest: Readonly<Digest>,
  { jobId, anchors }: Readonly<{ jobId: number; anchors: Readonly<AnchorSnapshot> }>,
): Promise<JobOutcome> {
  const { also, writes, settle } = await digestStored(db, item, digest, {
    source: { executor: "caller" },
    anchors,
  });

  return settle(
    guardedOutcome(db, sql`${generationCurrent(item)} and ${also}`, {
      writes: [...writes, supersededTasks(db, eq(aiTasks.jobId, jobId))],
    }),
  );
}

function catalogGuard(rule: CatalogRule, entries: Parameters<typeof catalogCurrent>[1]) {
  switch (rule.kind) {
    case "checked":
      return rule.staleRequeues >= MAX_STALE_REQUEUES
        ? sql`1`
        : catalogCurrent(rule.version, entries);
    case "unchecked":
      return sql`1`;
    default: {
      const exhaustive: never = rule;

      return exhaustive;
    }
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
  digest: Readonly<Digest>,
  entries: Parameters<typeof catalogCurrent>[1],
  submitted: ReadonlyArray<string>,
) {
  const published = {
    ...digest,
    keptComments: submittedAmong(digest.keptComments ?? [], submitted),
  };

  switch (source.executor) {
    case "caller":
      return {
        published,
        catalog: sql`1`,
        commentsRead: null,
        taskId: null,
        provider: null,
        model: null,
      };
    case "model":
      return {
        published,
        catalog: catalogGuard(source.catalog, entries),
        commentsRead: source.submitted.length,
        taskId: source.taskId,
        provider: source.provider,
        model: source.model,
      };
    default: {
      const exhaustive: never = source;

      return exhaustive;
    }
  }
}
