import { and, asc, eq, lte, ne, not, or, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";

import type { VaultNoteFailure } from "../contract/vault-note-failure.ts";
import { hasOpenJob } from "../jobs/job-rows.ts";
import type { Database } from "../kernel/database.ts";
import { report } from "../kernel/failure-log.ts";
import { evenIfOvertaken } from "../kernel/guards.ts";
import { inArray } from "../kernel/sql-expressions.ts";
import type { VaultProgress } from "../kernel/vault-target.ts";
import { VAULT_KINDS, keyOf, subjectOf } from "../schema/vault-subject.ts";
import type { VaultKind, VaultSubject } from "../schema/vault-subject.ts";
import { mirrorNotes, vaultSettings } from "../schema/vault-tables.ts";

export type PendingVaultNote = Pick<VaultProgress, "sequence" | "subject">;

const PARK_MS = 60_000;

function parkedUntil(): number {
  return Date.now() + PARK_MS;
}

function ofSubject(subject: VaultSubject) {
  return sql`${mirrorNotes.kind} = ${subject.kind} and ${mirrorNotes.subjectKey} = ${keyOf(subject)}`;
}

export function subjectColumns(subject: VaultSubject) {
  return {
    kind: sql<VaultKind>`${subject.kind}`.as("kind"),
    subjectKey: sql<number>`${keyOf(subject)}`.as("subject_key"),
  };
}

interface Queued {
  readonly kind: VaultKind | Readonly<SQLWrapper>;
  readonly key: number | Readonly<SQLWrapper>;
  readonly from?: SQLiteTable | SQL;
  readonly when: Readonly<SQLWrapper>;
}

function queue(db: Database, { kind, key, from, when }: Readonly<Queued>) {
  return db
    .insert(mirrorNotes)
    .select(
      db
        .select({
          sequence: sql<number>`null`.as("sequence"),
          kind: sql<VaultKind>`${kind}`.as("kind"),
          subjectKey: sql<number>`${key}`.as("subject_key"),
          retryAt: sql<number>`0`.as("retry_at"),
          conflictPath: sql<null>`null`.as("conflict_path"),
        })
        .from(from ?? sql`(select 1)`)
        .where(sql`(${when}) and exists (select 1 from ${vaultSettings})`),
    )
    .onConflictDoUpdate({
      target: [mirrorNotes.kind, mirrorNotes.subjectKey],
      set: { sequence: sql`excluded.sequence`, retryAt: 0 },
    });
}

export function queueVaultNotes(
  db: Database,
  notes: Readonly<{
    kind: Extract<VaultKind, "item" | "topic" | "log-month">;
    key: Readonly<SQLWrapper>;
    from: SQLiteTable | SQL;
    when: Readonly<SQLWrapper>;
  }>,
) {
  return queue(db, notes);
}

export function queueVaultNote(db: Database, subject: VaultSubject, when: Readonly<SQLWrapper>) {
  return queue(db, { kind: subject.kind, key: keyOf(subject), when });
}

export function queueUnqueuedSubjects(db: Database, subjects: ReadonlyArray<VaultSubject>) {
  const remote = JSON.stringify(
    subjects.map((subject) => ({ kind: subject.kind, key: keyOf(subject) })),
  );
  const kind = sql`json_extract(remote.value, '$.kind')`;
  const key = sql`json_extract(remote.value, '$.key')`;

  return queue(db, {
    kind,
    key,
    from: sql`json_each(${remote}) as remote`,
    when: sql`not exists (select 1 from ${mirrorNotes} where ${mirrorNotes.kind} = ${kind} and ${mirrorNotes.subjectKey} = ${key})`,
  });
}

export function noteConflicted(
  db: Database,
  { path, sequence }: Pick<VaultProgress, "path" | "sequence">,
  held: Readonly<SQLWrapper>,
) {
  return db
    .update(mirrorNotes)
    .set({ retryAt: parkedUntil(), conflictPath: path })
    .where(and(eq(mirrorNotes.sequence, sequence), sql`${held}`));
}

export function conflictsForgotten(db: Database, when: Readonly<SQLWrapper>) {
  return db
    .update(mirrorNotes)
    .set({ conflictPath: null })
    .where(sql`${when}`);
}

export function noteMirrored(
  db: Database,
  { subject, sequence }: Readonly<PendingVaultNote>,
  held: Readonly<SQLWrapper>,
) {
  return db
    .delete(mirrorNotes)
    .where(and(ofSubject(subject), lte(mirrorNotes.sequence, sequence), sql`${held}`));
}

export function everyNoteUnqueued(db: Database) {
  return db.delete(mirrorNotes);
}

export async function parkVaultNote(
  db: Database,
  note: Readonly<PendingVaultNote>,
  failure: Readonly<VaultNoteFailure>,
): Promise<void> {
  await evenIfOvertaken(
    db
      .update(mirrorNotes)
      .set({ retryAt: parkedUntil() })
      .where(eq(mirrorNotes.sequence, note.sequence)),
  );
  report("vault-note-parked", {
    kind: note.subject.kind,
    subjectKey: keyOf(note.subject),
    reason: failure.reason,
  });
}

type Scope = "item" | "topic" | "shared";

const SHARED_KINDS = VAULT_KINDS.filter((kind) => kind !== "item" && kind !== "topic");

function dueNotes(db: Database, limit: number, scope: Scope | undefined) {
  const kind =
    scope === "shared"
      ? inArray(mirrorNotes.kind, SHARED_KINDS)
      : scope === undefined
        ? undefined
        : eq(mirrorNotes.kind, scope);

  return db
    .select({
      sequence: mirrorNotes.sequence,
      kind: mirrorNotes.kind,
      subjectKey: mirrorNotes.subjectKey,
    })
    .from(mirrorNotes)
    .where(
      and(
        lte(mirrorNotes.retryAt, Date.now()),
        or(
          ne(mirrorNotes.kind, "item"),
          not(hasOpenJob(undefined, sql`${mirrorNotes.subjectKey}`)),
        ),
        kind,
      ),
    )
    .orderBy(sql`${mirrorNotes.kind} = 'log'`, asc(mirrorNotes.sequence))
    .limit(limit);
}

type DueNotes = ReadonlyArray<PendingVaultNote>;

function pendingOf(rows: Awaited<ReturnType<typeof dueNotes>>): DueNotes {
  return rows.map((row) => ({ sequence: row.sequence, subject: subjectOf(row) }));
}

export async function dueVaultNotes(db: Database, limit: number, scope?: Scope): Promise<DueNotes> {
  return pendingOf(await dueNotes(db, limit, scope));
}

export async function dueVaultNotesOf(
  db: Database,
  limits: Readonly<Record<Scope, number>>,
): Promise<Readonly<Record<Scope, DueNotes>>> {
  const [item, topic, shared] = await db.batch([
    dueNotes(db, limits.item, "item"),
    dueNotes(db, limits.topic, "topic"),
    dueNotes(db, limits.shared, "shared"),
  ]);

  return { item: pendingOf(item), topic: pendingOf(topic), shared: pendingOf(shared) };
}
