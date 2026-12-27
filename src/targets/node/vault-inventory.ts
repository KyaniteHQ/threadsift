import { createHash } from "node:crypto";
import { constants, fstatSync, openSync, readSync, readdirSync } from "node:fs";

import { VAULT_FILE_BYTES } from "../../core/contract/vault-contract.ts";
import type { VaultHeld } from "../../core/kernel/vault-target.ts";
import type { VaultListing } from "../../features/vault/core/vault-paths.ts";
import { closeVaultFd, inMirrorFolder, inVaultDirectory } from "./vault-directory.ts";
import type { VaultDirectory } from "./vault-directory.ts";
import { receiptFolder } from "./vault-folders.ts";
import { pendingName, writtenAt } from "./vault-staging.ts";

const REGULAR_READ = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const READ_BYTES = 64 * 1024;
const OVERSIZED: VaultHeld = { kind: "ours", version: "" };

function versionOfSize(size: number) {
  return createHash("sha1").update(`blob ${String(size)}\0`);
}

export function folderVersion(bytes: Uint8Array): string {
  return versionOfSize(bytes.length).update(bytes).digest("hex");
}

function heldAt(receipt: string): VaultHeld {
  const fd = openSync(receipt, REGULAR_READ);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) return { kind: "foreign" };
    if (stat.size > VAULT_FILE_BYTES) return OVERSIZED;
    const version = versionOfSize(stat.size);
    const chunk = new Uint8Array(READ_BYTES);
    let total = 0;
    for (let read = readSync(fd, chunk); read > 0; read = readSync(fd, chunk)) {
      total += read;
      if (total > VAULT_FILE_BYTES) return OVERSIZED;
      version.update(chunk.subarray(0, read));
    }
    return { kind: "ours", version: version.digest("hex") };
  } finally {
    closeVaultFd(fd);
  }
}

interface Receipt {
  readonly receipt: string;
  readonly published: boolean;
}

interface Receipts {
  readonly folders: ReadonlyArray<string>;
  readonly files: Readonly<ReadonlyMap<string, Receipt>>;
}

function receiptsIn(
  receipts: VaultDirectory,
  destination: VaultDirectory | undefined,
  named: (name: string) => boolean,
): Receipts {
  const folders: Array<string> = [];
  const files = new Map<string, Receipt>();
  for (const entry of readdirSync(receipts.path, { withFileTypes: true })) {
    const name = pendingName(entry.name);
    if (entry.isDirectory()) folders.push(name);
    if (!entry.isFile() || !named(name)) continue;
    const receipt = `${receipts.path}/${entry.name}`;
    const published =
      destination !== undefined && writtenAt(`${destination.path}/${name}`, receipt);
    if (published || !files.has(name)) files.set(name, { receipt, published });
  }
  return { folders, files };
}

function readIn<Result>(
  root: VaultDirectory,
  [, ...parts]: ReadonlyArray<string>,
  named: (name: string) => boolean,
  read: (found: Receipts) => Result,
) {
  return inVaultDirectory(
    root,
    receiptFolder(parts),
    false,
    async (receipts) =>
      (await inMirrorFolder(root, parts, (directory) =>
        read(receiptsIn(receipts, directory, named)),
      )) ?? read(receiptsIn(receipts, undefined, named)),
  );
}

export function folderListing(root: VaultDirectory): VaultListing {
  return {
    entries: async (folder) =>
      (await readIn(
        root,
        folder,
        () => true,
        ({ folders, files }) => [
          ...folders.map((name) => ({ kind: "folder" as const, name })),
          ...[...files].map(([name, { published }]) => ({
            kind: "file" as const,
            name,
            ours: published,
          })),
        ],
      )) ?? [],
    held: async (folder, named) =>
      (await readIn(root, folder, named, ({ files }) =>
        [...files].map(([name, { receipt, published }]) => ({
          name,
          held: published ? heldAt(receipt) : ({ kind: "foreign" } as const),
        })),
      )) ?? [],
  };
}
