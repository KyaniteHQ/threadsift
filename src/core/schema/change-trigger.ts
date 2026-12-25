export type RowAlias = "OLD" | "NEW";

export interface ChangeTrigger {
  readonly name: string;
  readonly table: string;
  readonly sql: string;
}
