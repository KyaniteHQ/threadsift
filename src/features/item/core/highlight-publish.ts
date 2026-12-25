import { asc, eq, getTableColumns, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import type { AnchoredOutcome, SettledOutcome } from "../../../core/kernel/job-outcome.ts";
import { highlights, items } from "../../../core/kernel/schema.ts";
import type { HighlightRow } from "../../../core/kernel/schema.ts";
import { digestCoversThread } from "../../thread/core/thread-generation.ts";
import { anchorWrites, memoProjection } from "./highlight-places.ts";
import type { DisplayedAfter, Project } from "./highlight-places.ts";

export interface AnchorSnapshot {
  readonly itemId: number | null;
  readonly threaded: boolean;
  readonly highlights: ReadonlyArray<Readonly<HighlightRow>>;
}

export interface Publication {
  readonly owner: Readonly<SQLWrapper>;
  readonly displayed: (
    snapshot: Readonly<AnchorSnapshot>,
  ) => DisplayedAfter | Promise<DisplayedAfter>;
}

export function displayedBesideThread(after: Readonly<DisplayedAfter>): Publication["displayed"] {
  return ({ threaded }) => ({ post: after.post, comments: threaded ? undefined : after.comments });
}

export function anchorReads(db: Database, owner: Readonly<SQLWrapper>) {
  return [
    db
      .select({
        itemId: items.id,
        threaded: sql<boolean>`${digestCoversThread(items.id)}`.mapWith(Boolean),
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
    ReadonlyArray<Readonly<{ itemId: number; threaded: boolean }>>,
    ReadonlyArray<Readonly<HighlightRow>>,
  ]
>): AnchorSnapshot {
  return item === undefined
    ? { itemId: null, threaded: false, highlights: [] }
    : { ...item, highlights: held };
}

export async function anchorSnapshot(
  db: Database,
  owner: Readonly<SQLWrapper>,
): Promise<AnchorSnapshot> {
  return snapshotOf(await db.batch(anchorReads(db, owner)));
}

export function commentIdsOf(snapshot: Readonly<AnchorSnapshot>): Array<string> {
  return [...new Set(snapshot.highlights.flatMap(({ commentId }) => commentId ?? []))];
}

function anchorsHold(owner: Readonly<SQLWrapper>, snapshot: Readonly<AnchorSnapshot>): SQL {
  if (snapshot.itemId === null) return sql`not exists (select 1 from ${items} where ${owner})`;

  const places = JSON.stringify(
    snapshot.highlights.map(({ id, status, start }) => [id, status, start]),
  );

  return sql`exists (select 1 from ${items} where ${items.id} = ${snapshot.itemId} and ${digestCoversThread(items.id)} = ${snapshot.threaded ? 1 : 0} and (select json_group_array(json_array(id, status, start)) from (select ${highlights.id} as id, ${highlights.status} as status, ${highlights.start} as start from ${highlights} where ${highlights.itemId} = ${items.id} order by ${highlights.id})) = ${places})`;
}

async function anchoredAttempt(
  db: Database,
  outcome: SettledOutcome,
  publication: Readonly<Publication>,
  snapshot: Readonly<AnchorSnapshot>,
  project: Project,
): Promise<AnchoredOutcome> {
  const after = await publication.displayed(snapshot);

  return {
    ...outcome,
    writes: [...outcome.writes, ...anchorWrites(db, snapshot.highlights, after, project)],
    precondition: {
      holds: anchorsHold(publication.owner, snapshot),
      rebuild: async () =>
        anchoredAttempt(
          db,
          outcome,
          publication,
          await anchorSnapshot(db, publication.owner),
          project,
        ),
    },
  };
}

export async function anchoredOutcome(
  db: Database,
  outcome: SettledOutcome,
  publication: Readonly<Publication>,
  taken?: Readonly<AnchorSnapshot>,
): Promise<AnchoredOutcome> {
  const snapshot = taken ?? (await anchorSnapshot(db, publication.owner));

  return anchoredAttempt(db, outcome, publication, snapshot, memoProjection());
}
