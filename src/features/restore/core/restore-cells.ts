import { z } from "zod";

import { isItemFile, itemFileOf } from "../../../core/contract/file-keys.ts";
import { ExactSchema, HighlightContextSchema } from "../../../core/contract/highlight-contract.ts";
import {
  ArticleWordsSchema,
  DigestFailureSchema,
  ReadingProgressSchema,
} from "../../../core/contract/item-wire.ts";
import { RESTORE_ID_LIMIT } from "../../../core/contract/restore-contract.ts";
import * as schema from "../../../core/kernel/schema.ts";

function isJson(text: string): boolean {
  try {
    JSON.parse(text);

    return true;
  } catch {
    return false;
  }
}

export const restorableFileOf = (key: string) => itemFileOf(key, RESTORE_ID_LIMIT);

export const isRestorableFile = (key: string, kind: ItemFileKind, itemId: string) =>
  isItemFile(key, kind, itemId, RESTORE_ID_LIMIT);

type ItemFileKind = Parameters<typeof isItemFile>[1];

const Names = z.array(z.string()).optional();

function valueOf(
  { name, columnType, primary }: Readonly<{ name: string; columnType: string; primary: boolean }>,
  values: readonly string[],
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

const CELL_OVERRIDES: ReadonlyMap<string, z.ZodType> = new Map<string, z.ZodType>([
  [`items.${schema.items.articleWords.name}`, ArticleWordsSchema],
  [`items.${schema.items.digestFailure.name}`, DigestFailureSchema],
  [`items.${schema.items.readingProgress.name}`, ReadingProgressSchema],
  [`highlights.${schema.highlights.exact.name}`, ExactSchema],
  [`highlights.${schema.highlights.prefix.name}`, HighlightContextSchema],
  [`highlights.${schema.highlights.suffix.name}`, HighlightContextSchema],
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
