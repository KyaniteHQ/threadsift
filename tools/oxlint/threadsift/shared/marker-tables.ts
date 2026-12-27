import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { REPOSITORY_ROOT } from "./bindings.ts";

const TABLES_ROOT = join(REPOSITORY_ROOT, "src/core/schema");

const TABLE = /^export const (\w+) = sqliteTable\(\s*"(\w+)",\s*\{\n([\s\S]*?)\n {0,2}\}/u;

const MARKER_COLUMNS = 2;

function markerTables(): ReadonlyArray<string> {
  if (!existsSync(TABLES_ROOT)) return [];

  const declared = readdirSync(TABLES_ROOT)
    .filter((file) => file.endsWith(".ts"))
    .flatMap((file) => readFileSync(join(TABLES_ROOT, file), "utf8").split(/^(?=export const )/mu));

  return declared.flatMap((text) => {
    const [, constant, name, columns = ""] = TABLE.exec(text) ?? [];
    const count = columns.match(/^\s+\w+: (?:blob|integer|real|text)\(/gmu)?.length ?? 0;

    return constant !== undefined && name !== undefined && count === MARKER_COLUMNS
      ? [constant, name]
      : [];
  });
}

const found = markerTables();

export const STATE_TABLE =
  found.length === 0 ? String.raw`\w+` : String.raw`(?!(?:${found.join("|")})\b)\w+`;
