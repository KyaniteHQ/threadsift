import { pause } from "../../../core/contract/pause.ts";
import { VAULT_DEADLINE_MS, VAULT_NOTE_LIMIT } from "../../../core/contract/vault-contract.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { bestEffort, logFailure, report } from "../../../core/kernel/failure-log.ts";
import { VaultFileConflict } from "../../../core/kernel/vault-target.ts";
import type { VaultTarget } from "../../../core/kernel/vault-target.ts";
import { dueVaultNotes, dueVaultNotesOf } from "../../../core/vault-queue/vault-queue.ts";
import type { PendingVaultNote } from "../../../core/vault-queue/vault-queue.ts";
import { VaultFailure, vaultFailure } from "./vault-failure.ts";
import { vaultFiles } from "./vault-files.ts";
import { requeueItemNotes } from "./vault-item-notes.ts";
import { openVaultTarget } from "./vault-open-target.ts";
import {
  acknowledgeVault,
  seedVaultInventory,
  currentVaultNotes,
  currentVaultLease,
  parkVaultConflict,
  claimVaultLease,
  finishVaultLease,
} from "./vault-state.ts";
import type { VaultLease } from "./vault-state.ts";

const TOPIC_NOTE_LIMIT = 4;
const SHARED_NOTE_LIMIT = 4;
const ITEM_NOTE_LIMITS = {
  folder: 100,
  github: VAULT_NOTE_LIMIT - TOPIC_NOTE_LIMIT - SHARED_NOTE_LIMIT,
};
const FAILURE_WAIT_MS = 60_000;
const REBUILD_WAIT_MS = 1000;

interface Drain {
  readonly ports: JobPorts;
  readonly lease: Readonly<VaultLease>;
  readonly target: VaultTarget;
  readonly signal: AbortSignal;
}

async function publish(
  { ports, target, signal, lease }: Drain,
  pending: ReadonlyArray<PendingVaultNote>,
) {
  if (pending.length === 0) return;
  const batch = await vaultFiles({ ports, target, signal, pending });
  if (batch.pending.length === 0) return;
  const current = async () =>
    (await currentVaultNotes(ports.db, lease, batch.pending)).length === batch.pending.length;
  if (!(await current())) throw vaultFailure("stale");
  await target.write({
    files: batch.files,
    current,
  });
  await acknowledgeVault(ports.db, lease, batch);
}

async function publishCurrent(
  input: Drain,
  pending: ReadonlyArray<PendingVaultNote>,
): Promise<void> {
  try {
    await publish(input, pending);
  } catch (error) {
    if (error instanceof VaultFileConflict) {
      await parkVaultConflict(input.ports.db, input.lease, error.file);
      const remaining = pending.filter(({ sequence }) => sequence !== error.file.sequence);
      if (remaining.length < pending.length) await publishCurrent(input, remaining);
      return;
    }
    if (!(error instanceof VaultFailure) || error.reason !== "stale") throw error;
    const remaining = await currentVaultNotes(input.ports.db, input.lease, pending);
    report("vault-write-stale", {
      claim: input.lease.claim,
      kind: pending[0]?.subject.kind ?? "none",
      remaining: remaining.length,
    });
    if (remaining.length > 0 && remaining.length < pending.length) {
      await publishCurrent(input, remaining);
    }
  }
}

async function publishShared(
  input: Drain,
  pending: ReadonlyArray<PendingVaultNote>,
): Promise<void> {
  const [note, ...remaining] = pending;
  if (note === undefined) return;
  await publishCurrent(input, [note]);
  await publishShared(input, remaining);
}

async function drain(
  ports: JobPorts,
  lease: Readonly<VaultLease>,
  signal: AbortSignal,
): Promise<void> {
  const target = await openVaultTarget(ports, lease, signal);
  await target.prepare(() => currentVaultLease(ports.db, lease));
  if (lease.scanPending || lease.wikiPending) {
    await seedVaultInventory(ports.db, lease, await target.subjects());
  }
  await requeueItemNotes(ports.db, lease);
  const input = { ports, lease, target, signal };
  const due = await dueVaultNotesOf(ports.db, {
    item: ITEM_NOTE_LIMITS[lease.saved.mode],
    topic: TOPIC_NOTE_LIMIT,
    shared: SHARED_NOTE_LIMIT,
  });
  await publishCurrent(input, due.item);
  await publishCurrent(input, due.topic);
  await publishShared(
    input,
    due.item.length + due.topic.length === 0
      ? due.shared
      : await dueVaultNotes(ports.db, SHARED_NOTE_LIMIT, "shared"),
  );
}

function failureWait(lease: Readonly<VaultLease>, cause: unknown): number | null {
  if (
    cause instanceof VaultFailure &&
    (cause.reason === "stale" || cause.reason === "branch-moved")
  ) {
    report("vault-write-stale", { claim: lease.claim });
    return null;
  }
  const fields =
    cause instanceof VaultFailure
      ? { claim: lease.claim, reason: cause.reason, status: cause.status ?? "none" }
      : { claim: lease.claim };
  logFailure("vault-mirror-failed", fields, cause);
  return cause instanceof VaultFailure && cause.until !== null
    ? cause.until
    : Date.now() + FAILURE_WAIT_MS;
}

async function rebuildingDrain(
  ports: JobPorts,
  lease: Readonly<VaultLease>,
  signal: AbortSignal,
  attempt: number,
): Promise<void> {
  try {
    await drain(ports, lease, signal);
  } catch (error) {
    if (!(error instanceof VaultFailure) || error.reason !== "branch-moved" || attempt >= 2) {
      throw error;
    }
    await pause(REBUILD_WAIT_MS);
    await rebuildingDrain(ports, lease, signal, attempt + 1);
  }
}

export async function mirrorVault(ports: JobPorts): Promise<void> {
  const started = Date.now();
  const signal = AbortSignal.timeout(VAULT_DEADLINE_MS);
  const lease = await claimVaultLease(ports.db, { started, deadlineMs: VAULT_DEADLINE_MS });
  if (lease === null) return;
  let until: number | null = null;
  let limited = false;
  try {
    await rebuildingDrain(ports, lease, signal, 0);
  } catch (error) {
    until = failureWait(lease, error);
    limited = error instanceof VaultFailure && error.reason === "rate-limited";
  } finally {
    await bestEffort(
      { event: "vault-lease-not-released", fields: { claim: lease.claim } },
      async () => {
        await finishVaultLease(ports.db, lease, { until, limited });
      },
    );
  }
}
