import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { LOOK_SETTINGS, storedLook } from "../src/core/contract/look-contract.ts";
import type { SharedKey } from "../src/core/contract/look-contract.ts";
import { installBrowser, settled, startWorld } from "./look-queue-browser.ts";
import { PREVIOUS_STYLES } from "./look-queue-previous.ts";
import {
  CACHE,
  close,
  commitsOf,
  inTurn,
  open,
  opened,
  pick,
  picks,
  queueOf,
  shown,
} from "./look-queue-tabs.ts";
import { entriesFor, turns } from "./look-queue-world.ts";
import type { Tab, World } from "./look-queue-world.ts";

const VALUES = {
  theme: ["light", "dark", "sepia", "system"],
  width: ["narrow", "medium", "wide"],
  images: ["on", "off"],
} as const;
const STYLES = ["marker", "desk", "gallery", "field"] as const;
const KEYS = ["theme", "width", "images", "style"] as const;
const SEQUENCES = 400;
const STEPS = 24;

function change(world: World, roll: number): void {
  if (roll < 0.26) world.server = world.server === "current" ? "previous" : "current";
  else if (roll < 0.34) world.online = !world.online;
  else if (roll < 0.39) world.losesAnswers = world.losesAnswers === 0 ? 0.4 : 0;
  else if (roll < 0.44) world.storage = world.storage === "works" ? "full" : "works";
  else if (roll < 0.46) {
    if (world.stuck.size > 0) world.stuck.clear();
    else for (const entry of entriesFor(world.anyOf(KEYS))) world.stuck.add(entry);
  } else if (world.fails.size > 0) world.fails.clear();
  else world.fails.add(world.anyOf(KEYS));
  world.trace.push(
    `${world.server}, online ${String(world.online)}, ${world.storage}, loses ${String(world.losesAnswers)}, fails ${[...world.fails].join()}, stuck ${[...world.stuck].join()}`,
  );
}

function pickAny(world: World, tab: Tab, resets: boolean): void {
  const styles = tab.release === "current" ? STYLES : PREVIOUS_STYLES;
  if (resets) {
    pick(world, tab, { style: styles[0], width: "medium", images: "on" });
    return;
  }
  const key = world.anyOf(KEYS);
  pick(world, tab, { [key]: world.anyOf(key === "style" ? styles : VALUES[key]) });
}

async function step(world: World): Promise<void> {
  const roll = world.random();
  const [first, ...rest] = world.tabs;
  if (first === undefined || roll < 0.12) {
    if (world.tabs.length < 3) open(world, world.server);
  } else {
    const tab = world.anyOf([first, ...rest]);
    if (roll < 0.2) close(world, tab);
    else if (roll < 0.48) change(world, roll);
    else pickAny(world, tab, roll > 0.95);
  }
  if (world.random() < 0.7) await turns(Math.floor(world.random() * 6), null);
  if (world.random() < 0.25) await settled();
}

async function runSequence(world: World): Promise<void> {
  if (world.random() < 0.5) {
    world.server = "previous";
    open(world, "previous");
  }
  await inTurn(Array.from({ length: STEPS }), () => step(world));
}

function checkLastChoice(
  world: World,
  key: SharedKey,
  {
    said,
    lost,
    locks,
  }: Readonly<{ said: ReadonlySet<string>; lost: ReadonlySet<Tab>; locks: boolean }>,
): void {
  const choice = world.choices.findLast(
    (made) => made.key === key && made.tab.release === "current",
  );
  if (choice === undefined) return;
  const answered = world.answered.has(choice);
  assert.ok(
    answered || (choice.entry === null && (said.has(key) || lost.has(choice.tab))),
    `the last choice of ${key} was neither accepted nor said to be not saved`,
  );
  const last = commitsOf(world, key).at(-1);
  if (answered && locks && last?.from === "current") assert.equal(last.choice, choice);
}

async function finish(world: World, locks: boolean): Promise<void> {
  await settled();
  Object.assign(world, { online: true, losesAnswers: 0, storage: "works" });
  world.fails.clear();
  world.stuck.clear();
  await inTurn(
    world.tabs.filter(({ release }) => release === "current"),
    (tab) => picks(world, tab, { width: "wide" }),
  );
  const said = new Set(
    world.tabs.flatMap((tab) => (tab.release === "current" ? queueOf(tab).unsaved() : [])),
  );
  const lost = new Set(world.closed);
  for (const tab of world.tabs.toReversed()) close(world, tab);
  await settled();
  world.server = "current";
  const last = await opened(world);
  assert.deepEqual(
    [...world.store.keys()].filter((name) => name !== CACHE),
    [],
    "nothing waits",
  );
  const rows = storedLook(world.rows);
  for (const key of KEYS) {
    const fallback = LOOK_SETTINGS[key].default;
    assert.equal(shown(last)[key] ?? fallback, rows[key] ?? fallback, `${key} is shown as stored`);
    const sent = commitsOf(world, key).flatMap(({ choice }) =>
      choice === null ? [] : [choice.at],
    );
    const inOrder = sent.toSorted((one, other) => one - other);
    assert.deepEqual(sent, locks ? inOrder : sent, `${key} in order`);
    checkLastChoice(world, key, { said, lost, locks });
  }
}

async function checkSequence(seed: number): Promise<void> {
  const locks = seed % 10 !== 0;
  const world = startWorld(seed, locks);
  world.refusesRead = (name) => world.stuck.has(name) && world.random() < 0.5;
  try {
    await runSequence(world);
    await finish(world, locks);
  } catch (error) {
    throw new Error(`seed ${String(seed)}\n${world.trace.join("\n")}`, { cause: error });
  }
}

describe("a Look choice in generated sequences of tabs, releases and failures", () => {
  let restoreBrowser: () => void;

  before(() => {
    restoreBrowser = installBrowser();
  });

  after(() => {
    restoreBrowser();
  });

  it("is accepted by its own request when it is the last of its setting, and no older one is sent after it", async () => {
    await inTurn(
      Array.from({ length: SEQUENCES }, (_, index) => index + 1),
      checkSequence,
    );
  });
});
