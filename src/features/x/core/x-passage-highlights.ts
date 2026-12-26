import { codePointCount, unitIndexAt } from "../../../core/contract/code-points.ts";
import {
  BLOCK_BREAK,
  projectSources,
  projectText,
} from "../../../core/contract/text-projection.ts";
import type { SourceRange } from "../../../core/contract/text-projection.ts";
import type { HighlightRow } from "../../../core/schema/schema.ts";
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

interface Stretch {
  readonly before: number;
  readonly after: number;
  readonly length: number;
}

function stretchesOf(parts: PassageCut["parts"]) {
  const stays: Array<Stretch> = [];
  const cuts: Array<SourceRange> = [];
  let [before, after] = [0, 0];

  for (const part of parts) {
    const { length } = part.text;

    if (part.kind === "stays") stays.push({ before, after, length });
    else cuts.push({ start: before, end: before + length });

    before += length;
    after += part.kind === "stays" ? length : part.put.length;
  }

  return { stays, cuts };
}

function rangeBefore(
  stays: ReadonlyArray<Stretch>,
  { start, end }: Readonly<SourceRange>,
): SourceRange | null {
  const held = stays.find(({ after, length }) => start >= after && end <= after + length);

  return held === undefined
    ? null
    : { start: start - held.after + held.before, end: end - held.after + held.before };
}

function placesOf(ranges: ReadonlyArray<SourceRange | null>): ReadonlyArray<string | null> {
  const seen = new Map<string, number>();

  return ranges.map((range) => {
    if (range === null) return null;

    const node = `${String(range.start)}-${String(range.end)}`;
    const index = seen.get(node) ?? 0;

    seen.set(node, index + 1);

    return `${node}:${String(index)}`;
  });
}

function heldBySource(cut: Readonly<PassageCut>, held: Held, whole: string): Held {
  const { stays, cuts } = stretchesOf(cut.parts);
  const { sources } = projectSources(whole);
  const after = projectSources(cut.text);
  const places = placesOf(sources);
  const moved = new Map(
    placesOf(after.sources.map((range) => (range === null ? null : rangeBefore(stays, range)))).map(
      (place, at) => [place, at],
    ),
  );

  return held.flatMap((row) => {
    if (row.start === null) return [];

    const { start } = row;
    const ranges = sources.slice(start, start + codePointCount(row.exact));
    const inCut = ranges.some(
      (range) =>
        range !== null && cuts.some((gone) => range.start < gone.end && range.end > gone.start),
    );
    const first = ranges.findIndex((range) => range !== null);

    if (inCut || first === -1) return [];

    const at = moved.get(places[start + first] ?? null);
    const next = at === undefined ? null : at - first;

    return [{ ...row, start: next !== null && holdsAt(after.text, row.exact, next) ? next : null }];
  });
}

export function heldOutside(
  cut: Readonly<PassageCut>,
  held: Held,
): { readonly kept: Held; readonly projection: string } {
  const split = splitOf(cut.parts);
  const projection = projectText(cut.text);
  const whole = cut.parts.map(({ text }) => text).join("");

  if (split.before.text !== projectText(whole) || split.after.text !== projection) {
    return { kept: heldBySource(cut, held, whole), projection };
  }

  return {
    kept: held.flatMap((row) => {
      if (row.start === null) return [];

      const start = movedStart(split, row.start, codePointCount(row.exact));

      return start !== null && holdsAt(projection, row.exact, start) ? [{ ...row, start }] : [];
    }),
    projection,
  };
}
