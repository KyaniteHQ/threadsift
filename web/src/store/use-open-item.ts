import { useState } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import type { Route } from "../base/routing.ts";
import { knownRow } from "./list-state.ts";
import type { ListState } from "./list-state.ts";
import { NO_READING, readingAfter } from "./reading-order.ts";
import type { Reading } from "./reading-order.ts";

export function useOpenItem(list: ListState, openId: number | null): Item | null {
  const [held, setHeld] = useState<Item | null>(null);
  const found = openId === null ? undefined : knownRow(list, openId);
  const open = found ?? (held?.id === openId ? held : null);

  if (open !== held) setHeld(open);

  return open;
}

export function useReading(list: ListState, { openId, back }: Route, query: string): Reading {
  const [held, setHeld] = useState(NO_READING);
  const reading = readingAfter(held, { openId, back, query }, list);

  if (reading !== held) setHeld(reading);

  return reading;
}
