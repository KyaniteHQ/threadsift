import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { setImmediate as nextTurn } from "node:timers/promises";

import { z } from "zod";

import { LookValuesSchema, storedLook } from "../src/core/contract/look-contract.ts";
import { PreviousLook, previousStored } from "./look-queue-previous.ts";

export type Release = "previous" | "current";

export interface Tab {
  readonly id: number;
  readonly release: Release;
  readonly controller: AbortController;
  readonly events: EventTarget;
}

export interface Choice {
  readonly at: number;
  readonly tab: Tab;
  readonly key: string;
  readonly value: string;
  readonly entry: string | null;
}

interface Commit {
  readonly from: Release;
  readonly key: string;
  readonly value: string;
  readonly choice: Choice | null;
}

export const ENTRY_PREFIX = "threadsift.look-pending.";

const CONTRACTS = {
  previous: { Values: PreviousLook, stored: previousStored },
  current: { Values: LookValuesSchema, stored: storedLook },
};

export interface World {
  readonly tabs: Array<Tab>;
  readonly closed: Set<Tab>;
  readonly store: Map<string, string>;
  readonly rows: Map<string, string>;
  readonly choices: Array<Choice>;
  readonly commits: Array<Commit>;
  readonly answered: Set<Choice>;
  readonly fails: Set<string>;
  readonly hangs: Set<string>;
  readonly stuck: Set<string>;
  readonly trace: Array<string>;
  readonly faults: Array<string>;
  readonly random: () => number;
  readonly anyOf: <Value>(list: readonly [Value, ...Array<Value>]) => Value;
  server: Release;
  online: boolean;
  losesAnswers: number;
  storage: "works" | "full" | "denied";
  refusesRead: (name: string) => boolean;
  busy: number;
}

function newWorld(seed: number): World {
  let state = seed;

  function random(): number {
    state += 0x6d_2b_79_f5;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  }

  return {
    tabs: [],
    closed: new Set(),
    store: new Map(),
    rows: new Map(),
    choices: [],
    commits: [],
    answered: new Set(),
    fails: new Set(),
    hangs: new Set(),
    stuck: new Set(),
    trace: [],
    faults: [],
    random,
    anyOf: (list) => list[Math.floor(random() * list.length)] ?? list[0],
    server: "current",
    online: true,
    losesAnswers: 0,
    storage: "works",
    refusesRead: () => false,
    busy: 0,
  };
}

export const inTab = new AsyncLocalStorage<Tab>();
export let world = newWorld(1);

export function enterWorld(seed: number): World {
  world = newWorld(seed);
  return world;
}

export function runIn<Value>(tab: Tab, act: () => Value): Value {
  return inTab.run(tab, act);
}

export function currentTab(): Tab {
  const tab = inTab.getStore();
  assert.ok(tab !== undefined, "browser code runs inside a tab");
  return tab;
}

function operationOrder(one: string, other: string): number {
  const [time = "", random = ""] = one.slice(one.lastIndexOf(".") + 1).split("-");
  const [otherTime = "", otherRandom = ""] = other.slice(other.lastIndexOf(".") + 1).split("-");
  if (time !== otherTime) return Number(time) - Number(otherTime);
  return random < otherRandom ? -1 : 1;
}

export function entriesFor(key: string): Array<string> {
  return [...world.store.keys()]
    .filter((name) => name.startsWith(`${ENTRY_PREFIX}${key}.`))
    .toSorted((one, other) => operationOrder(one, other));
}

const SentValues = z.record(z.string(), z.string());
type Sent = Readonly<z.infer<typeof SentValues>>;
const SentBody = z
  .string()
  .default("{}")
  .transform((text) => SentValues.parse(JSON.parse(text)));

function choiceSent(key: string, value: string): Choice | null {
  const tab = currentTab();
  const entry = entriesFor(key).at(-1);
  const choice = world.choices.findLast(
    (made) =>
      made.key === key &&
      made.value === value &&
      (made.entry === entry || (made.entry === null && made.tab === tab)),
  );
  if (choice === undefined) world.faults.push(`${key} ${value} was sent and is no choice to send`);
  return choice ?? null;
}

function write(values: Sent, choice: Choice | null, initialize: boolean): boolean {
  const { release } = currentTab();
  const accepted = CONTRACTS[world.server].Values.safeParse(values);
  world.trace.push(
    `${initialize ? "initialize" : "patch"} ${JSON.stringify(values)} ${String(accepted.success)}`,
  );
  if (!accepted.success) return false;
  for (const [key, value] of Object.entries(values)) {
    if (!initialize || !world.rows.has(key)) {
      world.rows.set(key, value);
      world.commits.push({ from: release, key, value, choice });
    }
  }
  return true;
}

export async function turns(count: number, signal: AbortSignal | null): Promise<void> {
  if (count <= 0) return;
  await nextTurn();
  signal?.throwIfAborted();
  await turns(count - 1, signal);
}

async function untilReleased(key: string, signal: AbortSignal | null): Promise<void> {
  if (!world.hangs.has(key)) return;
  await turns(1, signal);
  await untilReleased(key, signal);
}

async function answer(act: () => Response, signal: AbortSignal | null): Promise<Response> {
  world.busy += 1;
  try {
    await turns(Math.floor(world.random() * 4), signal);
    if (!world.online) throw new TypeError("offline");
    const response = act();
    if (world.random() < world.losesAnswers) throw new TypeError("the answer was lost");
    await turns(1, signal);
    return response;
  } finally {
    world.busy -= 1;
  }
}

export async function instanceFetch(
  path: string,
  { method, body, signal = null }: Readonly<RequestInit>,
): Promise<Response> {
  const values = SentBody.parse(body ?? undefined);
  const [key = ""] = Object.keys(values);
  const read = () => Response.json(CONTRACTS[world.server].stored(world.rows));
  if (method === "GET") {
    const response = await answer(read, signal);
    await untilReleased("read", signal);
    return response;
  }

  const patched = method === "PATCH" && currentTab().release === "current";
  const choice = patched ? choiceSent(key, values[key] ?? "") : null;
  await untilReleased(key, signal);
  if (world.fails.has(key)) {
    await turns(1, signal);
    return new Response(null, { status: 503 });
  }
  const response = await answer(() => {
    const written = write(values, choice, path.endsWith("/initialize"));
    if (!written) return new Response(null, { status: 400 });
    return method === "PATCH" ? new Response(null, { status: 204 }) : read();
  }, signal);
  if (choice !== null && response.ok) world.answered.add(choice);
  return response;
}
