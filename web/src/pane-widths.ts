import { z } from "zod";

import { pixelsOf } from "./css-length.ts";

export type Pane = "rail" | "list";

export type Widths = Readonly<Record<Pane, number>>;

export interface Bounds {
  readonly min: number;
  readonly max: number;
  readonly initial: number;
}

export type PaneBounds = Readonly<Record<Pane, Bounds>> & { readonly readerMin: number };

export interface Room {
  readonly width: number;
}

export interface PaneRange {
  readonly min: number;
  readonly max: number;
}

const STORAGE_KEY = "threadsift.pane-widths";

const StoredWidth = z.unknown().transform((value) => {
  const parsed = z.number().positive().safeParse(value);

  return parsed.success ? parsed.data : null;
});

const StoredSchema = z.object({ rail: StoredWidth.optional(), list: StoredWidth.optional() });

type Length = (token: string) => number | null;

function boundsOf(lengthOf: Length, pane: Pane, min: number): Bounds | null {
  const max = lengthOf(`--${pane}-max`);
  const initial = lengthOf(`--${pane}-w`);

  return max === null || initial === null ? null : { min, max, initial };
}

export function readBounds(railMin: number): PaneBounds | null {
  const style = getComputedStyle(document.documentElement);
  const lengthOf: Length = (token) => pixelsOf(style.getPropertyValue(token).trim());
  const listMin = lengthOf("--list-min");
  const rail = boundsOf(lengthOf, "rail", railMin);
  const list = listMin === null ? null : boundsOf(lengthOf, "list", listMin);
  const readerMin = lengthOf("--reader-min");

  return rail === null || list === null || readerMin === null ? null : { rail, list, readerMin };
}

export function savedWidths(bounds: PaneBounds): Widths {
  const initial = { rail: bounds.rail.initial, list: bounds.list.initial };

  try {
    const parsed = StoredSchema.safeParse(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}"));

    if (!parsed.success) return initial;

    return {
      rail: parsed.data.rail ?? initial.rail,
      list: parsed.data.list ?? initial.list,
    };
  } catch {
    return initial;
  }
}

export function saveWidths(widths: Widths): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(widths));
  } catch {}
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function rangeOf(pane: Pane, bounds: PaneBounds, room: Room, drawn: Widths): PaneRange {
  const beside = pane === "list" ? drawn.rail : drawn.list;
  const { min, max } = bounds[pane];
  const left = room.width - beside - bounds.readerMin;

  return { min, max: Math.max(min, Math.min(max, left)) };
}

export function widthOf(
  pane: Pane,
  wanted: number,
  bounds: PaneBounds,
  room: Room,
  drawn: Widths,
): number {
  const { min, max } = rangeOf(pane, bounds, room, drawn);

  return Math.round(clamp(wanted, min, max));
}

export function drawnWidths(saved: Widths, bounds: PaneBounds, room: Room): Widths {
  const rail = widthOf("rail", saved.rail, bounds, room, {
    rail: saved.rail,
    list: bounds.list.min,
  });

  return { rail, list: widthOf("list", saved.list, bounds, room, { rail, list: saved.list }) };
}

const STEP = 16;
const SHIFT_STEP = 64;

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
