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

const Names = z.array(z.string()).optional();

function valueOf(
  { name, columnType, primary }: Readonly<{ name: string; columnType: string; primary: boolean }>,
  values: ReadonlyArray<string>,
): z.ZodType {
  switch (columnType) {
    case "SQLiteInteger":
      return primary ? z.number().int().max(RESTORE_ID_LIMIT) : z.number().int();
    case "SQLiteBoolean":
      return z.union([z.literal(0), z.literal(1)]);
    case "SQLiteTextJson":
      return z.string().refine((text) => isJson(text));
    case "SQLiteText":
      return values.length === 0 ? z.string() : z.string().refine((text) => values.includes(text));
    default:
      throw new Error(`Column ${name} has the type ${columnType}, which a restore does not read`);
  }
}

export function cellOf(
  column: Readonly<{
    name: string;
    columnType: string;
    primary: boolean;
    notNull: boolean;
    enumValues: unknown;
  }>,
  declared: z.ZodType | undefined,
) {
  const cell = declared ?? valueOf(column, Names.parse(column.enumValues) ?? []);

  return column.notNull ? cell : cell.nullable();
}
