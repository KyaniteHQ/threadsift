import { sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import { SOURCE_OF_KIND } from "../../../core/contract/item-contract.ts";
import { isRetryable } from "../../../core/contract/read-outcome.ts";
import { articleWordCount } from "../../../core/contract/text-projection.ts";
import type { XReadNote } from "../../../core/contract/x-read-note.ts";
import { suppliedDropped } from "../../../core/digest-state/supplied-digest.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { items } from "../../../core/schema/schema.ts";
import type { ItemRow } from "../../../core/schema/schema.ts";
import type { Concluded, Content } from "../../source/core/details.ts";
import type { StoredThread } from "../../source/core/stored-thread.ts";
import { capturedPageOf } from "./captured-page.ts";
import { HOLDS_CONTENT } from "./holds-content.ts";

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

type ReadContent = Exclude<Content, { kind: "unread" }>;

const NO_TEXT = { postText: null, postedAt: null } as const;

function textFields(content: Readonly<ReadContent>) {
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

function contentFields(content: Readonly<ReadContent>) {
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

  return content === null || content.kind === "unread" ? undefined : textFields(content).postText;
}

export function settle(
  fetched: Readonly<Concluded>,
  now: number,
  row: "new" | "stored" = "stored",
): Settled {
  const xNote = fetched.note ?? null;

  if (fetched.status === "ok") {
    const { content, ...found } = fetched.found;

    if (content?.kind === "unread") {
      const { title } = found;

      return {
        reason: null,
        fetch: "ok",
        xNote,
        ...(title === null ? null : { title }),
        fetchedAt: now,
      };
    }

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

export function reopenedFetch(db: Database, where: SQL) {
  return db.update(items).set({ reason: null }).where(where);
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
