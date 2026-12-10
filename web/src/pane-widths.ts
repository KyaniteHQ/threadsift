import { z } from "zod";

import { pixelsOf } from "./css-length.ts";
import { changeStorage } from "./storage-change.ts";

export type Pane = "rail" | "list";

export type Widths = Readonly<Record<Pane, number>>;

export type Saved = Readonly<Record<Pane, number | null>>;

export interface Bounds {
  readonly min: number;
  readonly max: number;
  readonly initial: number;
}

export type PaneBounds = Readonly<Record<Pane, Bounds>> & { readonly readerMin: number };

export interface PaneRange {
  readonly min: number;
  readonly max: number;
}

export interface Tokens {
  readonly railMax: number;
  readonly railInitial: number;
  readonly listMin: number;
  readonly listMax: number;
  readonly listInitial: number;
  readonly readerMin: number;
}

export const PANE_WIDTHS_KEY = "threadsift.pane-widths";

const STEP = 16;
const SHIFT_STEP = 64;

export function readTokens(): Tokens | null {
  const style = getComputedStyle(document.documentElement);
  const lengthOf = (token: string): number | null => pixelsOf(style.getPropertyValue(token).trim());
  const railMax = lengthOf("--rail-max");
  const railInitial = lengthOf("--rail-w");
  const listMin = lengthOf("--list-min");
  const listMax = lengthOf("--list-max");
  const listInitial = lengthOf("--list-w");
  const readerMin = lengthOf("--reader-min");

  if (
    railMax === null ||
    railInitial === null ||
    listMin === null ||
    listMax === null ||
    listInitial === null ||
    readerMin === null
  ) {
    return null;
  }

  return { railMax, railInitial, listMin, listMax, listInitial, readerMin };
}

export function boundsOf(tokens: Tokens, railFloor: number): PaneBounds {
  return {
    rail: {
      min: railFloor,
      max: Math.max(railFloor, tokens.railMax),
      initial: tokens.railInitial,
    },
    list: { min: tokens.listMin, max: tokens.listMax, initial: tokens.listInitial },
    readerMin: tokens.readerMin,
  };
}

const StoredSchema = z.object({ rail: z.unknown().optional(), list: z.unknown().optional() });

function storedObject(): z.infer<typeof StoredSchema> {
  try {
    const parsed = StoredSchema.safeParse(
      JSON.parse(localStorage.getItem(PANE_WIDTHS_KEY) ?? "{}"),
    );

    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

const storedWidth = (max: number) => z.number().positive().max(max).nullable().catch(null);

export function readSaved(tokens: Tokens): Saved {
  const stored = storedObject();

  return {
    rail: storedWidth(tokens.railMax).parse(stored.rail),
    list: storedWidth(tokens.listMax).parse(stored.list),
  };
}

export function writeSaved(pane: Pane, width: number | null): void {
  const next = Object.fromEntries(
    Object.entries({ ...storedObject(), [pane]: width }).filter(
      ([, value]) => z.number().safeParse(value).success,
    ),
  );

  changeStorage(() => {
    if (Object.keys(next).length === 0) {
      localStorage.removeItem(PANE_WIDTHS_KEY);
    } else {
      localStorage.setItem(PANE_WIDTHS_KEY, JSON.stringify(next));
    }
  });
}

function clamp(value: number, { min, max }: PaneRange): number {
  return Math.round(Math.min(Math.max(value, min), max));
}

export function rangeOf(pane: Pane, bounds: PaneBounds, room: number, rail: number): PaneRange {
  const beside = pane === "rail" ? bounds.list.min : rail;
  const { min, max } = bounds[pane];

  return { min, max: Math.max(min, Math.min(max, room - beside - bounds.readerMin)) };
}

export function widthOf(
  pane: Pane,
  wanted: number,
  bounds: PaneBounds,
  room: number,
  rail: number,
): number {
  return clamp(wanted, rangeOf(pane, bounds, room, rail));
}

export function drawnWidths(saved: Saved, bounds: PaneBounds, room: number): Widths {
  const rail = widthOf("rail", saved.rail ?? bounds.rail.initial, bounds, room, 0);
  const list = widthOf("list", saved.list ?? bounds.list.initial, bounds, room, rail);

  return { rail, list };
}

export function keyedWidth(
  { key, shiftKey }: Readonly<Pick<KeyboardEvent, "key" | "shiftKey">>,
  now: number,
  range: PaneRange,
): number | null {
  const step = shiftKey ? SHIFT_STEP : STEP;

  switch (key) {
    case "ArrowLeft":
      return now - step;
    case "ArrowRight":
      return now + step;
    case "Home":
      return range.min;
    case "End":
      return range.max;
    default:
      return null;
  }
}
