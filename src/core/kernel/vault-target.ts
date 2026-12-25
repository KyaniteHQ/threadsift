import type { LogMonth } from "../schema/vault-log-month.ts";
import type { VaultSubject } from "../schema/vault-subject.ts";

export type VaultFile = Readonly<{ path: string }> &
  (
    | Readonly<{ kind: "binary"; key: string; location: string | null; size: number }>
    | Readonly<{ kind: "memory"; bytes: Uint8Array }>
    | Readonly<{ kind: "delete" }>
  );

export function vaultFileSize(file: VaultFile): number {
  return file.kind === "delete" ? 0 : file.kind === "binary" ? file.size : file.bytes.length;
}

export interface VaultProgress {
  readonly path: string;
  readonly subject: VaultSubject;
  readonly sequence: number;
  readonly version: string | null;
}

export type VaultChange = VaultProgress &
  (Readonly<{ kind: "put"; bytes: Uint8Array }> | Readonly<{ kind: "delete" }>);

export interface VaultWrite {
  readonly files: ReadonlyArray<VaultChange>;
  readonly current: () => Promise<boolean>;
}

export type VaultHeld = Readonly<{ kind: "ours"; version: string }> | Readonly<{ kind: "foreign" }>;

export interface VaultTarget {
  readonly skipAbove: number | null;
  readonly verify: () => Promise<void>;
  readonly prepare: (current: VaultWrite["current"]) => Promise<void>;
  readonly subjects: () => Promise<ReadonlyArray<VaultSubject>>;
  readonly logMonths: () => Promise<ReadonlyArray<LogMonth>>;
  readonly files: (
    subject: VaultSubject,
  ) => Promise<ReadonlyArray<Readonly<{ path: string; held: VaultHeld }>>>;
  readonly versionOf: (bytes: Uint8Array) => Promise<string>;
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
