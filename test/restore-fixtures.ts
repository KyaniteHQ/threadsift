import assert from "node:assert/strict";

import { z } from "zod";

import {
  RestoreStatusSchema,
  StartedRestoreSchema,
  partsOf,
  RESTORE_DIRECTORY_ENTRIES,
} from "../src/core/contract/restore-contract.ts";
import type { RestoreStatus, RunningPhase } from "../src/core/contract/restore-contract.ts";
import type { Database } from "../src/core/kernel/database.ts";
import type { RestoreRow } from "../src/core/schema/schema.ts";
import { startRestore } from "../src/features/backup/core/restore-start.ts";
import type { Answer, Instance } from "./instance.ts";
import { untilRetried } from "./job-fixtures.ts";
import { until } from "./library-fixtures.ts";
import { zipOfFiles } from "./zip-fixtures.ts";

const RESTORE_DEADLINE_MS = 600_000;

export async function archiveOff(instance: Instance): Promise<void> {
  const saved = await instance.send("PUT", "/api/settings/reddit", { archiveFill: false });

  assert.equal(saved.status, 200);
}

export function putPart(
  instance: Instance,
  id: number,
  bytes: Uint8Array,
  part = 1,
): Promise<Response> {
  return instance.request(`/api/restore/${String(id)}/parts/${String(part)}`, {
    method: "PUT",
    headers: { "content-type": "application/octet-stream" },
    body: bytes.slice(),
  });
}

export async function uploadedRestore(instance: Instance, bytes: Uint8Array): Promise<number> {
  const parts = partsOf(bytes.length);
  const { id, partBytes } = await instance.read("POST", "/api/restore", StartedRestoreSchema, {
    bytes: bytes.length,
    parts,
  });
  const answers = await Promise.all(
    Array.from({ length: parts }, (_, at) =>
      putPart(instance, id, bytes.subarray(at * partBytes, (at + 1) * partBytes), at + 1),
    ),
  );

  assert.deepEqual(
    answers.map(({ status }) => status),
    answers.map(() => 204),
  );

  return id;
}

export async function startedOnCloudflare(instance: Instance) {
  const empty = new Uint8Array(0);
  const zip = zipOfFiles(
    Array.from({ length: RESTORE_DIRECTORY_ENTRIES.cloudflare + 1 }, (_, at) => ({
      name: `threadsift-export/items/${String(at)}/post-1-1.md`,
      bytes: empty,
    })),
  );
  const id = await uploadedRestore(instance, zip);
  const { core } = instance;
  const started = await startRestore(
    {
      ...core,
      config: { ...core.config, restoreEntryLimit: RESTORE_DIRECTORY_ENTRIES.cloudflare },
    },
    id,
  );

  return { id, started };
}

export async function startedRestore(instance: Instance, bytes: Uint8Array): Promise<number> {
  const id = await uploadedRestore(instance, bytes);

  assert.equal((await instance.send("POST", `/api/restore/${String(id)}/start`)).status, 202);

  return id;
}

export function restoreStatus(instance: Instance): Promise<RestoreStatus> {
  return instance.read("GET", "/api/restore", RestoreStatusSchema);
}

type Settled = Exclude<RestoreStatus["state"], "uploading" | "running" | "cancelling">;

export type SettledStatus<State extends Settled> = Extract<RestoreStatus, { state: State }>;

const isSettled =
  <State extends Settled>(states: ReadonlyArray<State>) =>
  (status: RestoreStatus): status is SettledStatus<State> =>
    states.some((settled) => settled === status.state);

export function settledRestore<State extends Settled>(
  instance: Instance,
  states: ReadonlyArray<State>,
) {
  return until(
    `the Restore is ${states.join(" or ")}`,
    () => restoreStatus(instance),
    isSettled(states),
    RESTORE_DEADLINE_MS,
  );
}

export const settledAfterRetries = <State extends Settled>(instance: Instance, state: State) =>
  untilRetried(
    instance,
    "restore",
    `the Restore is ${state}`,
    () => restoreStatus(instance),
    isSettled([state]),
    RESTORE_DEADLINE_MS,
  );

const StepReadSchema = z
  .tuple([z.array(z.object({ id: z.number(), extras: z.string() })).min(1)])
  .rest(z.unknown());

export function watchedSearchSteps(
  db: Database,
  onStep: (ids: ReadonlyArray<number>) => Promise<void> | void,
): Database {
  const batch = db.batch.bind(db);

  db.batch = async (statements) => {
    const answer = await batch(statements);
    const read = StepReadSchema.safeParse(answer);

    if (read.success) await onStep(read.data[0].map(({ id }) => id));

    return answer;
  };

  return db;
}

export async function restoredDone(instance: Instance) {
  const status = await settledRestore(instance, ["done", "failed"]);

  assert.ok(status.state === "done", JSON.stringify(status));

  return status;
}

interface Staging {
  readonly id?: number;
  readonly state?: RestoreRow["state"];
  readonly phase?: RunningPhase;
  readonly cursor?: string;
  readonly failure?: RestoreRow["failure"];
  readonly wrote?: boolean;
  readonly touchedAt?: number;
}

export function stagedRestore(
  database: Pick<Instance["database"], "exec">,
  {
    id = 1,
    state = "running",
    phase = "tables",
    cursor = "{}",
    failure = null,
    wrote = false,
    touchedAt = 1,
  }: Staging = {},
): void {
  database.exec(
    "insert into restores (id, state, part_manifest, bytes, parts, created_at, updated_at) values (?, 'uploading', '{}', 1, 1, 1, ?)",
    id,
    touchedAt,
  );

  if (state === "uploading") return;

  database.exec("update restores set state = 'running', phase = 'check' where id = ?", id);

  const undoing = state === "cancelling" || state === "cancel-failed";

  if (undoing) {
    database.exec("update restores set state = 'cancelling', phase = 'undoing' where id = ?", id);
  }

  database.exec(
    "update restores set state = ?, phase = ?, cursor = ?, failure = ?, wrote = ? where id = ?",
    state,
    undoing ? "undoing" : phase,
    cursor,
    failure,
    wrote ? 1 : 0,
    id,
  );
}

export function holdLibrary(
  instance: Instance,
  state: "running" | "paused" | "failed",
  failure: "no-manifest" | "other-release" | null,
  phase: "check" | "tables" = "tables",
  wrote = false,
): void {
  releaseLibrary(instance);
  stagedRestore(instance.database, { state, phase, failure, wrote });
}

export function releaseLibrary(instance: Instance): void {
  instance.database.exec("delete from restores where id = 1");
}

export async function whileHeld<Seen>(
  instance: Instance,
  run: () => Promise<Seen>,
  state: "running" | "paused" = "running",
): Promise<Seen> {
  assert.equal(
    instance.database.rowCount("restores"),
    0,
    "whileHeld stages Restore 1 on an Instance that holds no Restore",
  );
  holdLibrary(instance, state, null);

  try {
    return await run();
  } finally {
    releaseLibrary(instance);
  }
}

const RefusalBodySchema = z.object({ error: z.string(), code: z.string() });

export function refusal(answer: Answer) {
  return { status: answer.status, body: RefusalBodySchema.parse(JSON.parse(answer.body)) };
}
