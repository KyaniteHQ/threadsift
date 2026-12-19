import { codePointCount, unitIndexAt } from "../../../core/contract/code-points.ts";
import { BLOCK_BREAK, projectText } from "../../../core/contract/text-projection.ts";
import type { HighlightRow } from "../../../core/kernel/schema.ts";
import type { PassageCut } from "./x-passage.ts";

type Held = ReadonlyArray<Readonly<HighlightRow>>;

interface Projected {
  readonly text: string;
  readonly length: number;
}

interface Split {
  readonly before: Projected;
  readonly after: Projected;
  readonly gone: ReadonlyArray<Readonly<{ from: number; to: number }>>;
  readonly staying: ReadonlyArray<Readonly<{ from: number; shift: number }>>;
}

const NOTHING: Projected = { text: "", length: 0 };

function extended(projected: Projected, blocks: string): Projected {
  if (blocks === "") return projected;

  const lead = projected.text === "" ? "" : BLOCK_BREAK;

  return {
    text: `${projected.text}${lead}${blocks}`,
    length: projected.length + lead.length + codePointCount(blocks),
  };
}

function splitOf(parts: PassageCut["parts"]): Split {
  const gone: Array<Split["gone"][number]> = [];
  const staying: Array<Split["staying"][number]> = [];
  let [before, after] = [NOTHING, NOTHING];

  for (const part of parts) {
    const was = projectText(part.text);
    const put = part.kind === "stays" ? was : projectText(part.put);

    before = extended(before, was);
    after = extended(after, put);

    const from = before.length - codePointCount(was);

    if (was !== "" && part.kind === "cut") gone.push({ from, to: before.length });

    if (was !== "" && part.kind === "stays") {
      staying.push({ from, shift: after.length - codePointCount(put) - from });
    }
  }

  return { before, after, gone, staying };
}

function movedStart({ gone, staying }: Readonly<Split>, start: number, length: number) {
  if (gone.some(({ from, to }) => start < to && start + length > from)) return null;

  const part = staying.findLast(({ from }) => from <= start + BLOCK_BREAK.length);

  return part === undefined ? null : start + part.shift;
}

function holdsAt(text: string, exact: string, start: number): boolean {
  const from = start < 0 ? null : unitIndexAt(text, start);

  return from !== null && text.startsWith(exact, from);
}

export function heldOutside(
  cut: Readonly<PassageCut>,
  held: Held,
): { readonly kept: Held; readonly projection: string } | null {
  const split = splitOf(cut.parts);
  const projection = projectText(cut.text);
  const before = projectText(cut.parts.map(({ text }) => text).join(""));

  if (split.before.text !== before || split.after.text !== projection) return null;

  return {
    kept: held.flatMap((row) => {
      if (row.start === null) {
        return row.status !== "ambiguous" || projection.includes(row.exact) ? [row] : [];
      }

      const start = movedStart(split, row.start, codePointCount(row.exact));

      return start !== null && holdsAt(projection, row.exact, start) ? [{ ...row, start }] : [];
    }),
    projection,
  };
}
