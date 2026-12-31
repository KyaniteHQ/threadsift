import { desc, eq, isNotNull, sql } from "drizzle-orm";
import { unionAll } from "drizzle-orm/sqlite-core";

import { formatCursor } from "../../../core/contract/highlights-page-contract.ts";
import type {
  Entry,
  EntryKind,
  PageCursor,
} from "../../../core/contract/highlights-page-contract.ts";
import type { HighlightsPage } from "../../../core/contract/highlights-page-wire.ts";
import { PAGE_SIZE, pageTail } from "../../../core/contract/paging.ts";
import { digestOn } from "../../../core/digest-state/digest-stored.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { itemTitle } from "../../../core/kernel/item-title.ts";
import { digests, highlights, items, notes } from "../../../core/schema/schema.ts";

function highlightArm(db: Database) {
  return db
    .select({
      kind: sql<EntryKind>`'highlight'`.as("entry_kind"),
      id: sql<number>`${highlights.id}`.as("entry_id"),
      text: sql<string>`${highlights.exact}`.as("entry_text"),
      note: sql<string | null>`${highlights.note}`.as("entry_note"),
      found: sql<number>`(${highlights.status} = 'attached')`.as("entry_found"),
      date: sql<number>`${highlights.createdAt}`.as("entry_date"),
      itemId: sql<number>`${highlights.itemId}`.as("entry_item"),
    })
    .from(highlights);
}

function noteArm(db: Database) {
  return db
    .select({
      kind: sql<EntryKind>`'note'`.as("entry_kind"),
      id: sql<number>`${notes.itemId}`.as("entry_id"),
      text: sql<string>`${notes.body}`.as("entry_text"),
      note: sql<null>`cast(null as text)`.as("entry_note"),
      found: sql<number>`1`.as("entry_found"),
      date: sql<number>`${notes.updatedAt}`.as("entry_date"),
      itemId: sql<number>`${notes.itemId}`.as("entry_item"),
    })
    .from(notes)
    .where(isNotNull(notes.body));
}

function pageQuery(db: Database, cursor: PageCursor | null) {
  const entries = unionAll(highlightArm(db), noteArm(db)).as("entries");

  const before =
    cursor === null
      ? undefined
      : sql`(${entries.date}, ${entries.kind}, ${entries.id}) < (${cursor.date}, ${cursor.kind}, ${cursor.id})`;

  const page = db
    .select()
    .from(entries)
    .where(before)
    .orderBy(desc(entries.date), desc(entries.kind), desc(entries.id))
    .limit(PAGE_SIZE + 1)
    .as("page");

  return db
    .select({
      kind: page.kind,
      id: page.id,
      text: page.text,
      note: page.note,
      found: page.found,
      date: page.date,
      itemId: items.id,
      source: items.source,
      title: itemTitle(),
    })
    .from(page)
    .innerJoin(items, eq(items.id, page.itemId))
    .leftJoin(digests, digestOn("current"))
    .orderBy(desc(page.date), desc(page.kind), desc(page.id));
}

type Row = Awaited<ReturnType<typeof pageQuery>>[number];

function entryOf({ itemId, source, title, kind, note, found, ...shared }: Readonly<Row>): Entry {
  const item = { id: itemId, source, title };

  return kind === "highlight"
    ? { kind, ...shared, item, note, found: found === 1 }
    : { kind, ...shared, item };
}

export async function highlightsPage(
  db: Database,
  cursor: PageCursor | null,
): Promise<HighlightsPage> {
  const rows = await pageQuery(db, cursor);
  const { items: entries, next } = pageTail(
    rows.map((row) => entryOf(row)),
    PAGE_SIZE,
    formatCursor,
  );

  return { entries, next };
}
