export type RowAlias = "OLD" | "NEW";

export type RowEvent = "insert" | "update" | "delete";

export interface ChangeTrigger {
  readonly name: string;
  readonly table: string;
  readonly sql: string;
}
