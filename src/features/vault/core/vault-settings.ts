import { eq, isNotNull, sql } from "drizzle-orm";

import { VAULT_DEADLINE_MS } from "../../../core/contract/vault-contract.ts";
import type {
  VaultInput,
  VaultRefusal,
  VaultView,
  VaultVerifyInput,
} from "../../../core/contract/vault-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { guardedBatch } from "../../../core/kernel/guards.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { SEALED_AS, sealedCredentialState } from "../../../core/kernel/sealed-secret.ts";
import type { Sealer } from "../../../core/kernel/sealed-secret.ts";
import { DATABASE_NOW } from "../../../core/kernel/sql-expressions.ts";
import {
  mirrorFiles,
  mirrorNotes,
  sameDestination,
  savedVault,
  vaultSettings,
} from "../../../core/schema/vault-tables.ts";
import { conflictsForgotten, everyNoteUnqueued } from "../../../core/vault-queue/vault-queue.ts";
import { ITEM_NOTE_FORMAT } from "../../item-note/core/item-note.ts";
import { VaultFailure, refusalReason } from "./vault-failure.ts";
import { vaultGithub } from "./vault-github.ts";
import { wholeLibraryStale } from "./vault-library.ts";
import { NEW_VAULT_CLAIM, vaultFolderIdleAt } from "./vault-state.ts";

type VaultPorts = Pick<Ports, "db" | "secrets" | "vaultFolder">;

type GithubVerifyInput = Readonly<Exclude<VaultVerifyInput, { mode: "folder" }>>;

async function readSaved(db: Database) {
  const [row] = await db.select().from(vaultSettings);
  return row === undefined ? null : savedVault(row);
}

async function folderConflicts(db: Database) {
  const rows = await db
    .selectDistinct({ path: mirrorNotes.conflictPath })
    .from(mirrorNotes)
    .where(isNotNull(mirrorNotes.conflictPath))
    .orderBy(mirrorNotes.conflictPath);
  return rows.flatMap(({ path }) => (path === null ? [] : [path]));
}

export async function readVaultSettings({
  db,
  secrets,
  vaultFolder,
}: VaultPorts): Promise<VaultView> {
  const saved = await readSaved(db);
  const folderAvailable = vaultFolder !== null;
  const unsealed = secrets === null ? "no-sealing-key" : "none";
  if (saved === null) return { mode: "none", folderAvailable, token: unsealed };
  if (saved.mode === "folder") {
    return {
      mode: "folder",
      folderAvailable,
      folder: saved.folder,
      conflicts: await folderConflicts(db),
      token: unsealed,
    };
  }

  const opened =
    secrets === null ? null : await secrets.open(saved.sealedToken, SEALED_AS.vaultToken);
  return {
    mode: "github",
    folderAvailable,
    repository: saved.repository,
    branch: saved.branch,
    token: sealedCredentialState(secrets, { opened: opened !== null }),
  };
}

function refused(reason: VaultRefusal["reason"]): VaultRefusal {
  return { kind: "refused", reason };
}

const folderIdle = vaultFolderIdleAt(DATABASE_NOW);

async function settingRow({ secrets, vaultFolder }: VaultPorts, input: Readonly<VaultInput>) {
  if (input.mode === "folder") {
    if (vaultFolder === null) return refused("folder-unavailable");
    return {
      mode: input.mode,
      folder: input.folder,
      repository: null,
      branch: null,
      sealedToken: null,
    };
  }
  if (secrets === null) return refused("secret-missing");
  return {
    mode: "github" as const,
    folder: null,
    repository: input.repository,
    branch: input.branch,
    sealedToken: await secrets.seal(input.token, SEALED_AS.vaultToken),
  };
}

export async function saveVaultSettings(ports: VaultPorts, input: Readonly<VaultInput>) {
  const { db } = ports;
  const target = await settingRow(ports, input);
  if ("kind" in target) return target;
  const row = { ...target, id: 1, wikiPending: false, itemNoteFormat: ITEM_NOTE_FORMAT };
  const changed = sql`exists (select 1 from ${vaultSettings} where not (${sameDestination(savedVault(target))}))`;
  const saved = await guardedBatch(db, folderIdle, [
    db.delete(mirrorFiles).where(changed),
    conflictsForgotten(db, changed),
    db
      .insert(vaultSettings)
      .values(row)
      .onConflictDoUpdate({
        target: vaultSettings.id,
        set: {
          ...row,
          leaseClaim: NEW_VAULT_CLAIM,
          leaseUntil: 0,
          nextAttemptAt: 0,
          rateFailures: 0,
          scanPending: true,
        },
      }),
    ...wholeLibraryStale(db),
  ]);
  return saved ? readVaultSettings(ports) : refused("vault-busy");
}

export async function removeVaultSettings(ports: VaultPorts) {
  const removed = await guardedBatch(ports.db, folderIdle, [
    ports.db.delete(vaultSettings).where(eq(vaultSettings.id, 1)),
    everyNoteUnqueued(ports.db),
    ports.db.delete(mirrorFiles),
  ]);
  return removed ? readVaultSettings(ports) : refused("vault-busy");
}

async function savedToken(db: Database, secrets: Sealer, input: GithubVerifyInput) {
  const saved = await readSaved(db);
  if (
    saved?.mode !== "github" ||
    saved.repository !== input.repository ||
    saved.branch !== input.branch
  ) {
    return null;
  }
  return (await secrets.open(saved.sealedToken, SEALED_AS.vaultToken)) ?? "unreadable";
}

async function verifyGithub(
  ports: VaultPorts & Pick<Ports, "network">,
  input: GithubVerifyInput,
  signal: AbortSignal,
) {
  if (ports.secrets === null) return refused("secret-missing");
  const token = input.token ?? (await savedToken(ports.db, ports.secrets, input));
  if (token === "unreadable") return refused("secret-missing");
  if (token === null) return refused("not-configured");
  await vaultGithub(ports.network, { ...input, token }, signal).verify();
  return { kind: "verified" } as const;
}

export async function verifyVaultSettings(
  ports: VaultPorts & Pick<Ports, "network">,
  input: Readonly<VaultVerifyInput>,
  signal: AbortSignal,
) {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(VAULT_DEADLINE_MS)]);
  try {
    if (input.mode !== "folder") return await verifyGithub(ports, input, deadline);
    if (ports.vaultFolder === null) return refused("folder-unavailable");
    await ports.vaultFolder(input.folder, deadline).verify();
    return { kind: "verified" } as const;
  } catch (error) {
    if (!(error instanceof VaultFailure)) throw error;
    return refused(refusalReason(error.reason));
  }
}
