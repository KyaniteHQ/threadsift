import { and, eq, exists, getTableColumns, inArray, notExists, sql } from "drizzle-orm";
import type { SQL, SQLWrapper, Subquery } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";

import type {
  MergeKind,
  ProposalKind,
  ProposalState,
} from "../../../core/contract/proposal-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { SUBJECT_TABLE, hasSubject, mergeRuns, proposals } from "../../../core/schema/schema.ts";

const MOVES = {
  reject: { from: "open", to: "rejected" },
  accept: { from: "open", to: "accepted" },
  handBack: { from: "accepted", to: "open" },
  remove: { from: "open" },
} as const satisfies Readonly<
  Record<string, { readonly from: ProposalState; readonly to?: ProposalState }>
>;

function runOf(db: Database, id: Readonly<SQLWrapper> | number, ...conditions: ReadonlyArray<SQL>) {
  return db
    .select({ one: sql`1` })
    .from(mergeRuns)
    .where(and(eq(mergeRuns.proposalId, id), ...conditions));
}

export function proposalClaimed(db: Database, id: number, kind: MergeKind) {
  const open = and(eq(proposals.id, id), eq(proposals.state, MOVES.accept.from));

  return [
    db
      .insert(mergeRuns)
      .select(
        db
          .select({
            proposalId: proposals.id,
            kind: sql<MergeKind>`${kind}`.as("kind"),
            cursor: sql<null>`null`.as("cursor"),
            moved: sql<number>`0`.as("moved"),
            revision: sql<number>`0`.as("revision"),
            failedRuns: sql<number>`0`.as("failed_runs"),
          })
          .from(proposals)
          .where(
            and(open, whereSubject(kind, sql`1`), sql`not exists (select 1 from ${mergeRuns})`),
          ),
      )
      .returning({ id: mergeRuns.proposalId }),
    db
      .update(proposals)
      .set({ state: MOVES.accept.to })
      .where(and(open, exists(runOf(db, proposals.id)))),
  ] as const;
}

export function handedBack(db: Database, id: number) {
  const unstarted = eq(mergeRuns.revision, 0);

  return db.batch([
    db
      .update(proposals)
      .set({ state: MOVES.handBack.to })
      .where(
        and(
          eq(proposals.id, id),
          eq(proposals.state, MOVES.handBack.from),
          exists(runOf(db, id, unstarted)),
        ),
      ),
    db.delete(mergeRuns).where(and(eq(mergeRuns.proposalId, id), unstarted)),
  ]);
}

export function resumedMerge(db: Database, kind: MergeKind, pinned: SQL) {
  return db
    .insert(mergeRuns)
    .select(
      db
        .select({
          proposalId: proposals.id,
          kind: sql<MergeKind>`${kind}`.as("kind"),
          cursor: sql<null>`null`.as("cursor"),
          moved: sql<number>`0`.as("moved"),
          revision: sql<number>`1`.as("revision"),
          failedRuns: sql<number>`0`.as("failed_runs"),
        })
        .from(proposals)
        .where(and(eq(proposals.state, MOVES.accept.to), whereSubject(kind, pinned))),
    )
    .onConflictDoNothing();
}

export function reopenedMerges(db: Database) {
  return db
    .update(proposals)
    .set({ state: MOVES.handBack.to })
    .where(
      and(
        eq(proposals.state, MOVES.handBack.from),
        hasSubject(),
        notExists(runOf(db, proposals.id)),
      ),
    );
}

export function rejection(db: Database, id: number) {
  return db
    .update(proposals)
    .set({ state: MOVES.reject.to })
    .where(and(eq(proposals.id, id), eq(proposals.state, MOVES.reject.from), hasSubject()))
    .returning({ id: proposals.id });
}

export function subjectsRemoved(
  db: Database,
  { kind, where }: Readonly<{ kind: ProposalKind; where: SQL }>,
) {
  return db.delete(SUBJECT_TABLE[kind]).where(where);
}

export function proposalAccepted(
  db: Database,
  kind: Exclude<ProposalKind, MergeKind>,
  id: number,
  ...conditions: ReadonlyArray<Readonly<SQLWrapper>>
) {
  const table = SUBJECT_TABLE[kind];

  return [
    db
      .update(proposals)
      .set({ state: MOVES.accept.to, reason: null })
      .where(
        and(
          eq(proposals.id, id),
          eq(proposals.state, MOVES.accept.from),
          ...conditions.map((each) => sql`${each}`),
        ),
      ),
    db
      .delete(table)
      .where(
        and(
          eq(table.proposalId, id),
          sql`exists (select 1 from ${proposals} where ${proposals.id} = ${id} and ${proposals.state} = ${MOVES.accept.to})`,
        ),
      ),
  ] as const;
}

export function unitApplied(db: Database, id: number, moving: Readonly<SQLWrapper>) {
  return db
    .update(mergeRuns)
    .set({ moved: sql`${mergeRuns.moved} + ${moving}` })
    .where(eq(mergeRuns.proposalId, id));
}

