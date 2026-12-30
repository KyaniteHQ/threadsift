import { eq, sql } from "drizzle-orm";

import { supersededTasks } from "../../../core/ai-tasks/ai-task-lifecycle.ts";
import type { DigestLines, SuppliedDigest } from "../../../core/contract/digest-schema.ts";
import { utf8Length } from "../../../core/contract/encoding.ts";
import type { JobOutcome } from "../../../core/jobs/job-outcome.ts";
import { MAX_STALE_REQUEUES } from "../../../core/jobs/job-retry.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { startedAhead } from "../../../core/kernel/in-order.ts";
import { aiTasks } from "../../../core/schema/schema.ts";
import type { GuardedOutcome } from "../../ai/core/guarded-outcome.ts";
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
import { fittedDigest } from "./fitted-digest.ts";
import type { PostSize } from "./fitted-digest.ts";

type CatalogRule =
  | { readonly kind: "checked"; readonly version: number; readonly staleRequeues: number }
  | { readonly kind: "unchecked" };

type DigestSource =
  | { readonly executor: "caller"; readonly keptComments: ReadonlyArray<string> }
  | {
      readonly executor: "model";
      readonly catalog: CatalogRule;
      readonly submitted: ReadonlyArray<string>;
      readonly inReadingLanguage: boolean;
    };

type AnsweredDigest = Readonly<Pick<SuppliedDigest, "title" | "topic" | "tags">> & DigestLines;

type PublishedItem = Readonly<Pick<DigestInput, "id" | "generation" | "supplied">>;

function ruledBy(source: DigestSource, { fromComments }: AnsweredDigest) {
  switch (source.executor) {
    case "caller":
      return {
        asked: source.keptComments,
        inReadingLanguage: false,
        commentsRead: null,
        guard: ({ current }: Readonly<PlacedDigest>) => current,
      };
    case "model": {
      const submitted = new Set(source.submitted);

      return {
        asked: fromComments.flatMap(({ comment }) => (submitted.has(comment) ? [comment] : [])),
        inReadingLanguage: source.inReadingLanguage,
        commentsRead: submitted.size,
        guard: (placed: Readonly<PlacedDigest>) =>
          sql`${catalogGuard(source.catalog, placed)} and ${placed.current}`,
      };
    }
    default:
      return source satisfies never;
  }
}

export async function digestStored(
  db: Database,
  item: PublishedItem,
  digest: AnsweredDigest,
  {
    source,
    post,
    anchors,
  }: Readonly<{ source: DigestSource; post: PostSize; anchors?: Readonly<AnchorSnapshot> }>,
) {
  const tagsRead = startedAhead(knownTags(db, digest));
  const snapshot = { itemId: item.id, generation: item.generation };
  const { asked, inReadingLanguage, commentsRead, guard } = ruledBy(source, digest);
  const comments = await highlightedComments(db, snapshot, asked);
  const lines = fittedDigest(digest, {
    post,
    inReadingLanguage,
    comments: new Map(comments.map(({ id, body }) => [id, utf8Length(body ?? "")])),
  });
  const kept =
    source.executor === "caller"
      ? comments.map(({ id }) => id)
      : lines.fromComments.map(({ comment }) => comment);
  const placed = placedDigest(db, digest, await tagsRead);

  return {
    lines,
    kept,
    stored: {
      also: guard(placed),
      writes: digestWrites(db, {
        stored: {
          itemId: item.id,
          title: digest.title,
          ...lines,
          commentsRead,
          generation: item.generation,
          createdAt: Date.now(),
        },
        placed,
        kept: keptSelection(db, snapshot, kept, comments),
      }),
      settle: (outcome: GuardedOutcome) => anchoredOnKeptComments(db, outcome, snapshot, anchors),
    },
  };
}

export async function publishedByCaller(
  db: Database,
  item: PublishedItem,
  digest: Readonly<SuppliedDigest>,
  {
    jobId,
    post,
    anchors,
  }: Readonly<{ jobId: number; post: PostSize; anchors: Readonly<AnchorSnapshot> }>,
): Promise<JobOutcome> {
  const { kept, stored } = await digestStored(
    db,
    item,
    { ...digest, fromComments: [] },
    { source: { executor: "caller", keptComments: digest.keptComments ?? [] }, post, anchors },
  );

  return storedOutcome(db, stored, {
    current: sql`${generationCurrent(item)} and ${commentsStored({ itemId: item.id, generation: item.generation }, kept)}`,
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
