import type { SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { INTAKE_JOB_KINDS, isJobAbout } from "../contract/job-contract.ts";
import type {
  IntakeJobKind,
  JOB_SUBJECT,
  JobKind,
  JobKindAbout,
  WaitReason,
} from "../contract/job-contract.ts";
import type { Database } from "../kernel/database.ts";
import type { Ports } from "../kernel/ports.ts";
import type { JobRow } from "../schema/schema.ts";

export type JobPorts = Pick<
  Ports,
  | "db"
  | "files"
  | "network"
  | "vaultFolder"
  | "pages"
  | "jobs"
  | "ai"
  | "secrets"
  | "crypto"
  | "fetchers"
  | "config"
>;

export type JobWrites = ReadonlyArray<BatchItem<"sqlite">>;

type SubjectColumn = "itemId" | "topicId" | "exportId" | "restoreId";

interface SubjectFields {
  readonly item: {
    readonly itemId: number;
    readonly attemptKey: string;
    readonly imagePrefix: string;
  };
  readonly topic: { readonly topicId: number };
  readonly library: object;
  readonly export: { readonly exportId: number };
  readonly restore: { readonly restoreId: number };
}

type Claims = {
  readonly [Kind in JobKind]: Readonly<Omit<JobRow, "kind" | "address" | SubjectColumn>> & {
    readonly kind: Kind;
    readonly address: Kind extends IntakeJobKind ? string : null;
  } & SubjectFields[(typeof JOB_SUBJECT)[Kind]];
};

export type ClaimOf<Kind extends JobKind> = Claims[Kind];

export type ClaimedRow = ClaimOf<JobKind>;

export type ClaimedItemJob = ClaimOf<JobKindAbout<"item">>;

export type ClaimedIntakeJob = ClaimOf<IntakeJobKind>;

export type ClaimedTopicJob = ClaimOf<JobKindAbout<"topic">>;

interface ClaimedColumns extends JobRow {
  readonly attemptKey: string | null;
  readonly imagePrefix: string | null;
}

function isIntake(kind: JobKind): kind is IntakeJobKind {
  return INTAKE_JOB_KINDS.some((intake) => intake === kind);
}

function misfit({ id, kind }: Readonly<Pick<JobRow, "id" | "kind">>): Error {
  return new Error(`Job ${String(id)} of kind ${kind} does not hold the subject of its kind`);
}

function itemClaim(row: Readonly<ClaimedColumns>, kind: JobKindAbout<"item">): ClaimedItemJob {
  const {
    kind: _kind,
    topicId: _topicId,
    exportId: _exportId,
    restoreId: _restoreId,
    attemptKey,
    imagePrefix,
    address,
    itemId,
    ...columns
  } = row;

  if (itemId === null || attemptKey === null || imagePrefix === null) throw misfit(row);

  const claim = { ...columns, itemId, attemptKey, imagePrefix };

  if (!isIntake(kind)) return { ...claim, kind, address: null };

  if (address === null) throw misfit(row);

  return { ...claim, kind, address };
}

export function claimedRow(row: Readonly<ClaimedColumns>): ClaimedRow {
  if (isJobAbout("item", row.kind)) return itemClaim(row, row.kind);

  const {
    kind,
    attemptKey: _key,
    imagePrefix: _prefix,
    address: _address,
    itemId: _itemId,
    topicId,
    exportId,
    restoreId,
    ...columns
  } = row;
  const claim = { ...columns, address: null };

  if (isJobAbout("library", kind)) return { ...claim, kind };

  if (isJobAbout("topic", kind)) {
    if (topicId === null) throw misfit(row);

    return { ...claim, kind, topicId };
  }

  if (isJobAbout("export", kind)) {
    if (exportId === null) throw misfit(row);

    return { ...claim, kind, exportId };
  }

  if (restoreId === null) throw misfit(row);

  return { ...claim, kind, restoreId };
}

export interface JobCurrency {
  readonly current: () => Promise<boolean>;
  readonly discard: (cause: "stale" | "lease-lost" | "error") => ReadonlyArray<BatchItem<"sqlite">>;
}

export interface JobFiles {
  readonly written: ReadonlyArray<string>;
  readonly superseded: ReadonlyArray<string>;
}

export const NO_FILES: JobFiles = { written: [], superseded: [] };

export interface Precondition<Rebuilt extends SettledOutcome = SettledOutcome> {
  readonly holds: Readonly<SQLWrapper>;
  readonly rebuild: () => Promise<Rebuilt>;
}

export interface SettledOutcome {
  readonly writes: JobWrites;
  readonly precondition?: Precondition;
  readonly currency?: JobCurrency;
  readonly files?: JobFiles;
  readonly failedAttempt?: boolean;
  readonly continuation?: JobWrites;
}

export interface AnchoredOutcome extends SettledOutcome {
  readonly precondition: Precondition<AnchoredOutcome>;
}

interface OpenTask {
  readonly taskId: number;
  readonly current: Readonly<SQLWrapper>;
}

export interface DeferredOutcome {
  readonly deferredUntil: number;
  readonly wait: WaitReason | null;
  readonly countsAttempt: boolean;
  readonly unlessOpen?: OpenTask;
  readonly readyWhen?: Readonly<SQLWrapper>;
  readonly writes?: JobWrites;
}

export type JobOutcome = SettledOutcome | DeferredOutcome;

export type Closing =
  | { readonly kind: "closed" }
  | { readonly kind: "deferred"; readonly wait: WaitReason | null };

export interface JobClosing {
  readonly closing?:
    | ((db: Database, job: Readonly<ClaimedRow>, how: Closing) => JobWrites)
    | undefined;
  readonly afterClosed?:
    | ((ports: JobPorts, job: Readonly<ClaimedRow>, closed: boolean) => Promise<void>)
    | undefined;
}

export function settled<Outcome extends JobOutcome>(outcome: Outcome) {
  return { kind: "settled", outcome } as const;
}
