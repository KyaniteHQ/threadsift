import { z } from "zod";

import { TitledItemsSchema } from "./export-contract.ts";
import { DAY_MS, HOUR_MS } from "./time-units.ts";
import { WholeCount } from "./whole-count.ts";

export const COPY_STATES = ["open", "good", "removing", "removed"] as const;

export const GOOD_COPIES_KEPT = 7;

export const COPY_KEPT_MS = 7 * DAY_MS;

export const COPY_KEPT_LONGER_MS = 30 * DAY_MS;

export const COPY_EVERY_MS = DAY_MS;

export const COPY_RETRY_MS = HOUR_MS;

export const COPY_OVERDUE_MS = 2 * DAY_MS;

export const LATE_UPLOAD_MS = DAY_MS;

export const COPY_PART_BYTES = 5 * 1024 * 1024;

export const COPY_SETTINGS = [
  "THREADSIFT_BACKUP_ENDPOINT",
  "THREADSIFT_BACKUP_BUCKET",
  "THREADSIFT_BACKUP_ACCESS_KEY_ID",
  "THREADSIFT_BACKUP_SECRET_ACCESS_KEY",
] as const;

export type CopySetting = (typeof COPY_SETTINGS)[number];

export interface CopyBucket {
  readonly kind: "bucket";
  readonly place: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}

export type CopyDestination =
  | CopyBucket
  | { readonly kind: "none"; readonly missing: ReadonlyArray<CopySetting> };

const COPY_PROBLEMS = ["refused", "not-restorable", "incomplete", "failed"] as const;

export type CopyProblem = (typeof COPY_PROBLEMS)[number];

export const DailyCopySchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("not-set-up"), missing: z.array(z.enum(COPY_SETTINGS)).readonly() }),
  z.object({
    state: z.literal("set-up"),
    lastGood: z.object({ at: WholeCount, bytes: WholeCount }).nullable(),
    problem: z.enum(COPY_PROBLEMS).nullable(),
    incompleteItems: TitledItemsSchema,
    overdue: z.boolean(),
    undeleted: z.boolean(),
  }),
]);

export type DailyCopy = z.infer<typeof DailyCopySchema>;
