import { hex, joinedBytes } from "../contract/encoding.ts";
import type { VaultKind, VaultSubject } from "./vault-tables.ts";

export async function gitBlobSha(bytes: Uint8Array): Promise<string> {
  const header = new TextEncoder().encode(`blob ${String(bytes.length)}\0`);
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-1", joinedBytes([header, bytes]))));
}

export type VaultFile = Readonly<{ path: string }> &
  (
    | Readonly<{ kind: "binary"; key: string; size: number }>
    | Readonly<{ kind: "memory"; bytes: Uint8Array }>
    | Readonly<{ kind: "delete" }>
  );

export function vaultFileSize(file: VaultFile): number {
  return file.kind === "delete" ? 0 : file.kind === "binary" ? file.size : file.bytes.length;
}

export interface VaultProgress {
  readonly path: string;
  readonly subjectId: number;
  readonly noteKind: VaultKind;
  readonly sequence: number;
  readonly sha: string | null;
}

export type VaultChange = VaultProgress &
  (Readonly<{ kind: "put"; bytes: Uint8Array }> | Readonly<{ kind: "delete" }>);

export interface VaultWrite {
  readonly files: ReadonlyArray<VaultChange>;
  readonly current: () => Promise<boolean>;
}

export interface VaultTarget {
  readonly verify: () => Promise<void>;
  readonly subjects: () => Promise<ReadonlyArray<VaultSubject>>;
  readonly logMonths: () => Promise<ReadonlyArray<number>>;
  readonly files: (
    subject: VaultSubject,
  ) => Promise<ReadonlyArray<Readonly<{ path: string; sha: string }>>>;
  readonly write: (operation: Readonly<VaultWrite>) => Promise<void>;
}

export type VaultFolder = (path: string, signal: AbortSignal) => VaultTarget;

export class VaultFileConflict extends Error {
  readonly file: Readonly<VaultChange>;

  constructor(file: Readonly<VaultChange>) {
    super("folder-conflict");
    this.file = file;
  }
}
