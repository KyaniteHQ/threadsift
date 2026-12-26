import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { z } from "zod";

export const RESULTS_FOLDER = "THREADSIFT_RESULTS_FOLDER";

export const RecordingSchema = z.object({
  instance: z.string(),
  parts: z.record(z.string(), z.array(z.string())),
});

export type Recording = z.infer<typeof RecordingSchema>;

type Run = ReadonlyMap<string, Recording["parts"]>;

type Four<Value> = readonly [Value, Value, Value, Value];

export interface Difference {
  readonly instance: string;
  readonly part: string;
  readonly before: ReadonlyArray<string>;
  readonly after: ReadonlyArray<string>;
}

const VARYING = new RegExp(
  [
    String.raw`\bv2\.[\w-]{12,}\.[\w-]+`,
    String.raw`\b1[6-9]\d{11}\b`,
    String.raw`\b20\d\d-\d\d-\d\dT[\d:.]+Z\b`,
    String.raw`\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b`,
    String.raw`threadsift-test-\w+`,
    String.raw`(?:127\.0\.0\.1|localhost):\d{4,5}`,
    String.raw`\bts[a-z]_[\w-]{20,}`,
    String.raw`\b(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{32,}={0,2}`,
  ].join("|"),
  "giu",
);

export const shapeOf = (line: string): string => line.replaceAll(VARYING, "<varies>");

const valuesOf = (line: string): ReadonlyArray<string> => line.match(VARYING) ?? [];

export function runIn(folder: string): Run {
  return new Map(
    readdirSync(folder).map((name) => {
      const text = readFileSync(join(folder, name), "utf8");
      const { instance, parts } = RecordingSchema.parse(JSON.parse(text));

      return [instance, parts];
    }),
  );
}

type Lines = ReadonlyArray<string> | undefined;

const sameShape = (one: Lines, other: Lines): boolean =>
  one === undefined || other === undefined
    ? one === other
    : one.length === other.length &&
      one.every((line, at) => line === other[at] || shapeOf(line) === shapeOf(other[at] ?? ""));

function keepsFixedValues(before: Lines, again: Lines, after: Lines): boolean {
  return (before ?? []).every((line, at) => {
    const [first, second, third] = [line, again?.[at] ?? "", after?.[at] ?? ""].map((text) =>
      valuesOf(text),
    );

    return (first ?? []).every(
      (value, place) => value !== second?.[place] || value === third?.[place],
    );
  });
}

function withFixedValues(line: string, before = "", again = ""): string {
  const [first, second] = [valuesOf(before), valuesOf(again)];
  let place = -1;

  return line.replaceAll(VARYING, (value) => {
    place += 1;

    return first[place] === second[place] ? value : "<varies>";
  });
}

type Verdict = "same" | "different" | "not judged";

function verdictOn([before, beforeAgain, after, afterAgain]: Four<Lines>): Verdict {
  if (!sameShape(before, beforeAgain)) return "not judged";

  return [after, afterAgain].every(
    (lines) => sameShape(before, lines) && keepsFixedValues(before, beforeAgain, lines),
  )
    ? "same"
    : "different";
}

export function comparison([before, beforeAgain, after, afterAgain]: Four<Run>) {
  const runs = [before, beforeAgain, after, afterAgain];
  const names = new Set(runs.flatMap((run) => [...run.keys()]));
  const missing: Array<string> = [];
  const notJudged: Array<string> = [];
  const differences: Array<Difference> = [];
  let same = 0;

  for (const instance of [...names].toSorted()) {
    if (!runs.every((run) => run.has(instance))) {
      missing.push(instance);
      continue;
    }

    const parts = new Set(runs.flatMap((run) => Object.keys(run.get(instance) ?? {})));

    for (const part of parts) {
      const linesIn = (run: Run): Lines => run.get(instance)?.[part];
      const lines = [
        linesIn(before),
        linesIn(beforeAgain),
        linesIn(after),
        linesIn(afterAgain),
      ] as const;
      const verdict = verdictOn(lines);

      if (verdict === "same") same += 1;
      else if (verdict === "not judged") notJudged.push(`${instance} | ${part}`);
      else {
        const [old, oldAgain, first, second] = lines;
        const changed = verdictOn([old, oldAgain, first, first]) === "different" ? first : second;

        const shown = (all: Lines) =>
          (all ?? []).map((line, at) => withFixedValues(line, old?.[at], oldAgain?.[at]));

        differences.push({ instance, part, before: shown(old), after: shown(changed) });
      }
    }
  }

  return { compared: names.size - missing.length, same, missing, notJudged, differences };
}
