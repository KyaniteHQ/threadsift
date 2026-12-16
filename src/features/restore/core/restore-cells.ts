import { z } from "zod";

import { ExactSchema, HighlightContextSchema } from "../../../core/contract/highlight-contract.ts";
import {
  ArticleWordsSchema,
  DigestFailureSchema,
  NameListSchema,
  ReadingProgressSchema,
} from "../../../core/contract/item-wire.ts";
import {
  OPEN_WORK_FIELD,
  OpenOperationsSchema,
  PENDING_DIGEST_FIELD,
  PENDING_PAGE_ADDRESS_FIELD,
  PENDING_PAGE_FIELD,
} from "../../../core/contract/open-work.ts";
import { RESTORE_ID_LIMIT } from "../../../core/contract/restore-contract.ts";
import { ResurfacedOnSchema } from "../../../core/contract/today-contract.ts";
import { capturesItem, isStoredPage, takesPage } from "../../../core/kernel/captured-page.ts";
import { isReadableDigest, readStoredDigest } from "../../../core/kernel/digest-stored.ts";
import { githubRepos, highlights, items } from "../../../core/kernel/schema.ts";
import type { Row } from "./restore-lines.ts";

function isJson(text: string): boolean {
  try {
    JSON.parse(text);

    return true;
  } catch {
    return false;
  }
}

const Names = z.array(z.string()).optional();

function isNameList(text: string): boolean {
  try {
    return NameListSchema.safeParse(JSON.parse(text)).success;
  } catch {
    return false;
  }
}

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
  [`github_repos.${githubRepos.topics.name}`, z.string().refine((text) => isNameList(text))],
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

const OPTIONAL_CELLS: ReadonlyMap<string, z.ZodType> = new Map<string, z.ZodType>([
  [`items.${OPEN_WORK_FIELD}`, OpenOperationsSchema],
  [
    `items.${PENDING_DIGEST_FIELD}`,
    z.string().refine((stored) => isReadableDigest(readStoredDigest(stored))),
  ],
  [`items.${PENDING_PAGE_FIELD}`, z.string().refine((stored) => isStoredPage(stored))],
  [`items.${PENDING_PAGE_ADDRESS_FIELD}`, z.string().refine((address) => takesPage(address))],
]);

export function optionalCellOf(table: string, name: string): z.ZodType {
  const cell = OPTIONAL_CELLS.get(`${table}.${name}`);

  if (cell === undefined) throw new Error(`${table}.${name} is no optional field of a restore`);

  return cell;
}

export function isAbsent(cell: unknown): cell is null | undefined {
  return cell === undefined || cell === null;
}

export function validPage(row: Readonly<Row>): boolean {
  const address = z.string().safeParse(row[PENDING_PAGE_ADDRESS_FIELD]);
  const key = z.string().safeParse(row["normalized_url"]);
  const original = z.string().safeParse(row["original_url"]);

  if (!address.success || !key.success || !original.success) {
    return isAbsent(row[PENDING_PAGE_FIELD]) && isAbsent(row[PENDING_PAGE_ADDRESS_FIELD]);
  }

  return !isAbsent(row[PENDING_PAGE_FIELD]) && capturesItem(address.data, key.data, original.data);
}
