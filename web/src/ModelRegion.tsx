import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { z } from "zod";

import { AI_TEXT } from "./ai-text.ts";
import { useDatabase } from "./database-context.ts";
import { MODEL_LAYOUTS, readEntry, writeEntry } from "./database-storage.ts";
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

function Reserve({
  help,
  filter,
  rows,
  line,
}: Readonly<{
  help: string | undefined;
  filter?: boolean;
  rows?: number | undefined;
  line?: boolean;
}>) {
  const style =
    rows === undefined
      ? undefined
      : { blockSize: `calc(var(--row-h) * ${String(rows)} + 2 * var(--hw))` };
  return (
    <div className="model-reserve fld" aria-hidden="true">
      <span className="label">{AI_TEXT.model}</span>
      {help === undefined ? null : <p className="fld-help">{help}</p>}
      {filter === true ? (
        <div className="fld">
          <span className="label">{AI_TEXT.modelFilter}</span>
          <div className="field" />
          <span className="fld-help model-match-count" />
        </div>
      ) : null}
      <div className="mc-list" style={style} />
      {line === true ? <p className="fld-err" /> : null}
    </div>
  );
}

function ReserveHeight({ height }: Readonly<{ height: number }>) {
  return (
    <div className="model-reserve fld" aria-hidden="true">
      <div className="model-height" style={{ blockSize: height }} />
      <p className="fld-err" />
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
    rows: modelNode.querySelectorAll(".mc-row").length,
    filter: modelNode.querySelector('input[type="search"]') !== null,
    effort: effortNode?.querySelector(".mc-list")
      ? "list"
      : effortNode?.firstElementChild
        ? "text"
        : "none",
    effortRows: effortNode?.querySelectorAll(".mc-row").length ?? 0,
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
  const settled = view.kind === "listed" || view.kind === "unlisted";
  const persist = settled && !(view.kind === "unlisted" && view.reason === "refused");
  useLayoutEffect(() => {
    const modelNode = modelBox.current;
    const effortNode = hasEffort ? effortBox.current : null;
    if (!modelNode) throw new Error("Missing mounted Model control");
    const measure = () => {
      const currentWidth = modelNode.getBoundingClientRect().width;
      setWidth(currentWidth);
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
  }, [database, target, savedTarget, persist, hasEffort]);

  return { modelBox, effortBox, remembered, width, settled };
}

interface RegionProps {
  savedTarget: string | null;
  target: string | null;
  view: ListView;
  model: ReactNode;
  effort: ReactNode;
  offersEffort: boolean;
  hasTarget: boolean;
  modelHelp: string | undefined;
  effortHelp: string | undefined;
}

export function ModelRegion(props: Readonly<RegionProps>) {
  const { model, effort, offersEffort, hasTarget, modelHelp, effortHelp } = props;
  const hasEffort = effort !== undefined && effort !== null;
  const { modelBox, effortBox, remembered, width, settled } = useRegionLayout(props, hasEffort);
  const exact = remembered?.width === width;
  const withLine = remembered?.withMessageLine === true || remembered?.rows === 0;
  const reserve = hasTarget && (remembered === undefined || !settled);
  const reserveEffort = offersEffort && reserve && remembered?.effort !== "none";
  const modelMin =
    reserve && exact && withLine ? { minBlockSize: remembered.modelHeight } : undefined;
  const legacyHeight = reserve && exact && !withLine ? remembered.modelHeight : undefined;
  const effortMin = reserveEffort && exact ? { minBlockSize: remembered.effortHeight } : undefined;
  return (
    <div className="model-field">
      <div className="model-slot" style={modelMin}>
        {legacyHeight === undefined ? null : <ReserveHeight height={legacyHeight} />}
        {reserve && !exact ? (
          <Reserve
            help={modelHelp}
            filter={remembered?.filter ?? true}
            rows={remembered?.rows}
            line
          />
        ) : null}
        <div className="model-controls" ref={modelBox}>
          {model}
        </div>
      </div>
      {hasEffort || reserveEffort ? (
        <div className="model-slot" style={effortMin}>
          {reserveEffort && !exact ? (
            <Reserve help={effortHelp} rows={remembered?.effortRows} />
          ) : null}
          <div className="model-controls" ref={effortBox}>
            {effort}
          </div>
        </div>
      ) : null}
    </div>
  );
}
