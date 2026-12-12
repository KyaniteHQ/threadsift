import type { Rewrite } from "./restore-rewrites.ts";

type BackupScope =
  | "per-item"
  | "whole-table"
  | { readonly carriedBy: string; readonly column: string };

export type Singleton = "keep" | "reset";

export interface BackupTable {
  readonly scope: BackupScope;
  readonly columns: ReadonlyArray<string>;
  readonly leftOut: ReadonlyArray<string>;
  readonly optional?: ReadonlyArray<string>;
  readonly singleton?: Singleton;
  readonly mustBeEmpty?: true;
  readonly rewrites?: Readonly<Record<string, Rewrite>>;
  readonly rebuiltInto?: ReadonlyArray<string>;
}
