import { and, eq, not, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { digestLineTexts } from "../../../core/contract/digest-schema.ts";
import type { DigestLines, DigestWords } from "../../../core/contract/digest-schema.ts";
import type { Source } from "../../../core/contract/item-contract.ts";
import type { Repository } from "../../../core/contract/item-detail-wire.ts";
import type { SearchPartKind } from "../../../core/contract/search-contract.ts";
import { digestOn, hasAheadDigest } from "../../../core/digest-state/digest-stored.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { inArray, among } from "../../../core/kernel/sql-expressions.ts";
import { digests, items, searchParts } from "../../../core/schema/schema.ts";
import { DIGEST_PART_KINDS } from "./search-part-facts.ts";
import { partRows } from "./search-shown.ts";
import type { PartRow } from "./search-shown.ts";

export function ownersIn(db: Database, scope: Readonly<SQLWrapper>) {
  return db
    .select({ id: items.id })
    .from(items)
    .where(sql`${scope}`);
}

export function itemPartsDropped(
  db: Database,
  scope: Readonly<SQLWrapper>,
  kinds: ReadonlyArray<SearchPartKind>,
) {
  return db
    .delete(searchParts)
    .where(and(inArray(searchParts.itemId, ownersIn(db, scope)), among(searchParts.kind, kinds)));
}

export function partColumns(
  kind: SearchPartKind | SQL<SearchPartKind>,
  body: SQL<string>,
  folded: SQL<string>,
) {
  return {
    id: sql<null>`null`.as("id"),
    itemId: items.id,
    kind: sql<SearchPartKind>`${kind}`.as("kind"),
    body: body.as("body"),
    highlightId: sql<null>`null`.as("highlight_id"),
    folded: folded.as("folded"),
  };
}

export function partJson(
  { body, folded }: PartRow,
  also: Readonly<Record<string, string | number | undefined>> = {},
): string {
  return JSON.stringify({ ...also, b: body, f: folded });
}

export function jsonPartColumns(kind: SearchPartKind | SQL<SearchPartKind>) {
  return partColumns(
    kind,
    sql`json_extract(part.value, '$.b')`,
    sql`json_extract(part.value, '$.f')`,
  );
}

function written(
  db: Database,
  scope: Readonly<SQLWrapper>,
  kind: SearchPartKind,
  { body, folded }: PartRow,
  also?: SQL,
) {
  return db.insert(searchParts).select(
    db
      .select(partColumns(kind, sql`${body}`, sql`${folded}`))
      .from(items)
      .where(and(sql`${scope}`, also)),
  );
}

function writtenRows(
  db: Database,
  scope: Readonly<SQLWrapper>,
  kind: SearchPartKind,
  body: string,
  also?: SQL,
) {
  return partRows(kind, body).map((row) => written(db, scope, kind, row, also));
}

function replacedPart(
  db: Database,
  scope: Readonly<SQLWrapper>,
  kind: SearchPartKind,
  body: string | null | undefined,
  source?: Source,
): ReadonlyArray<BatchItem<"sqlite">> {
  if (body === undefined) return [];

  return [
    itemPartsDropped(db, scope, [kind]),
    ...(body === null
      ? []
      : partRows(kind, body, source).map((row) => written(db, scope, kind, row))),
  ];
}

interface FetchedTexts {
  readonly source: Source | undefined;
  readonly title?: string | null | undefined;
  readonly author?: string | null | undefined;
  readonly community?: string | null | undefined;
  readonly postText?: string | null | undefined;
}

export function fetchedPartWrites(
  db: Database,
  scope: Readonly<SQLWrapper>,
  { source, title, author, community, postText }: Readonly<FetchedTexts>,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    ...replacedPart(db, scope, "title", title),
    ...replacedPart(db, scope, "author", author),
    ...replacedPart(db, scope, "community", community),
    ...replacedPart(db, scope, "post-text", postText, source),
  ];
}

function hasDigestToIndex(): SQL {
  return sql`exists (select 1 from ${digests} where ${digestOn("current")})`;
}

export function keyPointsBody(digest: DigestLines): string | null {
  const lines = digestLineTexts(digest);

  return lines.length === 0 ? null : lines.join("\n");
}

export interface IndexedDigest extends DigestWords {
  readonly topicName: string;
  readonly tagNames: ReadonlyArray<string>;
}

export function digestPartWrites(
  db: Database,
  itemId: number,
  { topicName, tagNames, ...digest }: Readonly<IndexedDigest>,
): ReadonlyArray<BatchItem<"sqlite">> {
  const scope = eq(items.id, itemId);
  const current = hasDigestToIndex();
  const placed = not(hasAheadDigest(items.id));
  const keyPoints = keyPointsBody(digest);

  return [
    itemPartsDropped(db, scope, DIGEST_PART_KINDS),
    ...writtenRows(db, scope, "digest-title", digest.title, current),
    ...(keyPoints === null ? [] : writtenRows(db, scope, "key-points", keyPoints, current)),
    ...writtenRows(db, scope, "topic", topicName, placed),
    ...(tagNames.length === 0 ? [] : writtenRows(db, scope, "tags", tagNames.join("\n"), placed)),
  ];
}

export function notePartWrites(db: Database, scope: Readonly<SQLWrapper>, body: string | null) {
  return replacedPart(db, scope, "note", body);
}

export function repositoryBody({
  description,
  topics,
}: Readonly<Pick<Repository, "description" | "topics">>): string {
  return `${description ?? ""}\n${topics.join("\n")}`;
}

export function repositoryPartWrites(
  db: Database,
  scope: Readonly<SQLWrapper>,
  repository: Readonly<Pick<Repository, "description" | "topics">>,
): ReadonlyArray<BatchItem<"sqlite">> {
  return replacedPart(db, scope, "repository", repositoryBody(repository));
}
