import assert from "node:assert/strict";

import { knownLook } from "../src/core/contract/look-contract.ts";
import type { LookValues, SharedKey } from "../src/core/contract/look-contract.ts";
import { openLookQueue } from "../web/src/look-queue.ts";
import type { LookQueue } from "../web/src/look-queue.ts";
import { cacheChoices, knownCache, readCache } from "../web/src/look-storage.ts";
import { settled } from "./look-queue-browser.ts";
import { openPreviousQueue, previousKnown } from "./look-queue-previous.ts";
import { entriesFor, runIn } from "./look-queue-world.ts";
import type { Release, Tab, World } from "./look-queue-world.ts";

export const CACHE = "threadsift.settings";

export type Picked = Readonly<Partial<Record<SharedKey, string>>>;

const queues = new WeakMap<Tab, LookQueue>();
const previous = new WeakMap<Tab, (values: Picked) => void>();

export function queueOf(tab: Tab): LookQueue {
  const queue = queues.get(tab);
  assert.ok(queue !== undefined, "the tab runs the current release");
  return queue;
}

export function open(world: World, release: Release = "current"): Tab {
  const tab: Tab = {
    id: world.tabs.length + world.closed.size + 1,
    release,
    controller: new AbortController(),
    events: new EventTarget(),
  };
  const { signal } = tab.controller;
  const adopt = (values: Readonly<Record<string, string>>): void => {
    world.trace.push(`${String(tab.id)} adopts ${JSON.stringify(values)}`);
    cacheChoices(values);
  };
  world.tabs.push(tab);
  world.trace.push(`open ${release} ${String(tab.id)}`);
  runIn(tab, () => {
    if (release === "current") {
      queues.set(tab, openLookQueue({ adopt, changed: () => {}, signal }));
      return;
    }
    const save = openPreviousQueue("library", adopt, signal);
    previous.set(tab, (values) => {
      save(previousKnown(values));
      cacheChoices(values);
    });
  });
  return tab;
}

export function close(world: World, tab: Tab): void {
  world.trace.push(`close ${String(tab.id)}`);
  world.tabs.splice(world.tabs.indexOf(tab), 1);
  world.closed.add(tab);
  tab.controller.abort();
}

export const cached = (): LookValues => knownCache(readCache());

export const shown = (tab: Tab): LookValues =>
  runIn(tab, () => ({ ...cached(), ...queueOf(tab).choices() }));

export function pick(world: World, tab: Tab, values: Picked): void {
  world.trace.push(`pick ${String(tab.id)} ${JSON.stringify(values)}`);
  const known = new Set(world.store.keys());
  const made = Object.entries(values).map(([key, value]) => ({ tab, key, value }));
  if (tab.release === "previous") {
    world.choices.push(
      ...made.map((choice) => ({ ...choice, at: world.choices.length, entry: null })),
    );
    runIn(tab, () => previous.get(tab)?.(values));
    return;
  }
  runIn(tab, () => {
    queueOf(tab).pick(knownLook(values));
    cacheChoices(values);
  });
  for (const choice of made) {
    const entry = entriesFor(choice.key).at(-1) ?? "";
    world.choices.push({
      ...choice,
      at: world.choices.length,
      entry: entry === "" || known.has(entry) ? null : entry,
    });
    assert.equal(
      new Map(Object.entries(shown(tab))).get(choice.key),
      choice.value,
      "a pick shows at once",
    );
  }
}

export const commitsOf = (world: World, key: string) =>
  world.commits.filter((commit) => commit.key === key);

export const valuesSent = (world: World, key: string) =>
  commitsOf(world, key).map(({ value }) => value);

export async function opened(world: World, release: Release = "current"): Promise<Tab> {
  const tab = open(world, release);
  await settled();
  return tab;
}

export async function picks(world: World, tab: Tab, values: Picked): Promise<void> {
  pick(world, tab, values);
  await settled();
}

export async function inTurn<Value>(
  values: ReadonlyArray<Value>,
  act: (value: Value) => Promise<void>,
): Promise<void> {
  await values.reduce(async (previousAct, value) => {
    await previousAct;
    await act(value);
  }, Promise.resolve());
}
