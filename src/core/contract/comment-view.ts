import { z } from "zod";

import { CommentNodeSchema } from "./comment-node.ts";
import type { CommentNode } from "./comment-node.ts";
import type { DigestOutcome, ThreadSource } from "./item-contract.ts";
import type { COMMENT_KINDS } from "./reddit-contract.ts";
import { WholeCount } from "./whole-count.ts";

const UnfilteredCauseSchema = z.enum(["pending", "failed", "no-provider", "not-run", "older"]);

export type UnfilteredCause = z.infer<typeof UnfilteredCauseSchema>;

const visibleCount = {
  shown: WholeCount,
  total: z.number().int().positive(),
};

const UnfilteredCount = z.object({ filter: z.literal("unfiltered"), ...visibleCount });
const KeptCount = z.object({ filter: z.literal("kept"), ...visibleCount, kept: WholeCount });

export const CommentCountSchema = z.discriminatedUnion("filter", [UnfilteredCount, KeptCount]);

export type CommentCount = z.infer<typeof CommentCountSchema>;

const ViewSchema = z.discriminatedUnion("filter", [
  z.object({ filter: z.literal("absent") }),
  z.object({ filter: z.literal("removed") }),
  z
    .object({
      filter: z.literal("unfiltered"),
      cause: UnfilteredCauseSchema,
      action: z.enum(["digest", "provider"]).optional(),
    })
    .refine((view) => {
      if (view.action === undefined) return true;
      if (view.cause === "pending") return false;
      if (view.cause === "not-run") return view.action === "digest";
      return view.cause !== "no-provider" || view.action === "provider";
    }),
  z.object({ filter: z.literal("kept") }),
  z.object({ filter: z.literal("nothing-kept") }),
]);

type CommentsFilter = z.infer<typeof ViewSchema>;

export const CommentsViewSchema = z.object({
  archive: z.object({ at: WholeCount, withPost: z.boolean() }).nullable(),
  received: WholeCount,
  nodes: z.array(CommentNodeSchema).readonly(),
  view: ViewSchema,
});

export type { CommentNode };

export type CommentsView = z.infer<typeof CommentsViewSchema>;

export interface CommentRow {
  readonly source: ThreadSource;
  readonly id: string;
  readonly parentId: string | null;
  readonly depth: number;
  readonly kind: (typeof COMMENT_KINDS)[number];
  readonly eligible: boolean;
  readonly kept: boolean;
  readonly readable: boolean;
  readonly author: string | null;
  readonly byAuthor: boolean;
  readonly body: string | null;
  readonly score: number | null;
  readonly postedAt: number | null;
}

export interface ThreadReport {
  readonly archive: Readonly<CommentsView["archive"]>;
  readonly published: boolean;
  readonly digest: {
    readonly outcome: DigestOutcome;
    readonly stored: boolean;
    readonly provider: boolean;
    readonly eligible: boolean;
  };
}

export const NO_COMMENTS: CommentsView = {
  archive: null,
  received: 0,
  nodes: [],
  view: { filter: "absent" },
};

function causeOf(digest: Readonly<ThreadReport["digest"]>): UnfilteredCause {
  const { outcome, stored, provider } = digest;
  if (outcome !== "none") return outcome;

  if (stored) return "older";

  return provider ? "not-run" : "no-provider";
}

function readableWithAncestors(rows: ReadonlyArray<CommentRow>): Set<string> {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const shown = new Set<string>();

  for (const row of rows.filter((candidate) => candidate.readable)) {
    for (
      let at: CommentRow | undefined = row;
      at !== undefined && !shown.has(at.id);
      at = at.parentId === null ? undefined : byId.get(at.parentId)
    ) {
      shown.add(at.id);
    }
  }

  return shown;
}

function shownIds(rows: ReadonlyArray<CommentRow>): ReadonlySet<string> {
  const shown = readableWithAncestors(rows);

  for (const row of rows) {
    if (row.kind === "more" && (row.parentId === null || shown.has(row.parentId))) {
      shown.add(row.id);
    }
  }

  return shown;
}

