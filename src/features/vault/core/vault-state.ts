import { and, eq, gt, lte, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { guardHolds, guardedBatch } from "../../../core/kernel/guards.ts";
import { loggedVaultFile } from "../../../core/kernel/log-writes.ts";
import { HOLDS_LIBRARY } from "../../../core/kernel/restore-hold.ts";
import { restoreRuns } from "../../../core/kernel/schema.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { parkedUntil, queueVaultNotes } from "../../../core/kernel/vault-queue.ts";
import type { PendingVaultNote } from "../../../core/kernel/vault-queue.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";
import {
  mirrorFiles,
  mirrorNotes,
  vaultSettings,
  vaultDestination,
} from "../../../core/kernel/vault-tables.ts";
import type {
  VaultDestination,
  VaultKind,
  VaultSubject,
} from "../../../core/kernel/vault-tables.ts";
import type { VaultChange, VaultProgress } from "../../../core/kernel/vault-target.ts";
import { backoffUntil } from "../../github/core/github-rate-limit.ts";
import type { VaultBatch } from "./vault-files.ts";

export type VaultLease = Readonly<{
  target: Readonly<VaultDestination>;
  generation: number;
  scanPending: boolean;
  wikiPending: boolean;
  itemNoteFormat: number;
  rateFailures: number;
}>;
const REPEATED_LIMIT_DOUBLINGS = 5;

export const VAULT_CLOCK = sql`cast(unixepoch('subsec') * 1000 as integer)`;
const VAULT_AVAILABLE = sql`not exists (select 1 from ${restoreRuns} where ${HOLDS_LIBRARY})`;

function leaseLiveAt(at: number | Readonly<SQLWrapper>) {
  return sql`${vaultSettings.leaseUntil} > ${at}`;
}

export function vaultIdleAt(at: number | Readonly<SQLWrapper>) {
  return sql<number>`not exists (select 1 from ${vaultSettings} where ${leaseLiveAt(at)})`;
}

export function vaultFolderIdleAt(at: number | Readonly<SQLWrapper>) {
  return sql<number>`not exists (select 1 from ${vaultSettings} where ${vaultSettings.mode} = 'folder' and ${leaseLiveAt(at)})`;
}

export function fenceVault(db: Database) {
  return db
    .update(vaultSettings)
    .set({ generation: sql`${vaultSettings.generation} + 1`, leaseUntil: 0 })
    .where(sql`changes() > 0`);
}

function sameVaultTarget({ target }: VaultLease) {
  return target.mode === "folder"
    ? sql`${vaultSettings.mode} = 'folder' and ${vaultSettings.folder} = ${target.folder}`
    : sql`${vaultSettings.mode} = 'github' and ${vaultSettings.sealedToken} = ${target.sealedToken}`;
}

export function vaultHolding(lease: Readonly<VaultLease>) {
  return and(
    eq(vaultSettings.generation, lease.generation),
    sameVaultTarget(lease),
    gt(vaultSettings.leaseUntil, VAULT_CLOCK),
  );
}

export function activeVault(lease: VaultLease) {
  return sql`exists (select 1 from ${vaultSettings} where ${vaultHolding(lease)}) and ${VAULT_AVAILABLE}`;
}

export function currentVaultLease(db: Database, lease: VaultLease): Promise<boolean> {
  return guardHolds(db, activeVault(lease));
}

export async function parkVaultConflict(
  db: Database,
  lease: VaultLease,
  { path, sequence }: Readonly<VaultChange>,
): Promise<void> {
  const held = activeVault(lease);
  const note = eq(mirrorNotes.sequence, sequence);
  await db.batch([
    db
      .update(mirrorNotes)
      .set({ retryAt: parkedUntil(), conflictPath: path })
      .where(and(note, held)),
    ...loggedVaultFile(
      db,
      "vault-file-conflict",
      path,
      sql`${held} and exists (
      select 1 from ${mirrorNotes} where ${note}
    )`,
    ),
  ]);
}

export async function currentVaultNotes(
  db: Database,
  lease: Readonly<VaultLease>,
  pending: ReadonlyArray<PendingVaultNote>,
): Promise<ReadonlyArray<PendingVaultNote>> {
  const rows = await db
    .select({ sequence: mirrorNotes.sequence })
    .from(mirrorNotes)
    .where(
      and(
        activeVault(lease),
        among(
          mirrorNotes.sequence,
          pending.map(({ sequence }) => sequence),
        ),
      ),
    );
  const sequences = new Set(rows.map(({ sequence }) => sequence));
  return pending.filter(({ sequence }) => sequences.has(sequence));
}

export async function seedVaultInventory(
  db: Database,
  lease: Readonly<VaultLease>,
  subjects: ReadonlyArray<VaultSubject>,
): Promise<void> {
  await guardedBatch(db, activeVault(lease), [
    ...(lease.wikiPending ? STALE.library(db) : []),
    queueVaultNotes(db, {
      kind: sql`json_extract(remote.value, '$.kind')`,
      id: sql`json_extract(remote.value, '$.subjectId')`,
      from: sql`json_each(${JSON.stringify(subjects)}) as remote`,
      when: sql`not exists (select 1 from ${mirrorNotes} where ${mirrorNotes.kind} = json_extract(remote.value, '$.kind') and ${mirrorNotes.subjectId} = json_extract(remote.value, '$.subjectId'))`,
    }),
    db
      .update(vaultSettings)
      .set({ scanPending: false, wikiPending: false })
      .where(vaultHolding(lease)),
  ]);
}

function fileWrites(
  db: Database,
  sameSettings: Readonly<SQLWrapper>,
  files: ReadonlyArray<VaultProgress>,
) {
  return files.map((file) =>
    file.sha === null
      ? db
          .delete(mirrorFiles)
          .where(
            and(
              eq(mirrorFiles.path, file.path),
              lte(mirrorFiles.sequence, file.sequence),
              sameSettings,
            ),
          )
      : db
          .insert(mirrorFiles)
          .select(
            db
              .select({
                path: sql<string>`${file.path}`.as("path"),
                kind: sql<VaultKind>`${file.noteKind}`.as("kind"),
                subjectId: sql<number>`${file.subjectId}`.as("subject_id"),
                sequence: sql<number>`${file.sequence}`.as("sequence"),
                sha: sql<string>`${file.sha}`.as("sha"),
              })
              .from(sql`(select 1)`)
              .where(sql`${sameSettings}`),
          )
          .onConflictDoUpdate({
            target: mirrorFiles.path,
            set: { sequence: sql`excluded.sequence`, sha: sql`excluded.sha` },
            setWhere: sql`${mirrorFiles.sequence} <= excluded.sequence`,
          }),
  );
}

export async function acknowledgeVault(
  db: Database,
  lease: VaultLease,
  {
    complete: pending,
    progress: files,
    oversized,
    logMonthsChanged,
  }: Readonly<Pick<VaultBatch, "complete" | "progress" | "oversized" | "logMonthsChanged">>,
): Promise<void> {
  const held = sql`exists (select 1 from ${vaultSettings} where ${vaultHolding(lease)})`;
  const sameSettings = sql`exists (select 1 from ${vaultSettings} where ${sameVaultTarget(lease)})`;
  await db.batch([
    db.update(vaultSettings).set({ nextAttemptAt: 0, rateFailures: 0 }).where(vaultHolding(lease)),
    ...pending.map(({ kind, subjectId }) =>
      queueVaultNotes(db, { kind, id: subjectId, when: sql`not (${held}) and ${sameSettings}` }),
    ),
    ...fileWrites(db, sameSettings, files),
    ...pending.map(({ kind, subjectId, sequence }) =>
      db
        .delete(mirrorNotes)
        .where(
          and(
            eq(mirrorNotes.kind, kind),
            eq(mirrorNotes.subjectId, subjectId),
            lte(mirrorNotes.sequence, sequence),
            held,
          ),
        ),
    ),
    ...oversized.flatMap((path) => loggedVaultFile(db, "vault-file-skipped", path, held)),
    ...(logMonthsChanged ? STALE.monthNoteListed(db, held) : []),
  ]);
}

export async function claimVaultLease(
  db: Database,
  input: Readonly<{ started: number; deadlineMs: number }>,
) {
  const [row] = await db
    .update(vaultSettings)
    .set({
      generation: sql`${vaultSettings.generation} + 1`,
      leaseUntil: input.started + input.deadlineMs,
    })
    .where(
      and(
        lte(vaultSettings.leaseUntil, VAULT_CLOCK),
        lte(vaultSettings.nextAttemptAt, VAULT_CLOCK),
        VAULT_AVAILABLE,
      ),
    )
    .returning();
  if (row === undefined) return null;
  const { generation, scanPending, wikiPending, itemNoteFormat, rateFailures } = row;
  return {
    target: vaultDestination(row),
    generation,
    scanPending,
    wikiPending,
    itemNoteFormat,
    rateFailures,
  };
}

export async function finishVaultLease(
  db: Database,
  lease: Readonly<VaultLease>,
  backoff: Readonly<{ until: number | null; limited: boolean }>,
): Promise<void> {
  const until = backoff.limited
    ? Math.max(
        backoff.until ?? 0,
        backoffUntil(Date.now(), lease.rateFailures, REPEATED_LIMIT_DOUBLINGS),
      )
    : backoff.until;
  await db.batch([
    db
      .update(vaultSettings)
      .set({
        nextAttemptAt: sql`max(${vaultSettings.nextAttemptAt}, ${until ?? 0})`,
        rateFailures: backoff.limited
          ? sql`max(${vaultSettings.rateFailures}, ${lease.rateFailures + 1})`
          : sql`${vaultSettings.rateFailures}`,
      })
      .where(sameVaultTarget(lease)),
    db.update(vaultSettings).set({ leaseUntil: 0 }).where(vaultHolding(lease)),
  ]);
}
