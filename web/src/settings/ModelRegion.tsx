import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { z } from "zod";

import { useDatabase } from "../data/database-context.ts";
import { MODEL_LAYOUTS, readEntry, writeEntry } from "../data/library-entries.ts";
import { NamedPart, SETTING_ERROR } from "../kit/SettingParts.tsx";
import { AI_TEXT } from "./ai-text.ts";
import type { ListView } from "./use-model-list.ts";

const MAX_MODEL_LAYOUT_TARGETS = 12;

const Size = z.number().nonnegative();
const LayoutSchema = z.object({
  withMessageLine: z.literal(true).optional(),
  rows: Size.int(),
  filter: z.boolean(),
  effort: z.enum(["none", "text", "list"]),
  effortRows: Size.int(),
  modelHeight: Size,
  effortHeight: Size,
  width: Size,
});
type Layout = z.infer<typeof LayoutSchema>;

function stored(database: string): Record<string, Layout> {
  const text = readEntry(MODEL_LAYOUTS, database, 0);
  try {
    const entries = z.record(z.string(), z.unknown()).parse(JSON.parse(text ?? "{}"));
    return Object.fromEntries(
      Object.entries(entries).flatMap(([target, entry]) => {
        const layout = LayoutSchema.safeParse(entry);
        return layout.success ? [[target, layout.data]] : [];
      }),
    );
  } catch {
    return {};
  }
}

const HIDDEN = "fld pointer-events-none invisible";

function Reserve({
  name,
  filter = false,
  rows,
}: Readonly<{ name: string; filter?: boolean; rows?: number | undefined }>) {
  return (
    <div className={HIDDEN} aria-hidden="true">
      <NamedPart name={name}>{name}</NamedPart>
      {filter ? <div className="min-h-target" /> : null}
      <div
        style={{
          blockSize:
            rows === undefined
              ? "var(--model-list-max)"
              : `min(var(--target) * ${String(rows)}, var(--model-list-max))`,
        }}
      />
      <p className={SETTING_ERROR} />
    </div>
  );
}

function ReserveHeight({ height }: Readonly<{ height: number }>) {
  return (
    <div className={HIDDEN} aria-hidden="true">
      <div style={{ blockSize: height }} />
      <p className={SETTING_ERROR} />
    </div>
  );
}

function sameLayout(saved: Layout | undefined, layout: Layout): boolean {
  return (
    saved?.width === layout.width &&
    saved.withMessageLine === layout.withMessageLine &&
    saved.modelHeight === layout.modelHeight &&
    saved.effortHeight === layout.effortHeight &&
    saved.rows === layout.rows &&
    saved.filter === layout.filter &&
    saved.effort === layout.effort &&
    saved.effortRows === layout.effortRows
  );
}

function remember(
  database: string,
  target: string,
  savedTarget: string | null,
  width: number,
  modelNode: HTMLElement,
  effortNode: HTMLElement | null,
) {
  if ((modelNode.querySelector<HTMLInputElement>('input[type="search"]')?.value ?? "") !== "") {
    return;
  }
  const layout: Layout = {
    withMessageLine: true,
    width,
    modelHeight: modelNode.getBoundingClientRect().height,
    effortHeight: effortNode?.getBoundingClientRect().height ?? 0,
    rows: modelNode.querySelectorAll("[data-choice]").length,
    filter: modelNode.querySelector('input[type="search"]') !== null,
    effort: effortNode?.querySelector("[data-choices]")
      ? "list"
      : effortNode?.firstElementChild
        ? "text"
        : "none",
    effortRows: effortNode?.querySelectorAll("[data-choice]").length ?? 0,
  };
  const layouts = new Map(Object.entries(stored(database)));
  if (layouts.size <= MAX_MODEL_LAYOUT_TARGETS && sameLayout(layouts.get(target), layout)) {
    return;
  }
  layouts.delete(target);
  layouts.set(target, layout);
  for (const id of layouts.keys()) {
    if (layouts.size <= MAX_MODEL_LAYOUT_TARGETS) break;
    if (id !== savedTarget) layouts.delete(id);
  }
  writeEntry(MODEL_LAYOUTS, database, 0, JSON.stringify(Object.fromEntries(layouts)));
}