export function atRevision(revision: number): SQL {
  return sql`${mergeRuns.revision} = ${revision}`;
}

export function unitAdvanced(db: Database, id: number, cursor: number | null, revision: number) {
  return db
    .update(mergeRuns)
    .set({ cursor, revision, failedRuns: 0 })
    .where(eq(mergeRuns.proposalId, id));
}

export function unitFailed(db: Database, id: number, revision: number) {
  return db
    .update(mergeRuns)
    .set({ failedRuns: sql`${mergeRuns.failedRuns} + 1` })
    .where(and(eq(mergeRuns.proposalId, id), atRevision(revision)));
}

export function runEnded(db: Database, id: number, when: Readonly<SQLWrapper>) {
  return db.delete(mergeRuns).where(and(eq(mergeRuns.proposalId, id), sql`${when}`));
}

export function removedOpen<Kind extends ProposalKind>(
  db: Database,
  kind: Kind,
  ...conditions: ReadonlyArray<Readonly<SQLWrapper>>
) {
  const table = SUBJECT_TABLE[kind];

  return db.delete(table).where(
    inArray(
      table.proposalId,
      db
        .select({ id: proposals.id })
        .from(proposals)
        .where(
          and(eq(proposals.state, MOVES.remove.from), ...conditions.map((each) => sql`${each}`)),
        ),
    ),
  );
}

type Subject = Readonly<SQLWrapper>;

type SubjectInsert<Kind extends ProposalKind> = (typeof SUBJECT_TABLE)[Kind]["$inferInsert"];

export type OwnSubjects<Kind extends ProposalKind> = Kind extends ProposalKind
  ? { readonly [Column in Exclude<keyof SubjectInsert<Kind>, "proposalId" | "kind">]: Subject }
  : never;

export interface Proposed<Kind extends ProposalKind> {
  readonly reason: Subject | null;
  readonly subjects: OwnSubjects<Kind>;
  readonly from: SQLiteTable | Subquery | SQL;
  readonly where: SQL | undefined;
  readonly order: SQL;
}

export function whereSubject(kind: ProposalKind, condition: Subject): SQL {
  const table = SUBJECT_TABLE[kind];

  return sql`${proposals.id} in (select ${table.proposalId} from ${table} where ${condition})`;
}

function proposedRows<Kind extends ProposalKind>(
  db: Database,
  { reason, subjects, from, where, order }: Readonly<Proposed<Kind>>,
) {
  const own: Readonly<Partial<Record<string, Subject>>> = subjects;

  return db
    .select({
      seq: sql<number>`row_number() over (order by ${order})`.as("seq"),
      reason: (reason === null ? sql<null>`null` : sql<string>`${reason}`).as("reason"),
      ...Object.fromEntries(
        Object.entries(own).flatMap(([name, value]) =>
          value === undefined ? [] : [[name, sql`${value}`.as(name)] as const],
        ),
      ),
    })
    .from(from)
    .where(where);
}

function insertedHeads(
  db: Database,
  kind: ProposalKind,
  createdAt: number,
  rows: Readonly<Proposed<ProposalKind>>,
  only: SQL | undefined,
) {
  const proposed = proposedRows(db, rows).as("proposed");

  return db.insert(proposals).select(
    db
      .select({
        id: sql<null>`null`.as("id"),
        kind: sql<ProposalKind>`${kind}`.as("kind"),
        reason: proposed.reason,
        state: sql<ProposalState>`${MOVES.accept.from}`.as("state"),
        createdAt: sql<number>`${createdAt}`.as("created_at"),
      })
      .from(proposed)
      .where(only)
      .orderBy(sql`seq`),
  );
}

function insertedSubjects(
  db: Database,
  kind: ProposalKind,
  rows: Readonly<Proposed<ProposalKind>>,
) {
  const table = SUBJECT_TABLE[kind];

  const inserted = db
    .select({
      id: proposals.id,
      seq: sql<number>`row_number() over (order by ${proposals.id})`.as("seq"),
    })
    .from(proposals)
    .where(
      and(
        eq(proposals.kind, kind),
        sql`${proposals.id} in (select id from ${proposals} order by id desc limit changes())`,
      ),
    );

  const valueOf = (name: string): SQL => {
    if (name === "proposalId") return sql`u.id`;

    return name === "kind" ? sql`${kind}` : sql`p.${sql.identifier(name)}`;
  };

  return db.insert(table).select(
    sql`select ${sql.join(
      Object.keys(getTableColumns(table)).map((name) => valueOf(name)),
      sql`, `,
    )} from (${inserted.getSQL()}) as u inner join (${proposedRows(db, rows).getSQL()}) as p on p.seq = u.seq`,
  );
}

export function insertedProposals<Kind extends ProposalKind>(
  db: Database,
  kind: Kind,
  createdAt: number,
  proposed: Readonly<Proposed<Kind>>,
  only?: SQL,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [insertedHeads(db, kind, createdAt, proposed, only), insertedSubjects(db, kind, proposed)];
}
