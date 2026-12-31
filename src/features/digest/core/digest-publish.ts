import { eq, sql } from "drizzle-orm";

import { supersededTasks } from "../../../core/ai-tasks/ai-task-lifecycle.ts";
import type { DigestLines, SuppliedDigest } from "../../../core/contract/digest-schema.ts";
import { utf8Length } from "../../../core/contract/encoding.ts";
import type { JobOutcome } from "../../../core/jobs/job-outcome.ts";
import { MAX_STALE_REQUEUES } from "../../../core/jobs/job-retry.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { startedAhead } from "../../../core/kernel/in-order.ts";
import { aiTasks } from "../../../core/schema/schema.ts";
import type { digests } from "../../../core/schema/schema.ts";
import type { GuardedOutcome } from "../../ai/core/guarded-outcome.ts";
import { storedOutcome } from "../../ai/core/guarded-outcome.ts";
import { knownNames, placedDigest } from "../../catalog/core/digest-placed.ts";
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
  | { readonly kind: "checked"; readonly version: string; readonly staleRequeues: number }
  | { readonly kind: "unchecked" };

type AnsweredDigest = Readonly<Pick<SuppliedDigest, "title" | "topic" | "tags">> & DigestLines;

type PublishedItem = Readonly<Pick<DigestInput, "id" | "generation" | "supplied">>;

interface DigestTerms {
  readonly post: PostSize;
  readonly inReadingLanguage: boolean;
  readonly languages: Readonly<Pick<typeof digests.$inferSelect, "language" | "postLanguage">>;
  readonly commentsRead: number | null;
  readonly catalog: CatalogRule;
  readonly keptComments?: ReadonlyArray<string>;
  readonly anchors?: Readonly<AnchorSnapshot>;
}

export async function digestStored(
  db: Database,
  item: PublishedItem,
  digest: AnsweredDigest,
  {
    post,
    inReadingLanguage,
    languages,
    commentsRead,
    catalog,
    keptComments = [],
    anchors,
  }: Readonly<DigestTerms>,
) {
  const namesRead = startedAhead(knownNames(db, digest));
  const snapshot = { itemId: item.id, generation: item.generation };
  const comments = await highlightedComments(db, snapshot, [
    ...keptComments,
    ...digest.fromComments.map(({ comment }) => comment),
  ]);
  const { chosen, lines } = fittedDigest(digest, {
    post,
    inReadingLanguage,
    comments: new Map(comments.map(({ id, body }) => [id, utf8Length(body ?? "")])),
  });
  const asked = new Set([...keptComments, ...chosen]);
  const kept = comments.flatMap(({ id }) => (asked.has(id) ? [id] : []));
  const placed = placedDigest(db, digest, await namesRead);

  return {
    kept,
    stored: {
      also: sql`${catalogGuard(catalog, placed)} and ${placed.current}`,
      writes: digestWrites(db, {
        stored: {
          itemId: item.id,
          title: digest.title,
          ...lines,
          commentsRead,
          generation: item.generation,
          createdAt: Date.now(),
          ...languages,
        },
        placed,
        kept: keptSelection(db, snapshot, kept),
      }),
      settle: (outcome: GuardedOutcome) =>
        anchoredOnKeptComments(db, outcome, snapshot, comments, anchors),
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
    {
      post,
      inReadingLanguage: false,
      languages: { language: null, postLanguage: null },
      commentsRead: null,
      catalog: { kind: "unchecked" },
      keptComments: digest.keptComments ?? [],
      anchors,
    },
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
