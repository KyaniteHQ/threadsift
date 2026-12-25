import { VAULT_FILE_BYTES } from "../../../core/contract/vault-contract.ts";
import { VaultNoteFailure } from "../../../core/contract/vault-note-failure.ts";
import { vaultNotePath } from "../../../core/kernel/vault-paths.ts";
import { ofSubject, parkVaultNote } from "../../../core/kernel/vault-queue.ts";
import type { PendingVaultNote } from "../../../core/kernel/vault-queue.ts";
import type { VaultSubject } from "../../../core/kernel/vault-subject.ts";
import { mirrorFiles } from "../../../core/kernel/vault-tables.ts";
import { vaultFileSize } from "../../../core/kernel/vault-target.ts";
import type {
  VaultChange,
  VaultFile,
  VaultHeld,
  VaultProgress,
} from "../../../core/kernel/vault-target.ts";
import { itemPlanner } from "../../item-note/core/plan-source.ts";
import { vaultContent } from "./vault-content.ts";
import { subjectFiles } from "./vault-subject-files.ts";
import type { Reader } from "./vault-subject-files.ts";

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

const EMPTY: Prepared = { changes: [], progress: [], bytes: 0, complete: true };

function groupsOf(
  files: ReadonlyArray<VaultFile>,
  previous: ReadonlyArray<Readonly<{ path: string }>>,
  subject: VaultSubject,
) {
  const paths = new Set(files.map(({ path }) => path));
  const notePath = vaultNotePath(subject);
  const isNote = ({ path }: Readonly<{ path: string }>) => path === notePath;
  const deletes = previous.flatMap(({ path }) =>
    paths.has(path) ? [] : [{ path, kind: "delete" as const }],
  );

  const removals =
    files.length === 0
      ? [deletes.filter((file) => isNote(file)), deletes.filter((file) => !isNote(file))]
      : [deletes];

  return [files.filter((file) => !isNote(file)), files.filter((file) => isNote(file)), ...removals];
}

interface FileReader extends Reader {
  readonly note: PendingVaultNote;
  readonly remote: Readonly<ReadonlyMap<string, VaultHeld>>;
  readonly saved: ReadonlyArray<Readonly<typeof mirrorFiles.$inferSelect>>;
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

async function prepareFile(reader: FileReader, file: VaultFile) {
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
  const bytes = await vaultContent({ ports: reader.ports, file, signal: reader.signal });
  const version = await reader.target.versionOf(bytes);
  const unchanged = held?.kind === "ours" && held.version === version;
  return {
    progress: { ...progress, version },
    change: unchanged ? null : { ...progress, kind: "put" as const, version, bytes },
  };
}

async function prepareGroup(
  reader: FileReader,
  files: ReadonlyArray<VaultFile>,
  budget: number,
  taken: Prepared = EMPTY,
): Promise<Prepared> {
  const [file, ...rest] = files;
  if (file === undefined) return taken;
  if (alreadyWritten(reader, file)) return prepareGroup(reader, rest, budget, taken);
  const size = vaultFileSize(file);
  if (size > VAULT_FILE_BYTES) throw new VaultNoteFailure("file-too-large");
  if (taken.bytes + size > budget) return { ...taken, complete: false };
  const result = await prepareFile(reader, file);
  const next = {
    changes: result.change === null ? taken.changes : [...taken.changes, result.change],
    progress: [...taken.progress, result.progress],
    bytes: taken.bytes + (result.change === null ? 0 : size),
    complete: true,
  };
  return prepareGroup(reader, rest, budget, next);
}

async function prepareSubject(
  reader: Reader,
  note: PendingVaultNote,
  budget: number,
): Promise<Prepared & Pick<VaultBatch, "oversized" | "logMonthsChanged">> {
  const { files, oversized } = await subjectFiles(reader, note.subject);
  const previous = await reader.target.files(note.subject);
  const saved = await reader.ports.db
    .select()
    .from(mirrorFiles)
    .where(ofSubject(mirrorFiles, note.subject));
  const input = {
    ...reader,
    note,
    remote: new Map(previous.map((file) => [file.path, file.held])),
    saved,
  };
  const prepared = await prepareGroups(input, groupsOf(files, previous, note.subject), budget, []);
  const logMonthsChanged =
    note.subject.kind === "log-month" &&
    prepared.complete &&
    (files.length === 0 || previous.length === 0 || saved.length === 0);
  return { ...prepared, oversized, logMonthsChanged };
}

async function prepareGroups(
  reader: FileReader,
  groups: ReadonlyArray<ReadonlyArray<VaultFile>>,
  budget: number,
  progress: ReadonlyArray<VaultProgress>,
): Promise<Prepared> {
  const [group, ...rest] = groups;
  if (group === undefined) return { ...EMPTY, progress };
  const prepared = await prepareGroup(reader, group, budget);
  const observed = [...progress, ...prepared.progress];
  if (!prepared.complete || prepared.changes.length > 0) {
    return {
      ...prepared,
      progress: observed,
      complete: prepared.complete && rest.every((later) => later.length === 0),
    };
  }
  return prepareGroups(reader, rest, budget, observed);
}

async function take(
  reader: Reader,
  pending: ReadonlyArray<PendingVaultNote>,
  taken: VaultBatch,
  bytes: number,
): Promise<VaultBatch> {
  const [note, ...rest] = pending;
  if (note === undefined) return taken;
  let prepared: Awaited<ReturnType<typeof prepareSubject>>;
  try {
    prepared = await prepareSubject(reader, note, VAULT_FILE_BYTES - bytes);
  } catch (error) {
    if (!(error instanceof VaultNoteFailure)) throw error;
    await parkVaultNote(reader.ports.db, note, error);
    return take(reader, rest, taken, bytes);
  }
  const next = {
    pending: [...taken.pending, note],
    complete: prepared.complete ? [...taken.complete, note] : taken.complete,
    files: [...taken.files, ...prepared.changes],
    progress: [...taken.progress, ...prepared.progress],
    oversized: [...taken.oversized, ...prepared.oversized],
    logMonthsChanged: taken.logMonthsChanged || prepared.logMonthsChanged,
  };
  return prepared.complete ? take(reader, rest, next, bytes + prepared.bytes) : next;
}

export function vaultFiles(
  input: Readonly<Omit<Reader, "planOf"> & { pending: ReadonlyArray<PendingVaultNote> }>,
): Promise<VaultBatch> {
  const itemIds = input.pending.flatMap(({ subject }) =>
    subject.kind === "item" ? [subject.item] : [],
  );

  return take(
    { ...input, planOf: itemPlanner(input.ports, itemIds) },
    input.pending,
    { pending: [], complete: [], files: [], progress: [], oversized: [], logMonthsChanged: false },
    0,
  );
}
