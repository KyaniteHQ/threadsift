import { sql } from "drizzle-orm";

import { VAULT_FILE_BYTES } from "../../../core/contract/vault-contract.ts";
import { VaultNoteFailure } from "../../../core/contract/vault-note-failure.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { vaultFileSize } from "../../../core/kernel/vault-target.ts";
import type {
  VaultChange,
  VaultFile,
  VaultHeld,
  VaultProgress,
} from "../../../core/kernel/vault-target.ts";
import { keyOf } from "../../../core/schema/vault-subject.ts";
import type { VaultSubject } from "../../../core/schema/vault-subject.ts";
import { mirrorFiles } from "../../../core/schema/vault-tables.ts";
import { parkVaultNote } from "../../../core/vault-queue/vault-queue.ts";
import type { PendingVaultNote } from "../../../core/vault-queue/vault-queue.ts";
import { itemPlanner } from "../../item-note/core/plan-source.ts";
import { storedFilesOfItems } from "../../item/core/media-reads.ts";
import { vaultFilePath, vaultNotePath } from "./vault-paths.ts";
import { readingAhead } from "./vault-read-ahead.ts";
import type { ReadAhead } from "./vault-read-ahead.ts";
import { subjectFiles } from "./vault-subject-files.ts";
import type { Reader, SubjectFiles } from "./vault-subject-files.ts";

const READING_MS = 30_000;

interface Prepared {
  readonly changes: ReadonlyArray<VaultChange>;
  readonly progress: ReadonlyArray<VaultProgress>;
  readonly bytes: number;
  readonly complete: boolean;
}

export interface VaultBatch {
  readonly pending: ReadonlyArray<PendingVaultNote>;
  readonly complete: ReadonlyArray<PendingVaultNote>;
  readonly files: ReadonlyArray<VaultChange>;
  readonly progress: ReadonlyArray<VaultProgress>;
  readonly oversized: ReadonlyArray<string>;
  readonly logMonthsChanged: boolean;
}

interface Taken {
  readonly changes: Array<VaultChange>;
  readonly progress: Array<VaultProgress>;
  bytes: number;
}

function inWriteOrder(
  files: ReadonlyArray<VaultFile>,
  previous: ReadonlyArray<Readonly<{ path: string }>>,
  subject: VaultSubject,
): ReadonlyArray<VaultFile> {
  const paths = new Set(files.map(({ path }) => path));
  const notePath = vaultNotePath(subject);
  const isNote = ({ path }: Readonly<{ path: string }>) => path === notePath;
  const deletes = previous.flatMap(({ path }) =>
    paths.has(path) ? [] : [{ path, kind: "delete" as const }],
  );

  const removals =
    files.length === 0
      ? [...deletes.filter((file) => isNote(file)), ...deletes.filter((file) => !isNote(file))]
      : deletes;

  return [
    ...files.filter((file) => !isNote(file)),
    ...files.filter((file) => isNote(file)),
    ...removals,
  ];
}

type SavedFiles = ReadonlyArray<Readonly<typeof mirrorFiles.$inferSelect>>;

interface FileReader extends Reader {
  readonly ahead: ReadAhead;
  readonly note: PendingVaultNote;
  readonly remote: Readonly<ReadonlyMap<string, VaultHeld>>;
  readonly saved: SavedFiles;
}

interface BatchReader extends Reader {
  readonly ahead: ReadAhead;
  readonly filesOf: (subject: VaultSubject) => Promise<SubjectFiles>;
  readonly savedOf: (subject: VaultSubject) => SavedFiles;
  readonly readUntil: number;
}

function nameOf(subject: VaultSubject): string {
  return `${subject.kind} ${String(keyOf(subject))}`;
}

async function savedFiles(
  db: Database,
  pending: ReadonlyArray<PendingVaultNote>,
): Promise<BatchReader["savedOf"]> {
  const subjects = JSON.stringify(pending.map(({ subject }) => [subject.kind, keyOf(subject)]));
  const rows = await db
    .select()
    .from(mirrorFiles)
    .where(
      sql`(${mirrorFiles.kind}, ${mirrorFiles.subjectKey}) in (select json_extract(value, '$[0]'), json_extract(value, '$[1]') from json_each(${subjects}))`,
    );
  const held = Map.groupBy(rows, ({ kind, subjectKey }) => `${kind} ${String(subjectKey)}`);

  return (subject) => held.get(nameOf(subject)) ?? [];
}

function alreadyWritten(reader: FileReader, file: VaultFile): boolean {
  const held = reader.remote.get(file.path);

  return (
    held?.kind === "ours" &&
    reader.saved.some(
      (saved) =>
        saved.path === file.path &&
        saved.sequence === reader.note.sequence &&
        saved.sha === held.version,
    )
  );
}

async function prepareFile(reader: FileReader, file: VaultFile, taken: number) {
  const held = reader.remote.get(file.path);
  const progress = {
    path: file.path,
    subject: reader.note.subject,
    sequence: reader.note.sequence,
  };
  if (file.kind === "delete") {
    return {
      progress: { ...progress, version: null },
      change: held === undefined ? null : { ...progress, kind: "delete" as const, version: null },
    };
  }
  const bytes = await reader.ahead.contentOf(file, taken);
  const version = await reader.target.versionOf(bytes);
  const unchanged = held?.kind === "ours" && held.version === version;
  return {
    progress: { ...progress, version },
    change: unchanged ? null : { ...progress, kind: "put" as const, version, bytes },
  };
}

