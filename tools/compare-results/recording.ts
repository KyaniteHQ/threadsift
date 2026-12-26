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

export interface Difference {
  readonly instance: string;
  readonly part: string;
  readonly removed: ReadonlyArray<string>;
  readonly added: ReadonlyArray<string>;
}

export function runIn(folder: string): Run {
  return new Map(
    readdirSync(folder).map((name) => {
      const text = readFileSync(join(folder, name), "utf8");
      const { instance, parts } = RecordingSchema.parse(JSON.parse(text));

      return [instance, parts];
    }),
  );
}

const without = (lines: ReadonlyArray<string>, others: ReadonlyArray<string>) => {
  const left = [...others];

  return lines.filter((line) => {
    const at = left.indexOf(line);

    if (at !== -1) left.splice(at, 1);

    return at === -1;
  });
};

export function comparison(before: readonly [Run, Run], after: readonly [Run, Run]) {
  const runs = [...before, ...after];
  const names = new Set(runs.flatMap((run) => [...run.keys()]));
  const missing: Array<string> = [];
  const unstable: Array<string> = [];
  const differences: Array<Difference> = [];
  let same = 0;

  for (const instance of [...names].toSorted()) {
    const recorded = runs.flatMap((run) => {
      const parts = run.get(instance);

      return parts === undefined ? [] : [parts];
    });

    if (recorded.length < runs.length) {
      missing.push(instance);
      continue;
    }

    for (const part of new Set(recorded.flatMap((parts) => Object.keys(parts)))) {
      const [first = [], second = [], third = [], fourth = []] = recorded.map(
        (parts) => parts[part] ?? [],
      );
      const [old, oldAgain, changed, changedAgain] = [first, second, third, fourth].map((lines) =>
        JSON.stringify(lines),
      );

      if (old === oldAgain && old === changed && old === changedAgain) same += 1;
      else if (old === oldAgain && changed === changedAgain) {
        differences.push({
          instance,
          part,
          removed: without(first, third),
          added: without(third, first),
        });
      } else unstable.push(`${instance} | ${part}`);
    }
  }

  return { compared: names.size - missing.length, same, missing, unstable, differences };
}
