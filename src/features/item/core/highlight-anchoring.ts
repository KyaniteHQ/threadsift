import { asc, eq, getTableColumns, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { AnchoredOutcome, JobWrites, SettledOutcome } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { listText } from "../../../core/kernel/sql-expressions.ts";
import { highlights, items } from "../../../core/schema/schema.ts";
import type { HighlightRow } from "../../../core/schema/schema.ts";
import { anchorWrites, memoProjection } from "./highlight-places.ts";
import type { DisplayedAfter, Project } from "./highlight-places.ts";
import { commentPartWrites } from "./search-comments.ts";
import { digestCoversThread } from "./thread-generation.ts";
import { leftOutPostIds, leftOutPostList } from "./x-post-rows.ts";

export interface AnchorSnapshot {
  readonly itemId: number | null;
  readonly threaded: boolean;
  readonly leftOut: ReadonlyArray<string>;
  readonly highlights: ReadonlyArray<Readonly<HighlightRow>>;
}

export type Displayed = (
  snapshot: Readonly<AnchorSnapshot>,
) => DisplayedAfter | Promise<DisplayedAfter>;

interface PublicationAt {
  readonly owner: Readonly<SQLWrapper>;
  readonly displayed: Displayed;
  readonly comments?: DisplayedAfter["comments"];
  readonly also?: (snapshot: Readonly<AnchorSnapshot>) => JobWrites;
}

export function displayedBesideThread(after: Readonly<DisplayedAfter>): Displayed {
  return ({ threaded }) => ({ post: after.post, comments: threaded ? undefined : after.comments });
}

export function anchorReadsAt(db: Database, owner: Readonly<SQLWrapper>) {
  return [
    db
      .select({
        itemId: items.id,
        threaded: sql<boolean>`${digestCoversThread(items.id)}`.mapWith(Boolean),
        leftOut: leftOutPostIds(items.id),
      })
      .from(items)
      .where(sql`${owner}`),
    db
      .select(getTableColumns(highlights))
      .from(highlights)
      .innerJoin(items, eq(items.id, highlights.itemId))
      .where(sql`${owner}`)
      .orderBy(asc(highlights.id)),
  ] as const;
}

export function snapshotOf([[item], held]: Readonly<
  [
    ReadonlyArray<Readonly<Omit<AnchorSnapshot, "highlights"> & { itemId: number }>>,
    ReadonlyArray<Readonly<HighlightRow>>,
  ]
>): AnchorSnapshot {
  return item === undefined
    ? { itemId: null, threaded: false, leftOut: [], highlights: [] }
    : { ...item, highlights: held };
}

export async function anchorSnapshot(
  db: Database,
  owner: Readonly<SQLWrapper>,
): Promise<AnchorSnapshot> {
  return snapshotOf(await db.batch(anchorReadsAt(db, owner)));
}

function anchorsHold(owner: Readonly<SQLWrapper>, snapshot: Readonly<AnchorSnapshot>): SQL {
  if (snapshot.itemId === null) return sql`not exists (select 1 from ${items} where ${owner})`;

  const places = JSON.stringify(
    snapshot.highlights.map(({ id, status, start }) => [id, status, start]),
  );

  return sql`exists (select 1 from ${items} where ${items.id} = ${snapshot.itemId} and ${digestCoversThread(items.id)} = ${snapshot.threaded ? 1 : 0} and (${leftOutPostList(items.id)}) = ${listText(snapshot.leftOut)} and (select json_group_array(json_array(id, status, start)) from (select ${highlights.id} as id, ${highlights.status} as status, ${highlights.start} as start from ${highlights} where ${highlights.itemId} = ${items.id} order by ${highlights.id})) = ${places})`;
}

async function anchoredAttempt(
  db: Database,
  outcome: SettledOutcome,
  publication: Readonly<PublicationAt>,
  snapshot: Readonly<AnchorSnapshot>,
  project: Project,
): Promise<AnchoredOutcome> {
  const { owner } = publication;
  const after = await publication.displayed(snapshot);
  const comments = publication.comments ?? after.comments;

  return {
    ...outcome,
    writes: [
      ...outcome.writes,
      ...(snapshot.itemId === null
        ? []
        : anchorWrites(db, snapshot.itemId, { held: snapshot.highlights, after, project })),
      ...(comments === undefined ? [] : commentPartWrites(db, owner, comments)),
      ...(publication.also?.(snapshot) ?? []),
    ],
    precondition: {
      holds: anchorsHold(owner, snapshot),
      rebuild: async () =>
        anchoredAttempt(db, outcome, publication, await anchorSnapshot(db, owner), project),
    },
  };
}

export async function anchoredOutcomeAt(
  db: Database,
  outcome: SettledOutcome,
  publication: Readonly<PublicationAt>,
  taken?: Readonly<AnchorSnapshot>,
): Promise<AnchoredOutcome> {
  const snapshot = taken ?? (await anchorSnapshot(db, publication.owner));

  return anchoredAttempt(db, outcome, publication, snapshot, memoProjection());
}
