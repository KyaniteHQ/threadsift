import { z } from "zod";

import { parsedJson } from "../../../core/kernel/parsed-json.ts";

const NEWLINE = 0x0a;

const TEXT = new TextDecoder("utf-8", { fatal: true });

export type Row = z.infer<z.ZodReadonly<z.ZodRecord<z.ZodString, z.ZodUnknown>>>;

const PROTOTYPE = "__proto__";

function isRecord(value: unknown): boolean {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function withoutPrototype(row: Row): Row {
  return Object.hasOwn(row, PROTOTYPE)
    ? Object.fromEntries(Object.entries(row).filter(([name]) => name !== PROTOTYPE))
    : row;
}

export const RowSchema = z.custom<Row>(isRecord).transform(withoutPrototype);

export interface Lines {
  readonly lines: ReadonlyArray<Uint8Array>;
  readonly consumed: number;
}

export function completeLines(
  window: Uint8Array,
  { final, limit, bytes }: Readonly<{ final: boolean; limit: number; bytes: number }>,
): Lines {
  const lines: Array<Uint8Array> = [];
  let from = 0;

  while (lines.length < limit && from < window.length) {
    const end = window.indexOf(NEWLINE, from);

    if (end === -1 && !final) break;

    const to = end === -1 ? window.length : end;

    if (lines.length > 0 && to + 1 > bytes) break;

    lines.push(window.subarray(from, to));
    from = to + 1;
  }

  return { lines, consumed: Math.min(from, window.length) };
}

function decodedText(bytes: Uint8Array): string | null {
  try {
    return TEXT.decode(bytes);
  } catch {
    return null;
  }
}

export function parsedJsonBytes<Schema extends z.ZodType>(
  schema: Schema,
  bytes: Uint8Array,
): z.output<Schema> | null {
  const text = decodedText(bytes);

  return text === null ? null : parsedJson(schema, text);
}

export function parsedRow(line: Uint8Array): Row | null {
  return parsedJsonBytes(RowSchema, line);
}

export function rowsOf(lines: ReadonlyArray<Uint8Array>): ReadonlyArray<Row> {
  return lines.map((line) => {
    const row = parsedRow(line);

    if (row === null) throw new Error("A record line is no longer a record");

    return row;
  });
}
