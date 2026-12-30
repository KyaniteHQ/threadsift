import { and, eq, not, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { digestLineTexts } from "../../../core/contract/digest-schema.ts";
import type { DigestLines, DigestWords } from "../../../core/contract/digest-schema.ts";
import type { Repository } from "../../../core/contract/item-detail-wire.ts";
import { communityName } from "../../../core/contract/link-place.ts";
import type { SearchPartKind } from "../../../core/contract/search-contract.ts";
import { searchText } from "../../../core/contract/search-terms.ts";
import { digestOn, hasAheadDigest } from "../../../core/digest-state/digest-stored.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { inArray, among } from "../../../core/kernel/sql-expressions.ts";
import { digests, items, searchParts } from "../../../core/schema/schema.ts";
import { partChunks } from "./search-chunks.ts";
import { DIGEST_PART_KINDS } from "./search-part-facts.ts";

type Part = Readonly<Pick<typeof searchParts.$inferSelect, "kind" | "body">>;

export function ownersIn(db: Database, scope: Readonly<SQLWrapper>) {
  return db
    .select({ id: items.id })
    .from(items)
    .where(sql`${scope}`);
}

export function itemPartsDropped(
  db: Database,
  itemId: number,
  kinds: ReadonlyArray<SearchPartKind>,
) {
  return db
    .delete(searchParts)
    .where(and(eq(searchParts.itemId, itemId), among(searchParts.kind, kinds)));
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
  body: string,
  also: Readonly<Record<string, string | number | undefined>> = {},
): string {
  return JSON.stringify({ ...also, b: body, f: searchText(body) });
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
  { kind, body }: Readonly<Part>,
  also?: SQL,
) {
  return db.insert(searchParts).select(
    db
      .select(partColumns(kind, sql`${body}`, sql`${searchText(body)}`))
      .from(items)
      .where(and(sql`${scope}`, also)),
  );
}

function writtenChunks(
  db: Database,
  scope: Readonly<SQLWrapper>,
  kind: SearchPartKind,
  body: string,
  also?: SQL,
) {
  return partChunks(kind, body).map((chunk) => written(db, scope, { kind, body: chunk }, also));
}

function replacedPart(
  db: Database,
  scope: Readonly<SQLWrapper>,
  kind: SearchPartKind,
  body: string | null | undefined,
): ReadonlyArray<BatchItem<"sqlite">> {
  if (body === undefined) return [];

  return [
    db
      .delete(searchParts)
      .where(and(inArray(searchParts.itemId, ownersIn(db, scope)), eq(searchParts.kind, kind))),
    ...(body === null ? [] : writtenChunks(db, scope, kind, body)),
  ];
}

interface FetchedTexts {
  readonly title?: string | null | undefined;
  readonly author?: string | null | undefined;
  readonly community?: string | null | undefined;
  readonly postText?: string | null | undefined;
}

export function fetchedPartWrites(
  db: Database,
  scope: Readonly<SQLWrapper>,
  { title, author, community, postText }: Readonly<FetchedTexts>,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    ...replacedPart(db, scope, "title", title),
    ...replacedPart(db, scope, "author", author),
    ...replacedPart(
      db,
      scope,
      "community",
      community === null || community === undefined ? undefined : communityName(community),
    ),
    ...replacedPart(db, scope, "post-text", postText),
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
    itemPartsDropped(db, itemId, DIGEST_PART_KINDS),
    ...writtenChunks(db, scope, "digest-title", digest.title, current),
    ...(keyPoints === null ? [] : writtenChunks(db, scope, "key-points", keyPoints, current)),
    ...writtenChunks(db, scope, "topic", topicName, placed),
    ...(tagNames.length === 0 ? [] : writtenChunks(db, scope, "tags", tagNames.join("\n"), placed)),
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