function nodeOf(row: Readonly<CommentRow>): CommentNode {
  const { id, parentId, depth } = row;

  if (row.kind === "more") return { kind: "more", id, parentId, depth };

  if (!row.readable) {
    return { kind: "stub", id, parentId, depth, reason: row.eligible ? "not-kept" : "dropped" };
  }

  const reply = {
    kind: "comment",
    id,
    parentId,
    depth,
    author: row.author,
    byAuthor: row.byAuthor,
    body: row.body ?? "",
    postedAt: row.postedAt,
  } as const;

  return row.source === "x" ? { ...reply, likes: row.score } : { ...reply, points: row.score };
}

function visibleNodes(rows: ReadonlyArray<CommentRow>): Array<CommentNode> {
  const shown = shownIds(rows);
  const missing = new Set<string>();
  const nodes: Array<CommentNode> = [];

  for (const row of rows) {
    if (!shown.has(row.id)) continue;

    const { parentId } = row;

    if (parentId !== null && !shown.has(parentId) && !missing.has(parentId)) {
      nodes.push({ kind: "stub", id: parentId, parentId: null, depth: 0, reason: "not-saved" });
      missing.add(parentId);
    }

    nodes.push(nodeOf(row));
  }

  return nodes;
}

interface ThreadCounts extends Readonly<Pick<CommentsView, "received">> {
  readonly shown: number;
  readonly kept: number;
}

type Standing = "absent" | "removed" | "kept" | "unfiltered";

function standingOf(
  published: boolean,
  { received, shown }: Readonly<Pick<ThreadCounts, "received" | "shown">>,
): Standing {
  if (received === 0) return "absent";

  if (published) return "kept";

  return shown === 0 ? "removed" : "unfiltered";
}

function viewOf(
  { published, digest }: Readonly<Pick<ThreadReport, "published" | "digest">>,
  counts: Readonly<ThreadCounts>,
): CommentsFilter {
  const standing = standingOf(published, counts);

  switch (standing) {
    case "absent":
      return { filter: "absent" };
    case "removed":
      return { filter: "removed" };
    case "kept":
      return { filter: counts.kept === 0 ? "nothing-kept" : "kept" };
    case "unfiltered": {
      const cause = causeOf(digest);
      const view = { filter: standing, cause } as const;
      if (!digest.eligible || cause === "pending") return view;
      return { ...view, action: digest.provider ? "digest" : "provider" };
    }
    default:
      return standing satisfies never;
  }
}

export function commentsViewOf(
  rows: ReadonlyArray<CommentRow>,
  { archive, published, digest }: Readonly<ThreadReport>,
): CommentsView {
  const comments = rows.filter((row) => row.kind === "comment");

  const counts: ThreadCounts = {
    received: comments.length,
    shown: comments.filter((row) => row.readable).length,
    kept: comments.filter((row) => row.kept).length,
  };

  const view = viewOf({ published, digest }, counts);

  return {
    archive,
    received: counts.received,
    nodes: view.filter === "removed" ? [] : visibleNodes(rows),
    view,
  };
}

export interface CountColumns {
  readonly commentsPublished: boolean;
  readonly commentsReceived: number;
  readonly commentsShown: number;
  readonly commentsKept: number;
  readonly commentsReported: number | null;
}

export function commentCountOf({
  commentsPublished: published,
  commentsReceived: received,
  commentsShown: shown,
  commentsKept: kept,
  commentsReported: reported,
}: Readonly<CountColumns>): CommentCount | null {
  const standing = standingOf(published, { received, shown });
  const visible = { shown, total: Math.max(reported ?? 0, received) };

  if (standing === "kept") return { filter: "kept", ...visible, kept };
  return standing === "unfiltered" ? { filter: "unfiltered", ...visible } : null;
}
