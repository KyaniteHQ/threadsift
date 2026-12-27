import { placeOf } from "./elements.ts";

export interface Shift {
  readonly value: number;
  readonly what: string;
}

interface Source {
  readonly node: Node | null;
  readonly previousRect: DOMRectReadOnly;
  readonly currentRect: DOMRectReadOnly;
}

interface ShiftEntry extends PerformanceEntry {
  readonly hadRecentInput: boolean;
  readonly value: number;
  readonly sources: ReadonlyArray<Source>;
}

const isShift = (entry: PerformanceEntry): entry is ShiftEntry =>
  entry.entryType === "layout-shift";

const boxOf = ({ height, left, top, width }: DOMRectReadOnly) =>
  [left, top, width, height].map((side) => side.toFixed(0)).join(" ");

const movedBy = ({ currentRect, node, previousRect }: Source) => {
  const element = node instanceof Element ? node : (node?.parentElement ?? null);

  return `${element === null ? "a removed element" : placeOf(element)} from ${boxOf(previousRect)} to ${boxOf(currentRect)}`;
};

const found: Array<Shift> = [];

const keep = (entries: ReadonlyArray<PerformanceEntry>) => {
  found.push(
    ...entries.flatMap((entry) =>
      isShift(entry) && !entry.hadRecentInput
        ? [
            {
              value: entry.value,
              what: entry.sources.map((source) => movedBy(source)).join("; "),
            },
          ]
        : [],
    ),
  );
};

const observer = new PerformanceObserver((list) => {
  keep(list.getEntries());
});

if (!PerformanceObserver.supportedEntryTypes.includes("layout-shift")) {
  throw new Error("This browser reports no layout shift.");
}

observer.observe({ type: "layout-shift", buffered: true });

export function takeShifts(): Array<Shift> {
  keep(observer.takeRecords());

  return found.splice(0);
}
