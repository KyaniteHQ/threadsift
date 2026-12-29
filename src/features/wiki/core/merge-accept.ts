import { asc, eq } from "drizzle-orm";

import type {
  Acceptance,
  MergeKind,
  ProposalState,
} from "../../../core/contract/proposal-contract.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { showsLibrary } from "../../../core/library-hold/library-identity.ts";
import type { ShownLibrary } from "../../../core/library-hold/library-identity.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/library-hold/restore-hold.ts";
import { mergeRuns } from "../../../core/schema/schema.ts";
import { applyUnit } from "./merge-apply.ts";
import { recordingFailure } from "./merge-failure.ts";
import { MERGE, mergeSide } from "./merge-kinds.ts";
import type { MergeKindSpec, MergeRow } from "./merge-unit.ts";
import { proposalClaimed } from "./proposal-lifecycle.ts";
import { readProposalState } from "./proposal-rows.ts";

const UNITS_PER_RUN = 50;

type MergeAcceptance = Exclude<Acceptance, "not-current" | "no-provider">;

type RunAnswer = Extract<
  MergeAcceptance,
  "done" | "applying" | "unknown" | "merge-failed" | "not-open"
>;

async function readRun(db: Database, id: number, kind: MergeKind): Promise<MergeRow | undefined> {
  const spec: MergeKindSpec = MERGE[kind];
  const from = mergeSide(spec, "from");
  const into = mergeSide(spec, "into");

  const [row] = await db
    .select({
      cursor: mergeRuns.cursor,
      revision: mergeRuns.revision,
      fromId: from.id,
      fromKey: from.key,
      fromName: from.name,
      intoId: into.id,
      intoKey: into.key,
      intoName: into.name,
    })
    .from(mergeRuns)
    .innerJoin(spec.subject, eq(spec.subject.proposalId, mergeRuns.proposalId))
    .where(eq(mergeRuns.proposalId, id));

  return row === undefined
    ? undefined
    : {
        kind,
        cursor: row.cursor,
        revision: row.revision,
        from: { id: row.fromId, key: row.fromKey, name: row.fromName },
        into: { id: row.intoId, key: row.intoKey, name: row.intoName },
      };
}

const AFTER_RUN = {
  accepted: "done",
  open: "merge-failed",
  rejected: "not-open",
} as const satisfies Readonly<Record<ProposalState, RunAnswer>>;

const UNCLAIMED = {
  accepted: "not-open",
  open: "merge-busy",
  rejected: "not-open",
} as const satisfies Readonly<Record<ProposalState, MergeAcceptance>>;

async function answerOf<Answer extends MergeAcceptance>(
  db: Database,
  id: number,
  answers: Readonly<Record<ProposalState, Answer>>,
): Promise<Answer | "unknown"> {
  const state = await readProposalState(db, id);

  return state === undefined ? "unknown" : answers[state];
}

async function runUnit(
  ports: JobPorts,
  id: number,
  run: Readonly<MergeRow>,
  units: number,
): Promise<RunAnswer> {
  const outcome = await recordingFailure(ports.db, { id, revision: run.revision }, () =>
    whileOpen(() => applyUnit(ports, id, run)),
  );

  if (isClosed(outcome)) return "applying";

  if (outcome === "ended") return answerOf(ports.db, id, AFTER_RUN);

  return runUnits(ports, id, run.kind, units + 1, outcome);
}

async function runUnits(
  ports: JobPorts,
  id: number,
  kind: MergeKind,
  units = 0,
  advanced: Readonly<MergeRow> | null = null,
): Promise<RunAnswer> {
  const run = advanced ?? (await readRun(ports.db, id, kind));

  if (run === undefined) return answerOf(ports.db, id, AFTER_RUN);

  if (units === UNITS_PER_RUN) return "applying";

  return runUnit(ports, id, run, units);
}

export async function acceptMerge(
  ports: JobPorts,
  id: number,
  kind: MergeKind,
  shown: ShownLibrary,
): Promise<MergeAcceptance> {
  const { db } = ports;
  const claimed = await whileOpen(() =>
    heldBatch(db, proposalClaimed(db, id, kind), showsLibrary(shown)),
  );

  if (isClosed(claimed)) return "restoring";

  const [claim] = claimed?.[0] ?? [];

  return claim === undefined ? answerOf(db, id, UNCLAIMED) : runUnits(ports, id, kind);
}

export async function continueMerges(ports: JobPorts): Promise<void> {
  const runs = await ports.db
    .select({ id: mergeRuns.proposalId, kind: mergeRuns.kind })
    .from(mergeRuns)
    .orderBy(asc(mergeRuns.proposalId));

  await runs.reduce(async (earlier, { id, kind }) => {
    await earlier;
    await runUnits(ports, id, kind);
  }, Promise.resolve());
}
