import { readRepository, readText } from "./doc-lines.ts";

const TEXTS = /(?:\.md|(?:^|[/-])text\.ts)$/u;
const WORD = /[\p{L}\p{N}_’'-]+/gu;
const LONGEST = 8;
const LETTERS = /\p{L}{2}/u;
const CODE = /`[^`]*`/gu;
const FENCE = /^\s*(?:`{3,}|~{3,})(?<language>\w*)/u;

interface Word {
  readonly start: number;
  readonly end: number;
}

function wordsOf(line: string): ReadonlyArray<Word> {
  return Array.from(line.matchAll(WORD), ({ 0: text, index }) => ({
    start: index,
    end: index + text.length,
  }));
}

function repeatAt(line: string, words: ReadonlyArray<Word>, from: number): string | null {
  for (let size = LONGEST; size >= 1; size--) {
    const first = words[from];
    const last = words[from + size - 1];
    const next = words[from + size];
    const end = words[from + 2 * size - 1];

    if (first === undefined || last === undefined || next === undefined || end === undefined) {
      continue;
    }

    const once = line.slice(first.start, last.end);
    const again = line.slice(next.start, end.end);
    const between = line.slice(last.end, next.start);
    const runsOn = /^\s+$/u.test(between) || (size > 1 && between === ".");

    if (runsOn && LETTERS.test(once) && once === again) {
      return line.slice(first.start, end.end);
    }
  }

  return null;
}

function proseLines(text: string): ReadonlyArray<string> {
  let fence: string | null = null;

  return text.split("\n").map((line) => {
    const mark = FENCE.exec(line)?.groups?.["language"];

    if (mark !== undefined) {
      fence = fence === null ? mark : null;

      return "";
    }

    if (fence !== null && fence !== "text") return "";

    return line.replaceAll(CODE, (code) => "|".repeat(code.length));
  });
}

function repeatsIn(path: string): Array<string> {
  return proseLines(readText(path)).flatMap((line, at) => {
    const words = wordsOf(line);
    const found = words.map((_, from) => repeatAt(line, words, from)).find((each) => each !== null);

    return found === undefined ? [] : [`${path}:${String(at + 1)}: "${found}"`];
  });
}

const paths = [...readRepository().tracked].filter((path) => TEXTS.test(path)).toSorted();
const repeats = paths.flatMap((path) => repeatsIn(path));

if (repeats.length > 0) {
  process.stderr.write(
    `${repeats.join("\n")}\nThe same words stand twice in a row, which is what a replacement leaves behind when it matched too little. Read the sentence and remove the copy.\n`,
  );
  process.exit(1);
}
