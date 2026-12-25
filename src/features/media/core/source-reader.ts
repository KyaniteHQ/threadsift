import type { SQL } from "drizzle-orm";

import type { XReadNote } from "../../../core/contract/x-read-note.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type {
  ClaimedIntakeJob,
  Closing,
  JobOutcome,
  JobPorts,
  JobWrites,
} from "../../../core/kernel/job-outcome.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import type { Fetched } from "./details.ts";

export type DetailPorts = Readonly<Pick<Ports, "db" | "secrets" | "network" | "pages">>;

export type SourceRead =
  | { readonly kind: "fetched"; readonly fetched: Fetched }
  | { readonly kind: "settled"; readonly outcome: JobOutcome };

export type SourceOpening =
  | Extract<SourceRead, { kind: "settled" }>
  | {
      readonly kind: "readable";
      readonly pluginsFirst: () => Promise<boolean>;
      readonly read: (deadline: AbortSignal) => Promise<SourceRead>;
    };

export interface SourceReader {
  readonly details: (
    ports: DetailPorts,
    address: string,
    attempts: number,
    deadline: AbortSignal,
  ) => Promise<Fetched>;
  readonly opened?: (ports: JobPorts, job: Readonly<ClaimedIntakeJob>) => Promise<SourceOpening>;
  readonly closing?: (db: Database, job: Readonly<ClaimedIntakeJob>, how: Closing) => JobWrites;
  readonly closed?: (
    ports: JobPorts,
    job: Readonly<ClaimedIntakeJob>,
    closed: boolean,
  ) => Promise<void>;
  readonly gaveUpNote?: (job: Readonly<ClaimedIntakeJob>) => SQL<XReadNote | null>;
}

export interface ClaimingReader extends SourceReader {
  readonly takes: (address: string) => boolean;
}

export function pluginsAlwaysFirst(): Promise<boolean> {
  return Promise.resolve(true);
}