async function prepareFiles(
  reader: FileReader,
  files: ReadonlyArray<VaultFile>,
  budget: number,
): Promise<Prepared> {
  const taken: Taken = { changes: [], progress: [], bytes: 0 };
  const prepareFrom = async (at: number): Promise<boolean> => {
    const file = files[at];
    if (file === undefined) return true;
    if (alreadyWritten(reader, file)) return prepareFrom(at + 1);
    const size = vaultFileSize(file);
    if (size > VAULT_FILE_BYTES) throw new VaultNoteFailure("file-too-large");
    if (taken.bytes + size > budget) return false;
    const result = await prepareFile(reader, file, VAULT_FILE_BYTES - budget + taken.bytes);
    taken.progress.push(result.progress);
    if (result.change !== null) {
      taken.changes.push(result.change);
      taken.bytes += size;
    }
    return prepareFrom(at + 1);
  };
  const complete = await prepareFrom(0);
  return { ...taken, complete };
}

async function prepareSubject(
  reader: BatchReader,
  note: PendingVaultNote,
  budget: number,
): Promise<Prepared & Pick<VaultBatch, "oversized" | "logMonthsChanged">> {
  const { files, oversized } = await reader.filesOf(note.subject);
  const previous = await reader.target.files(note.subject);
  const saved = reader.savedOf(note.subject);
  const input = {
    ...reader,
    note,
    remote: new Map(previous.map((file) => [file.path, file.held])),
    saved,
  };
  const prepared = await prepareFiles(input, inWriteOrder(files, previous, note.subject), budget);
  const logMonthsChanged =
    note.subject.kind === "log-month" &&
    prepared.complete &&
    (files.length === 0 || previous.length === 0 || saved.length === 0);
  return { ...prepared, oversized, logMonthsChanged };
}

async function preparedOrParked(
  reader: BatchReader,
  note: PendingVaultNote,
  budget: number,
): Promise<Awaited<ReturnType<typeof prepareSubject>> | null> {
  try {
    return await prepareSubject(reader, note, budget);
  } catch (error) {
    if (!(error instanceof VaultNoteFailure)) throw error;
    await parkVaultNote(reader.ports.db, note, error);
    return null;
  } finally {
    if (note.subject.kind === "item") reader.ahead.passed(note.subject.item);
  }
}

async function take(
  reader: BatchReader,
  pending: ReadonlyArray<PendingVaultNote>,
): Promise<VaultBatch> {
  const taken = {
    pending: new Array<PendingVaultNote>(),
    complete: new Array<PendingVaultNote>(),
    files: new Array<VaultChange>(),
    progress: new Array<VaultProgress>(),
    oversized: new Array<string>(),
    logMonthsChanged: false,
  };
  let bytes = 0;
  const takeFrom = async (at: number): Promise<void> => {
    const note = pending[at];
    if (note === undefined) return;
    const prepared = await preparedOrParked(reader, note, VAULT_FILE_BYTES - bytes);
    if (prepared === null) return takeFrom(at + 1);
    taken.pending.push(note);
    if (prepared.complete) taken.complete.push(note);
    taken.files.push(...prepared.changes);
    taken.progress.push(...prepared.progress);
    taken.oversized.push(...prepared.oversized);
    taken.logMonthsChanged ||= prepared.logMonthsChanged;
    bytes += prepared.bytes;
    return prepared.complete && performance.now() < reader.readUntil ? takeFrom(at + 1) : undefined;
  };
  await takeFrom(0);
  return taken;
}

async function readyFiles(
  reader: Reader,
  pending: ReadonlyArray<PendingVaultNote>,
): Promise<BatchReader["filesOf"]> {
  const pages = pending.flatMap(({ subject }) => (subject.kind === "item" ? [] : [subject]));
  const read = new Map(
    pages.map((subject) => [nameOf(subject), subjectFiles(reader, subject)] as const),
  );

  await Promise.allSettled(read.values());

  return (subject) => read.get(nameOf(subject)) ?? subjectFiles(reader, subject);
}

type StoredRows = Awaited<ReturnType<typeof storedFilesOfItems>>;

function filesAhead(
  { target, savedOf }: Readonly<Pick<BatchReader, "target" | "savedOf">>,
  pending: ReadonlyArray<PendingVaultNote>,
  rows: StoredRows,
) {
  const storedOf = Map.groupBy(rows, ({ itemId }) => itemId);
  const limit = Math.min(target.skipAbove ?? VAULT_FILE_BYTES, VAULT_FILE_BYTES);

  return pending.flatMap(({ subject, sequence }) => {
    if (subject.kind !== "item") return [];

    const written = new Set(
      savedOf(subject).flatMap((saved) => (saved.sequence === sequence ? [saved.path] : [])),
    );

    return (storedOf.get(subject.item) ?? []).flatMap(({ itemId, key, location, size }) => {
      if (key === null || location === null || size === null || size > limit) return [];

      const path = vaultFilePath(key);

      return written.has(path)
        ? []
        : [{ itemId, file: { path, kind: "binary" as const, key, location, size } }];
    });
  });
}

export async function vaultFiles(
  input: Readonly<Omit<Reader, "planOf"> & { pending: ReadonlyArray<PendingVaultNote> }>,
): Promise<VaultBatch> {
  const { ports, pending } = input;
  const itemIds = pending.flatMap(({ subject }) => (subject.kind === "item" ? [subject.item] : []));
  const reader = { ...input, planOf: itemPlanner(ports, itemIds) };
  const [savedOf, filesOf, rows] = await Promise.all([
    savedFiles(ports.db, pending),
    readyFiles(reader, pending),
    itemIds.length === 0 ? [] : storedFilesOfItems(ports.db, itemIds),
  ]);
  const ahead = readingAhead(input, filesAhead({ ...input, savedOf }, pending, rows));

  try {
    return await take(
      { ...reader, ahead, savedOf, filesOf, readUntil: performance.now() + READING_MS },
      pending,
    );
  } finally {
    ahead.stop();
  }
}
