import { z } from "zod";

import { collapsed } from "../../../src/core/contract/format.ts";
import {
  READING_PROGRESS_MAX,
  READING_PROGRESS_MIN,
} from "../../../src/core/contract/reading-progress.ts";
import type { ReadingProgress } from "../../../src/core/contract/reading-progress.ts";
import { WholeCount } from "../../../src/core/contract/whole-count.ts";
import { storedText, tab } from "../base/storage-change.ts";
import { storeInLibrary } from "../data/entered-library.ts";
import { READING_PLACES } from "../data/library-entries.ts";
import { atEnd, scrolledFraction } from "./reading-progress.ts";

export const FOLDED = ".cm-fold.folded";
const ANCHORS = ".rd-head, .rd-agent, .rd-note, .rel-entry, .md > *";
const BAR_FALLBACK_HEIGHT = 56;
const PASSAGE_LENGTH = 80;
const PLACES_MAX = 100;

const AnchorSchema = z.object({
  index: WholeCount,
  comment: z.string().optional(),
  text: z.string(),
  fraction: z.number().min(0).max(1),
  offset: z.number().nonnegative(),
});

const PairsSchema = z.array(z.tuple([WholeCount, AnchorSchema]));

const EarlierPlacesSchema = z
  .union([
    PairsSchema,
    z
      .record(z.string(), AnchorSchema)
      .transform((record) =>
        Object.entries(record).map(([id, anchor]): [number, Anchor] => [Number(id), anchor]),
      )
      .pipe(PairsSchema),
  ])
  .transform((places) => ({ database: null, places }));

const PlacesSchema = z.union([
  z.object({ database: z.string().min(1), places: PairsSchema }),
  EarlierPlacesSchema,
]);

export type Anchor = z.infer<typeof AnchorSchema>;

type Place = Readonly<z.infer<typeof PairsSchema>[number]>;

const NAVIGATED = "reader-navigated";

export function announceNavigation(from: Element): void {
  from.closest(".reader-slot")?.dispatchEvent(new Event(NAVIGATED));
}

export function watchNavigation(slot: HTMLElement, signal: AbortSignal, moved: () => void): void {
  slot.addEventListener(NAVIGATED, moved, { signal });
}

export interface PlaceOwner {
  readonly database: string;
  readonly itemId: number;
}

function placesIn(text: string, database: string): ReadonlyArray<Place> {
  try {
    const stored = PlacesSchema.parse(JSON.parse(text));

    return stored.database === null || stored.database === database ? stored.places : [];
  } catch {
    return [];
  }
}

function readPlaces(database: string): ReadonlyArray<Place> | null {
  const text = storedText(tab, READING_PLACES);

  if (text === undefined) return null;

  return text === null ? [] : placesIn(text, database);
}

function writePlaces(database: string, places: ReadonlyArray<Place>): void {
  storeInLibrary(tab, database, READING_PLACES, JSON.stringify({ database, places }));
}

export function placeOf({ database, itemId }: PlaceOwner): Anchor | null {
  return readPlaces(database)?.find(([id]) => id === itemId)?.[1] ?? null;
}

export function keepPlace({ database, itemId }: PlaceOwner, anchor: Readonly<Anchor> | null) {
  const others = readPlaces(database)?.filter(([id]) => id !== itemId);

  if (others === undefined) return;

  const kept = anchor === null ? others : [...others, [itemId, anchor] as const];

  writePlaces(database, kept.slice(-PLACES_MAX));
}

function topOf(slot: HTMLElement): number {
  const bar = slot.querySelector<HTMLElement>(".rd-bar");

  return slot.getBoundingClientRect().top + (bar?.offsetHeight ?? BAR_FALLBACK_HEIGHT);
}

function shownBottom(block: Element, box: Readonly<DOMRectReadOnly>): number | null {
  const foldBottom = block.closest(FOLDED)?.getBoundingClientRect().bottom;

  if (foldBottom === undefined) return box.bottom;

  return box.top < foldBottom ? Math.min(box.bottom, foldBottom) : null;
}

function* anchorsIn(slot: HTMLElement): Generator<readonly [Element, DOMRectReadOnly]> {
  const text = slot.querySelector(".rd-text")?.getBoundingClientRect();
  const middle = text === undefined ? null : text.left + text.width / 2;

  for (const block of slot.querySelectorAll(ANCHORS)) {
    const box = block.getBoundingClientRect();

    if (middle === null || (box.left < middle && box.right > middle)) yield [block, box];
  }
}

function passageOf(block: Element): string {
  return collapsed(block.textContent ?? "").slice(0, PASSAGE_LENGTH);
}

export function anchorAt(slot: HTMLElement): Anchor | null {
  if (slot.scrollTop === 0) return null;

  const top = topOf(slot);

  let index = 0;

  for (const [block, box] of anchorsIn(slot)) {
    const bottom = shownBottom(block, box);

    if (bottom !== null && bottom > top) {
      const above = box.top < top;

      const body = commentBodyOf(block);

      return {
        index: body === null ? index : [...body.children].indexOf(block),
        comment: body?.dataset["target"],
        text: passageOf(block),
        fraction: above && box.height > 0 ? (top - box.top) / box.height : 0,
        offset: above ? 0 : box.top - top,
      };
    }

    index += 1;
  }

  return null;
}

export function progressAt(slot: HTMLElement): ReadingProgress | null {
  const fraction = scrolledFraction(slot);

  if (fraction === 0) return null;

  if (atEnd(slot)) return READING_PROGRESS_MAX;

  return Math.min(
    READING_PROGRESS_MAX - 1,
    Math.max(READING_PROGRESS_MIN, Math.round(fraction * 100)),
  );
}

export function scrollToAnchor(slot: HTMLElement, anchor: Readonly<Anchor>): boolean {
  const blocks = [...anchorsIn(slot)].map(([block]) => block);
  const candidates =
    anchor.comment === undefined
      ? blocks
      : blocks.filter((block) => commentBodyOf(block)?.dataset["target"] === anchor.comment);
  const saved = candidates[anchor.index];

  const block =
    saved !== undefined && passageOf(saved) === anchor.text
      ? saved
      : candidates.find((each) => passageOf(each) === anchor.text);

  if (block === undefined) return false;

  const box = block.getBoundingClientRect();
  const point = box.top + anchor.fraction * box.height;
  const fold = block.closest(FOLDED)?.getBoundingClientRect();
  const target = fold !== undefined && point >= fold.bottom ? fold.top : point;
  slot.scrollTop += Math.round(target - anchor.offset - topOf(slot));

  return true;
}

function commentBodyOf(block: Element): HTMLElement | null {
  return block.closest<HTMLElement>(".cm .md");
}
