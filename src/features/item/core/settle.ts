import { and, eq, notExists, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { SuppliedDigest } from "../../../core/contract/digest-schema.ts";
import { SOURCE_OF_KIND } from "../../../core/contract/item-contract.ts";
import { isRetryable } from "../../../core/contract/read-outcome.ts";
import { articleWordCount } from "../../../core/contract/text-projection.ts";
import type { XReadNote } from "../../../core/contract/x-read-note.ts";
import { capturedPageOf, pageCaptured } from "../../../core/kernel/captured-page.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { HOLDS_CONTENT } from "../../../core/kernel/holds-content.ts";
import { hasOpenJob } from "../../../core/kernel/job-rows.ts";
import { items } from "../../../core/kernel/schema.ts";
import type { ItemRow } from "../../../core/kernel/schema.ts";
import {
  suppliedChangeOf,
  suppliedChanged,
  suppliedDropped,
} from "../../../core/kernel/supplied-digest.ts";
import type { Concluded, Content } from "../../media/core/details.ts";
import type { StoredThread } from "../../thread/core/stored-thread.ts";

export type Settled = Pick<ItemRow, "fetch" | "xNote"> &
  Readonly<{ reason: ItemRow["reason"] | SQL<ItemRow["reason"]> }> &
  Partial<
    Pick<
      ItemRow,
      | "title"
      | "author"
      | "community"
      | "fetchedAt"
      | "source"
      | "kind"
      | "postText"
      | "postedAt"
      | "articleWords"
    >
  >;

const NO_TEXT = { postText: null, postedAt: null } as const;

function textFields(content: Readonly<Content>) {
  switch (content.kind) {
    case "article":
    case "page":
      return { postText: content.postText, postedAt: content.postedAt };
    case "thread":
      return { postText: content.thread.postText, postedAt: content.thread.postedAt };
    case "github-repo":
      return { postText: content.readme, postedAt: null };
    case "link":
    case "empty-page":
      return NO_TEXT;
    default: {
      const exhaustive: never = content;

      throw new Error(exhaustive);
    }
  }
}

function contentFields(content: Readonly<Content>) {
  switch (content.kind) {
    case "page":
    case "empty-page":
    case "thread":
      return textFields(content);
    case "article":
    case "github-repo":
    case "link":
      return { source: SOURCE_OF_KIND[content.kind], kind: content.kind, ...textFields(content) };
    default: {
      const exhaustive: never = content;

      throw new Error(exhaustive);
    }
  }
}

export function postTextOf(fetched: Readonly<Concluded>): string | null | undefined {
  const content = fetched.status === "ok" ? fetched.found.content : null;

  return content === null ? undefined : textFields(content).postText;
}

export function settle(
  fetched: Readonly<Concluded>,
  now: number,
  row: "new" | "stored" = "stored",
): Settled {
  const xNote = fetched.note ?? null;

  if (fetched.status === "ok") {
    const { content, ...found } = fetched.found;

    const settled: Settled = {
      reason: null,
      fetch: "ok",
      xNote,
      ...found,
      fetchedAt: now,
    };

    return content === null
      ? settled
      : {
          ...settled,
          ...contentFields(content),
          articleWords:
            content.kind === "article"
              ? (content.articleWords ?? articleWordCount(content.postText)) || null
              : null,
        };
  }

  const result = fetched.status;

  if (!isRetryable(result)) return { reason: null, fetch: result, xNote };

  return {
    reason:
      row === "new"
        ? result
        : sql<typeof result | null>`case when ${HOLDS_CONTENT} then null else ${result} end`,
    fetch: result,
    xNote,
  };
}

export function fetchedThread(
  thread: Readonly<StoredThread>,
  note: XReadNote | null = null,
): Concluded {
  const { title, author, community } = thread;
  const found = {
    title,
    author,
    community,
    content: { kind: "thread", thread },
  } as const;

  return note === null ? { status: "ok", found } : { status: "ok", found, note };
}

export function withdrawnFetch(
  db: Database,
  itemId: number,
  fetch: "status" | "unreadable",
  xNote: XReadNote | null,
) {
  return [
    db.update(items).set({ fetch, xNote, reason: null }).where(eq(items.id, itemId)),
    suppliedDropped(db, eq(items.id, itemId)),
  ] as const;
}

export function reopenedFetch(db: Database, where: SQL) {
  return db.update(items).set({ reason: null }).where(where);
}

export function clearedForRefetch(db: Database, where: SQL) {
  return [suppliedDropped(db, where), reopenedFetch(db, where)] as const;
}

export function heldInput(
  db: Database,
  { normalizedUrl, address }: Readonly<{ normalizedUrl: string; address: string }>,
  {
    page,
    digest,
  }: Readonly<{ page: string | undefined; digest: Readonly<SuppliedDigest> | undefined }>,
) {
  return [
    ...(page === undefined ? [] : [pageCaptured(db, { normalizedUrl, address, page })]),
    ...suppliedChanged(db, eq(items.normalizedUrl, normalizedUrl), suppliedChangeOf(digest)),
  ];
}

export function settledWhileIdle(db: Database, itemId: number, settled: Readonly<Settled>) {
  return [
    suppliedDropped(db, and(eq(items.id, itemId), notExists(hasOpenJob("digest"))) ?? sql`0`),
    db
      .update(items)
      .set(settled)
      .where(and(eq(items.id, itemId), notExists(hasOpenJob()))),
  ] as const;
}

export function failedFetch(
  db: Database,
  itemId: number,
  reason: "gave-up" | "rate-limited",
  xNote: XReadNote | SQL<XReadNote | null> | null,
  keepsSupplied: Readonly<SQLWrapper> = sql`0`,
) {
  return [
    db.update(items).set({ reason, xNote }).where(eq(items.id, itemId)),
    suppliedDropped(db, sql`${items.id} = ${itemId} and not (${keepsSupplied})`),
  ] as const;
}

export function staleDigestCleared(
  db: Database,
  where: Readonly<SQLWrapper>,
  replacement: string | null,
) {
  const held = capturedPageOf(items.id);

  return suppliedDropped(
    db,
    sql`${where} and ${held} is not null and ${held} is not ${replacement}`,
  );
}
