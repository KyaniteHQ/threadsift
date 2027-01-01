import type { Tidying } from "../../../src/core/contract/tidying-contract.ts";
import { plural } from "../base/plural.ts";

export const NOT_CONFIRMED = "Couldn’t confirm whether the change was undone.";

export const TIDIED_CHANGES = { show: "Show changes", hide: "Hide changes" } as const;

const UNDONE = "Undone.";
const ONE_KEPT = "1 item had changed since and stays as it is.";
const MANY_KEPT = "{count} items had changed since and stay as they are.";

function countOf(count: number, one: string, many: string): ReadonlyArray<string> {
  return count === 0 ? [] : [plural(count, one, many)];
}

const namesIn = (steps: ReadonlyArray<Readonly<{ from: ReadonlyArray<string> }>>) =>
  steps.flatMap(({ from }) => from).length;

export function tidiedText({ caller, items, topics, moves, tags }: Tidying): string {
  if (caller !== null) return `${caller} changed ${plural(items, "1 item", "{count} items")}.`;

  const joined = namesIn(tags.filter(({ to }) => to !== null));
  const dropped = namesIn(tags.filter(({ to }) => to === null));
  const steps = [
    ...countOf(namesIn(topics), "1 topic renamed or joined", "{count} topics renamed or joined"),
    ...countOf(moves.length, "1 group moved", "{count} groups moved"),
    ...countOf(joined, "1 tag renamed or joined", "{count} tags renamed or joined"),
    ...countOf(dropped, "1 tag dropped", "{count} tags dropped"),
  ];

  return `${plural(items, "Tidied 1 item", "Tidied {count} items")}: ${steps.join(", ")}.`;
}

function joinedNames<To extends string | null>(
  steps: ReadonlyArray<Readonly<{ from: ReadonlyArray<string>; to: To }>>,
) {
  return [...Map.groupBy(steps, ({ to }) => to)].map(([to, same]) => ({
    from: same.flatMap(({ from }) => from),
    to,
  }));
}

const renamed = (from: ReadonlyArray<string>, to: string) => `${from.join(", ")} → ${to}`;

interface Changes {
  readonly title: string;
  readonly lines: ReadonlyArray<string>;
}

export function changesOf({ topics, moves, tags }: Tidying): ReadonlyArray<Changes> {
  return [
    {
      title: "Topics",
      lines: [
        ...joinedNames(topics).map(({ from, to }) => renamed(from, to)),
        ...[...Map.groupBy(moves, ({ topic }) => topic)].map(([topic, same]) =>
          plural(
            same.reduce((sum, { items }) => sum + items, 0),
            "1 item moved to {topic}",
            "{count} items moved to {topic}",
            { topic },
          ),
        ),
      ],
    },
    {
      title: "Tags",
      lines: joinedNames(tags).map(({ from, to }) =>
        to === null
          ? `${from.length === 1 ? "Tag" : "Tags"} dropped: ${from.join(", ")}`
          : renamed(from, to),
      ),
    },
  ].filter(({ lines }) => lines.length > 0);
}

export function undoneText(kept: number): string {
  return [UNDONE, ...countOf(kept, ONE_KEPT, MANY_KEPT)].join(" ");
}
