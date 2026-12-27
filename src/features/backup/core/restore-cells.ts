import { z } from "zod";

import { RESTORE_ID_LIMIT } from "../../../core/contract/restore-contract.ts";

function isJson(text: string): boolean {
  try {
    JSON.parse(text);

    return true;
  } catch {
    return false;
  }
}

export type CellRule = (cell: unknown) => boolean;

export function ruleOf(schema: z.ZodType): CellRule {
  return (cell) => schema.safeParse(cell).success;
}

function isWhole(cell: unknown): cell is number {
  return Number.isSafeInteger(cell);
}

const Names = z.array(z.string()).optional();

interface Column {
  readonly name: string;
  readonly columnType: string;
  readonly primary: boolean;
  readonly notNull: boolean;
  readonly enumValues: unknown;
}

function valueOf(
  { name, columnType, primary }: Readonly<Pick<Column, "name" | "columnType" | "primary">>,
  values: ReadonlyArray<string>,
): CellRule {
  switch (columnType) {
    case "SQLiteInteger":
      return primary ? (cell) => isWhole(cell) && cell >= 1 && cell <= RESTORE_ID_LIMIT : isWhole;
    case "SQLiteBoolean":
      return (cell) => cell === 0 || cell === 1;
    case "SQLiteTextJson":
      return (cell) => typeof cell === "string" && isJson(cell);
    case "SQLiteText":
      return values.length === 0
        ? (cell) => typeof cell === "string"
        : (cell) => typeof cell === "string" && values.includes(cell);
    default:
      throw new Error(`Column ${name} has the type ${columnType}, which a restore does not read`);
  }
}

export function cellOf(column: Readonly<Column>, declared: z.ZodType | undefined): CellRule {
  const holds =
    declared === undefined
      ? valueOf(column, Names.parse(column.enumValues) ?? [])
      : ruleOf(declared);

  return column.notNull ? holds : (cell) => cell === null || holds(cell);
}