function useRegionLayout({ target, savedTarget, view }: Readonly<RegionProps>, hasEffort: boolean) {
  const database = useDatabase();
  const [remembered] = useState(() => (target === null ? undefined : stored(database)[target]));
  const modelBox = useRef<HTMLDivElement>(null);
  const effortBox = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [settledHeight, setSettledHeight] = useState(0);
  const settled = view.kind === "listed" || view.kind === "unlisted";
  const typing = view.kind === "idle";
  const persist = settled && !(view.kind === "unlisted" && view.reason === "refused");
  useLayoutEffect(() => {
    const modelNode = modelBox.current;
    const effortNode = hasEffort ? effortBox.current : null;
    if (!modelNode) throw new Error("Missing mounted Model control");
    const measure = () => {
      const currentWidth = modelNode.getBoundingClientRect().width;
      if (currentWidth === 0) return;
      setWidth(currentWidth);
      if (settled) setSettledHeight(modelNode.getBoundingClientRect().height);
      if (!persist || target === null) return;
      remember(database, target, savedTarget, currentWidth, modelNode, effortNode);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(modelNode);
    if (effortNode) observer.observe(effortNode);
    return () => {
      observer.disconnect();
    };
  }, [database, target, savedTarget, settled, persist, hasEffort]);

  return { modelBox, effortBox, remembered, width, settled, typing, settledHeight };
}

interface RegionProps {
  savedTarget: string | null;
  target: string | null;
  view: ListView;
  model: ReactNode;
  effort: ReactNode;
  offersEffort: boolean;
  hasTarget: boolean;
  knownRows: number | undefined;
}

export function ModelRegion(props: Readonly<RegionProps>) {
  const { model, effort, offersEffort, hasTarget, knownRows } = props;
  const hasEffort = effort !== undefined && effort !== null;
  const { modelBox, effortBox, remembered, width, settled, typing, settledHeight } =
    useRegionLayout(props, hasEffort);
  const exact = remembered?.width === width;
  const withLine = remembered?.withMessageLine === true || remembered?.rows === 0;
  const reserve = hasTarget && !typing && (remembered === undefined || !settled);
  const reserveEffort = offersEffort && reserve && remembered?.effort !== "none";
  const height = reserve && exact && withLine ? remembered.modelHeight : settledHeight;
  const modelMin = typing || (reserve && exact && withLine) ? { minBlockSize: height } : undefined;
  const legacyHeight = reserve && exact && !withLine ? remembered.modelHeight : undefined;
  const effortMin = reserveEffort && exact ? { minBlockSize: remembered.effortHeight } : undefined;
  return (
    <div className="grid content-start gap-s2">
      <div className="grid items-start *:[grid-area:1/1]" data-slot="model" style={modelMin}>
        {legacyHeight === undefined ? null : <ReserveHeight height={legacyHeight} />}
        {reserve && !exact ? (
          <Reserve
            name={AI_TEXT.model}
            filter={remembered?.filter ?? knownRows === undefined}
            rows={remembered?.rows ?? knownRows}
          />
        ) : null}
        <div className="grid content-start gap-s2" ref={modelBox}>
          {model}
        </div>
      </div>
      {hasEffort || reserveEffort ? (
        <div className="grid items-start *:[grid-area:1/1]" data-slot="effort" style={effortMin}>
          {reserveEffort && !exact ? <Reserve name={AI_TEXT.effort} rows={1} /> : null}
          <div className="grid content-start gap-s2" ref={effortBox}>
            {effort}
          </div>
        </div>
      ) : null}
    </div>
  );
}
