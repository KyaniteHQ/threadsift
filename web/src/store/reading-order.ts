import { libraryBack } from "../base/address.ts";
import { queryOf } from "../base/filters.ts";
import { drawnRows, readFor } from "./list-state.ts";
import type { ListState, Ready } from "./list-state.ts";

interface Order {
  readonly ids: ReadonlyArray<number>;
  readonly query: string;
  readonly loadedAt: number;
  readonly next: string | null;
}

export interface Reading {
  readonly back: string | null;
  readonly start: number | null;
  readonly decided: boolean;
  readonly order: Order | null;
}

export const NO_READING: Reading = { back: null, start: null, decided: false, order: null };

export interface OpenAt {
  readonly openId: number | null;
  readonly back: string | null;
  readonly query: string;
}

export interface Steps {
  readonly previous: number | null;
  readonly next: number | null;
}

export const NO_STEPS: Steps = { previous: null, next: null };

function orderOf(list: Ready): Order {
  const { filters, loadedAt, next } = list;

  return { ids: drawnRows(list).map(({ id }) => id), query: queryOf(filters), loadedAt, next };
}

function isFurtherPage(order: Order, list: Ready): boolean {
  return readFor(list, order.query) && list.loadedAt === order.loadedAt && list.next !== order.next;
}

function grown(order: Order, list: Ready): Order {
  const { loadedAt, next } = list;

  if (order.loadedAt === loadedAt && order.next === next) return order;

  const held = new Set(order.ids);
  const added = isFurtherPage(order, list)
    ? drawnRows(list).flatMap(({ id }) => (held.has(id) ? [] : [id]))
    : [];

  return { ...order, ids: [...order.ids, ...added], loadedAt, next };
}

function started({ openId, back }: OpenAt): Reading {
  return { back, start: openId, decided: libraryBack(back) === null, order: null };
}

export function readingAfter(was: Reading, at: OpenAt, list: ListState): Reading {
  const { openId, back, query } = at;

  if (openId === null) return NO_READING;

  const reading = was.start !== null && was.back === back ? was : started(at);

  if (list.status !== "ready") return reading;

  if (!reading.decided) {
    if (!readFor(list, query)) return reading;

    const holds = drawnRows(list).some(({ id }) => id === reading.start);

    return { ...reading, decided: true, order: holds ? orderOf(list) : null };
  }

  if (reading.order === null) return reading;

  const order = grown(reading.order, list);

  return order === reading.order ? reading : { ...reading, order };
}

function stepsAlong(ids: ReadonlyArray<number>, { known }: ListState, from: number): Steps {
  const at = ids.indexOf(from);

  if (at < 0) return NO_STEPS;

  const readable = (id: number): boolean => known.some((item) => item.id === id);

  return {
    previous: ids.slice(0, at).findLast((id) => readable(id)) ?? null,
    next: ids.slice(at + 1).find((id) => readable(id)) ?? null,
  };
}

export function stepsOf({ order }: Reading, list: ListState, openId: number): Steps {
  return stepsAlong(order?.ids ?? [], list, openId);
}

export function survivorOf({ order }: Reading, list: ListState, id: number): number | null {
  const rows = list.status === "ready" ? drawnRows(list).map((item) => item.id) : [];
  const { next, previous } = stepsAlong(order?.ids ?? rows, list, id);

  return next ?? previous;
}
