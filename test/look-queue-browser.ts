import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { mock } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";

import { currentTab, enterWorld, inTab, instanceFetch, runIn, world } from "./look-queue-world.ts";
import type { World } from "./look-queue-world.ts";

class StorageChange extends Event {
  readonly key: string;
  readonly oldValue: string | null;
  readonly newValue: string | null;

  constructor(key: string, oldValue: string | null, newValue: string | null) {
    super("storage");
    this.key = key;
    this.oldValue = oldValue;
    this.newValue = newValue;
  }
}

function announce(key: string, oldValue: string | null, newValue: string | null): void {
  const writer = inTab.getStore();
  for (const tab of world.tabs) {
    if (tab !== writer && oldValue !== newValue) {
      runIn(tab, () => tab.events.dispatchEvent(new StorageChange(key, oldValue, newValue)));
    }
  }
}

function requireStorage(): void {
  if (world.storage === "denied") throw new Error("storage is denied");
}

const methods = {
  getItem(key: string): string | null {
    requireStorage();
    return world.store.get(key) ?? null;
  },
  setItem(key: string, value: string): void {
    requireStorage();
    if (world.storage === "full" && !world.store.has(key)) throw new Error("storage is full");
    const before = world.store.get(key) ?? null;
    world.store.set(key, value);
    announce(key, before, value);
  },
  removeItem(key: string): void {
    requireStorage();
    if (world.stuck.has(key)) throw new Error("storage refuses to remove this entry");
    const before = world.store.get(key) ?? null;
    world.store.delete(key);
    announce(key, before, null);
  },
};

const storage = new Proxy(methods, {
  ownKeys: () => {
    requireStorage();
    return [...world.store.keys()];
  },
  getOwnPropertyDescriptor: (_target, name) =>
    world.store.has(String(name))
      ? { enumerable: true, configurable: true, value: world.store.get(String(name)) }
      : undefined,
});

const NAMES = ["localStorage", "window", "navigator", "fetch"] as const;

export function installBrowser(): () => void {
  const before = NAMES.map(
    (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );
  Object.defineProperties(globalThis, {
    localStorage: { configurable: true, value: storage },
    window: { configurable: true, get: () => currentTab().events },
    fetch: { configurable: true, value: instanceFetch },
  });
  return () => {
    for (const [name, descriptor] of before) {
      if (descriptor === undefined) Reflect.deleteProperty(globalThis, name);
      else Object.defineProperty(globalThis, name, descriptor);
    }
  };
}

const { locks: webLocks } = navigator;

const tabLocks = {
  request: (
    name: string,
    options: Readonly<LockOptions>,
    work: () => Promise<void>,
  ): Promise<void> => webLocks.request(name, options, AsyncLocalStorage.bind(work)),
};

function setWebLocks(present: boolean): void {
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: present ? { locks: tabLocks } : {},
  });
}

export function startWorld(seed: number, locks = true): World {
  setWebLocks(locks);
  return enterWorld(seed);
}

export async function settled(calm = 0): Promise<void> {
  assert.deepEqual(world.faults, []);
  await nextTurn();
  if (calm < 12) await settled(world.busy === 0 ? calm + 1 : 0);
}

export function controlDeadlines() {
  let now = 0;
  const waiting = new Array<{ readonly at: number; readonly controller: AbortController }>();
  const { mock: control } = mock.method(AbortSignal, "timeout", (duration: number) => {
    const controller = new AbortController();
    waiting.push({ at: now + duration, controller });
    return controller.signal;
  });
  return {
    advance(duration: number): void {
      now += duration;
      for (const { at, controller } of waiting) {
        if (at <= now) controller.abort(new DOMException("deadline passed", "TimeoutError"));
      }
    },
    restore: () => {
      control.restore();
    },
  };
}
