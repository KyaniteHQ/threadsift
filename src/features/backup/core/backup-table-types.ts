import type { SQL } from "drizzle-orm";
import type { z } from "zod";

import type { OpenWorkField } from "../../../core/contract/open-work.ts";
import type { Rewrite } from "./restore-rewrites.ts";
import type { RowRule } from "./restore-rules.ts";

type BackupScope =
  | "per-item"
  | "whole-table"
  | { readonly carriedBy: string; readonly column: string };

export type Singleton = "keep" | "reset";

export interface BackupTable {
  readonly scope: BackupScope;
  readonly columns: ReadonlyArray<string>;
  readonly leftOut: ReadonlyArray<string>;
  readonly optional?: ReadonlyArray<OpenWorkField>;
  readonly singleton?: Singleton;
  readonly mustBeEmpty?: true | SQL;
  readonly rewrites?: Readonly<Record<string, Rewrite>>;
  readonly cells?: Readonly<Record<string, z.ZodType>>;
  readonly rule?: RowRule;
  readonly perItemMax?: number;
  readonly orderedPerItem?: true;
  readonly rebuiltInto?: ReadonlyArray<string>;
}
