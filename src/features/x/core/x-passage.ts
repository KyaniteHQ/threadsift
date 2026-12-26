import { codePointCount, unitIndexAt } from "../../../core/contract/code-points.ts";
import type { XPostRole } from "../../../core/contract/x-post-contract.ts";
import { PART_SEPARATOR } from "../../../core/contract/x-quote-block.ts";
import { NOT_SAVED_NOTE } from "./x-author-thread.ts";
import { notSavedLine, startsQuoted } from "./x-joined-post.ts";

export interface StoredPost {
  readonly id: string;
  readonly role: XPostRole;
  readonly start: number | null;
  readonly length: number | null;
}

interface Span {
  readonly id: string;
  readonly role: XPostRole;
  readonly start: number;
  readonly end: number;
}

interface Edit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

type PassagePart =
  | { readonly kind: "stays"; readonly text: string }
  | { readonly kind: "cut"; readonly text: string; readonly put: string };

export interface PassageCut {
  readonly text: string;
  readonly parts: ReadonlyArray<PassagePart>;
  readonly removed: ReadonlyArray<string>;
  readonly kept: ReadonlyArray<{
    readonly id: string;
    readonly start: number;
    readonly length: number;
  }>;
}

function spansOf(text: string, posts: ReadonlyArray<StoredPost>): ReadonlyArray<Span> | null {
  const spans = posts.map(({ id, role, start, length }) => {
    const from = start === null ? null : unitIndexAt(text, start);
    const to = from === null || length === null ? null : unitIndexAt(text, length, from);

    return from === null || to === null ? null : { id, role, start: from, end: to };
  });

  return spans.every((span) => span !== null) ? spans : null;
}

function quotedEdit(
  text: string,
  spans: ReadonlyArray<Span>,
  gone: Readonly<ReadonlySet<string>>,
): { readonly edit: Edit | null; readonly lost: ReadonlyArray<Span> } | null {
  const quoted = spans.filter(({ role }) => role === "quoted");
  const depth = quoted.findIndex(({ id }) => gone.has(id));
  const first = quoted[depth];

  if (first === undefined) return { edit: null, lost: [] };

  return startsQuoted(text, first.start, depth)
    ? {
        edit: { start: first.start, end: first.end, text: notSavedLine(depth) },
        lost: quoted.slice(depth),
      }
    : null;
}

function followUpEdits(
  text: string,
  spans: ReadonlyArray<Span>,
  lost: ReadonlyArray<Span>,
): ReadonlyArray<Edit> | null {
  const parts = lost.filter(({ start, end }) => end > start);

  if (parts.some(({ start }) => !text.startsWith(PART_SEPARATOR, start - PART_SEPARATOR.length))) {
    return null;
  }

  const said = text.slice(Math.max(...spans.map(({ end }) => end))).endsWith(NOT_SAVED_NOTE);

  return [
    ...parts.map(({ start, end }) => ({ start: start - PART_SEPARATOR.length, end, text: "" })),
    ...(lost.length === 0 || said
      ? []
      : [
          {
            start: text.length,
            end: text.length,
            text: `${PART_SEPARATOR}${NOT_SAVED_NOTE}`,
          },
        ]),
  ];
}

function movedBy(edits: ReadonlyArray<Edit>, point: number): number {
  return edits.reduce((at, { start, end, text }) => {
    if (point <= start) return at;

    return point >= end ? at + text.length - (end - start) : at + start + text.length - point;
  }, point);
}

function partsOf(text: string, edits: ReadonlyArray<Edit>): ReadonlyArray<PassagePart> {
  const parts: Array<PassagePart> = [];
  let at = 0;

  for (const { start, end, text: put } of edits.toSorted(
    (first, second) => first.start - second.start,
  )) {
    parts.push(
      { kind: "stays", text: text.slice(at, start) },
      { kind: "cut", text: text.slice(start, end), put },
    );
    at = end;
  }

  return [...parts, { kind: "stays", text: text.slice(at) }];
}

export function passageCut(
  text: string,
  posts: ReadonlyArray<StoredPost>,
  gone: Readonly<ReadonlySet<string>>,
): PassageCut | null {
  const spans = spansOf(text, posts);

  if (spans === null) return null;

  const quoted = quotedEdit(text, spans, gone);
  const followUps = spans.filter(({ id, role }) => role === "follow-up" && gone.has(id));
  const followUpParts = followUpEdits(text, spans, followUps);

  if (quoted === null || followUpParts === null) return null;

  const edits = [...(quoted.edit === null ? [] : [quoted.edit]), ...followUpParts];
  const parts = partsOf(text, edits);
  const cut = parts.map((part) => (part.kind === "stays" ? part.text : part.put)).join("");
  const removed = new Set([...quoted.lost, ...followUps].map(({ id }) => id));

  return {
    text: cut,
    parts,
    removed: [...removed],
    kept: spans
      .filter(({ id }) => !removed.has(id))
      .map(({ id, start, end }) => {
        const from = movedBy(edits, start);

        return {
          id,
          start: codePointCount(cut, from),
          length: codePointCount(cut.slice(from, movedBy(edits, end))),
        };
      }),
  };
}
