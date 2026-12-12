import { z } from "zod";

import { ExactSchema, HighlightContextSchema } from "../../../core/contract/highlight-contract.ts";
import {
  ArticleWordsSchema,
  DigestFailureSchema,
  ReadingProgressSchema,
} from "../../../core/contract/item-wire.ts";
import { RESTORE_ID_LIMIT } from "../../../core/contract/restore-contract.ts";
import { ResurfacedOnSchema } from "../../../core/contract/today-contract.ts";
import { highlights, items } from "../../../core/kernel/schema.ts";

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

const ReadToEndSchema = z.union([z.literal(0), z.literal(1), z.null()]);

const CELL_OVERRIDES: ReadonlyMap<string, z.ZodType> = new Map<string, z.ZodType>([
  [`items.${items.articleWords.name}`, ArticleWordsSchema],
  [`items.${items.digestFailure.name}`, DigestFailureSchema],
  [`items.${items.readingProgress.name}`, ReadingProgressSchema],
  [`items.${items.readToEnd.name}`, ReadToEndSchema],
  [`items.${items.resurfacedOn.name}`, ResurfacedOnSchema],
  [`highlights.${highlights.exact.name}`, ExactSchema],
  [`highlights.${highlights.prefix.name}`, HighlightContextSchema],
  [`highlights.${highlights.suffix.name}`, HighlightContextSchema],
]);

export function cellOf(
  table: string,
  column: Readonly<{
    name: string;
    columnType: string;
    primary: boolean;
    notNull: boolean;
    enumValues: unknown;
  }>,
) {
  const cell =
    CELL_OVERRIDES.get(`${table}.${column.name}`) ??
    valueOf(column, Names.parse(column.enumValues) ?? []);

  return column.notNull ? cell : cell.nullable();
}
