import type { SourceText } from "./restated-lists.ts";

interface StateWrite {
  readonly path: string;
  readonly place: string;
  readonly move: string;
  readonly columns: ReadonlyArray<string>;
}

const UPDATE = /\.update\((?<table>\w+)\)\s*\.set\(\{/gu;

const ENTRY = /^\s*(?<column>\w+|\.\.\.[\w.]+)(?:\s*:\s*(?<value>[\s\S]*?))?\s*$/u;

const OPENING = new Set(["{", "(", "["]);

const CLOSING = new Set(["}", ")", "]"]);

function entriesOf(text: string, from: number): ReadonlyArray<string> {
  const entries: Array<string> = [];
  let depth = 0;
  let start = from;

  for (let at = from; at < text.length; at += 1) {
    const character = text.charAt(at);

    if (depth === 0 && (character === "," || character === "}")) {
      entries.push(text.slice(start, at));
      start = at + 1;

      if (character === "}") break;
    } else if (OPENING.has(character)) {
      depth += 1;
    } else if (CLOSING.has(character)) {
      depth -= 1;
    }
  }

  return entries.filter((entry) => entry.trim() !== "");
}

function stateWritesOf({ path, text }: SourceText): ReadonlyArray<StateWrite> {
  return [...text.matchAll(UPDATE)].flatMap((update) => {
    const entries = entriesOf(text, update.index + update[0].length).map(
      (entry) => ENTRY.exec(entry)?.groups ?? {},
    );
    const state = entries.find(({ column }) => column === "state")?.["value"];

    return state === undefined
      ? []
      : [
          {
            path,
            place: `${path}:${String(text.slice(0, update.index).split("\n").length)}`,
            move: `${update.groups?.["table"] ?? ""} to ${state}`,
            columns: entries.map(({ column = "" }) => column).toSorted(),
          },
        ];
  });
}

export function unevenStateWrites(sources: ReadonlyArray<SourceText>): ReadonlyArray<string> {
  const moves = Map.groupBy(
    sources.flatMap((source) => stateWritesOf(source)),
    ({ move }) => move,
  );

  return [...moves].flatMap(([move, writes]) =>
    writes.flatMap((write) => {
      const fuller = writes.find(
        ({ path, columns }) =>
          path !== write.path && columns.some((column) => !write.columns.includes(column)),
      );

      if (fuller === undefined) return [];

      const missing = fuller.columns.filter((column) => !write.columns.includes(column));

      return [
        `${write.place}: this write moves ${move} without ${missing.join(", ")}, which ${fuller.place} sets for the same move. Let one module make this move, and call it from both places`,
      ];
    }),
  );
}
