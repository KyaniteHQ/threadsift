import { sequence } from "../sample-instance/sequence.ts";
import type { Control, Reach } from "./page/moves.ts";
import {
  arrivalFaults,
  dressAndSettle,
  FLOORS,
  openPlainly,
  partFaults,
  requestFaults,
  settle,
  smallFieldFaults,
  TOUCH_FLOORS,
} from "./walk-visit.ts";
import type { Finding, Seen, Visit } from "./walk-visit.ts";

const SHORT_WINDOW = 420;
const WAITING_MS = 500;
const DEEPEST = 3;

export interface Assigned {
  readonly controls: ReadonlyArray<Control>;
  readonly known: ReadonlySet<string>;
}

interface Step {
  readonly control: Control;
  readonly way: ReadonlyArray<Control>;
}

interface Playing extends Visit {
  readonly found: Array<Finding>;
  readonly add: (rule: string, all: ReadonlyArray<string>) => void;
  readonly address: string;
  readonly tried: Set<string>;
}

async function addMoves(
  { add, page }: Playing,
  { chooses, name, submits }: Control,
): Promise<void> {
  if (chooses || submits) return;

  const all = await page.evaluate(() => window.screenCheck.moved());

  add(
    "press-moves",
    all.map((what) => `${what} after a press on ${name}`),
  );
}

async function aim(playing: Playing, control: Control, reach: Reach = "row") {
  const spot = await playing.page.evaluate(([key, area]) => window.screenCheck.aimAt(key, area), [
    control.key,
    reach,
  ] as const);

  if (spot !== null && spot.under !== null) {
    playing.add("covered", [`${control.name} lies under ${spot.under}`]);

    return null;
  }

  return spot;
}

const keepsOwnLook = ({ looks, network }: Playing) => network.refused.has(looks.savePath);

async function inspect(playing: Playing, { name }: Control): Promise<void> {
  const { add, isPhone, page, size } = playing;
  await page.evaluate(dressAndSettle);

  const hasLayer = await page.evaluate(() => window.screenCheck.markLayer());
  const outside = async (where: string) => {
    const faults = await page.evaluate(() => window.screenCheck.layerFaults());

    add(
      "overlay-outside",
      faults.map(({ what }) => `${what}${where} after a press on ${name}`),
    );
  };
  const { cutText, sideways } = await page.evaluate(
    (floors) => window.screenCheck.measure(floors),
    FLOORS,
  );
  const faults = await page.evaluate(
    ([isGrown, names]) => [
      ...window.screenCheck.boxFaults(),
      ...window.screenCheck.controlFaults(),
      ...(isGrown ? window.screenCheck.grownData(names) : []),
      ...window.screenCheck.bigTextSpills(),
    ],
    [
      hasLayer || (await page.evaluate(() => window.screenCheck.hasNewControls())),
      playing.looks.seededNames,
    ] as const,
  );

  add("sideways", sideways);
  add("cut-text", cutText);
  for (const { rule, what } of faults.concat(await smallFieldFaults(playing))) add(rule, [what]);

  const hasNewParts = hasLayer || (await page.evaluate(() => window.screenCheck.hasNewControls()));

  if (hasNewParts && !keepsOwnLook(playing)) {
    playing.found.push(...(await partFaults(playing)));
  }

  if (!hasLayer) return;

  await outside("");

  if (isPhone) {
    const { smallTargets } = await page.evaluate(
      (floors) => window.screenCheck.measureLayer(floors),
      TOUCH_FLOORS,
    );

    add("small-target", smallTargets);
  }

  await page.setViewportSize({ width: size.width, height: SHORT_WINDOW });
  await settle(playing);
  await outside(` in a window ${String(SHORT_WINDOW)}px high`);
  await page.setViewportSize(size);
  await settle(playing);
}

async function press(playing: Playing, control: Control): Promise<void> {
  const { network, page } = playing;
  const spot = await aim(playing, control);

  if (spot === null) return;

  const refuse = network.holdRefusals();

  await page.mouse.click(spot.x, spot.y);
  await page.evaluate((limit) => window.screenCheck.calm(2, limit), WAITING_MS);
  await addMoves(playing, control);
  refuse();
  await settle(playing);
  await addMoves(playing, control);

  if (await page.evaluate(() => window.screenCheck.hasChanged())) await inspect(playing, control);
}

async function reset(playing: Playing): Promise<void> {
  const { address, page } = playing;

  if (page.url() === address) {
    await page.keyboard.press("Escape");
    await settle(playing);
  }

  const isAsBefore =
    page.url() === address &&
    !keepsOwnLook(playing) &&
    !(await page.evaluate(() => window.screenCheck.layerIsOpen()));

  if (!isAsBefore) {
    await openPlainly(playing);
  }
}

const isThere = ({ page }: Playing, { key }: Control) =>
  page.evaluate((wanted) => window.screenCheck.isThere(wanted), key);

async function fill(playing: Playing, { key }: Control): Promise<void> {
  await playing.page.evaluate((wanted) => window.screenCheck.fillForm(wanted), key);
  await settle(playing);
}

async function pressOnly(playing: Playing, control: Control): Promise<void> {
  if (control.submits) await fill(playing, control);

  const spot = await aim(playing, control);

  if (spot === null) return;

  await playing.page.mouse.click(spot.x, spot.y);
  await playing.page.mouse.move(0, 0);
  await settle(playing);
  await playing.page.evaluate(dressAndSettle);
  await playing.page.evaluate(() => window.screenCheck.markLayer());
}

const isFree = ({ page }: Playing, { key }: Control) =>
  page.evaluate((wanted) => window.screenCheck.isFree(wanted), key);

async function walkTo(playing: Playing, { control, way }: Step): Promise<boolean> {
  await sequence([...way], async (step) => {
    if (await isThere(playing, step)) await pressOnly(playing, step);
  });

  return isFree(playing, control);
}

async function bringBack(playing: Playing, step: Step): Promise<boolean> {
  await playing.page.mouse.move(0, 0);

  if (await isFree(playing, step.control)) return true;

  if (step.way.length > 0) {
    await reset(playing);

    if (await walkTo(playing, step)) return true;
  }

  const isBack = async () =>
    (await walkTo(playing, step)) || (await isThere(playing, step.control));

  await openPlainly(playing);

  if (await isBack()) return true;

  await playing.page.evaluate(() => window.screenCheck.latestPart());

  if (await isBack()) return true;

  const [opener] = step.way.toReversed();

  playing.add("lost-control", [
    `${step.control.name} was there ${opener === undefined ? "on the first load" : `after a press on ${opener.name}`} and is gone on another`,
  ]);

  return false;
}

async function pressFilled(playing: Playing, step: Step): Promise<void> {
  if (!(await bringBack(playing, step))) return;

  await fill(playing, step.control);
  await press(playing, step.control);
  await tryRevealed(playing, step);
  await reset(playing);
}

async function submitFilled(playing: Playing, step: Step): Promise<void> {
  const { network } = playing;

  await pressFilled(playing, step);

  if (!network.hasRefusedKey || network.givesKeys) return;

  network.givesKeys = true;
  await pressFilled(playing, step);
  network.givesKeys = false;
}

async function typeInto(playing: Playing, step: Step): Promise<void> {
  const { add, page } = playing;
  const { control } = step;

  await openPlainly(playing);

  const spot = (await bringBack(playing, step)) ? await aim(playing, control, "form") : null;

  if (spot === null) return;

  await page.mouse.click(spot.x, spot.y);
  await settle(playing);
  await aim(playing, control, "form");
  await page.keyboard.press("ControlOrMeta+A");

  const all = new Map<string, string>();
  const letters = await page.evaluate((key) => window.screenCheck.lettersFor(key), control.key);

  await sequence([...letters], async (letter) => {
    await page.keyboard.insertText(letter);
    await page.evaluate(() => window.screenCheck.calm(2, 200));

    if (!(await page.evaluate((wanted) => window.screenCheck.hasTyped(wanted), letter))) {
      add("lost-typing", [`${control.name} does not take what is typed into it`]);
    }

    for (const what of await page.evaluate(() => window.screenCheck.moved())) {
      const [place = "", by = ""] = what.split(" moved ");

      all.set(place, all.get(place) ?? by);
    }
  });
  add(
    "typing-moves",
    [...all].map(([place, by]) => `${place} moved ${by} while typing into ${control.name}`),
  );
}

async function tryRevealed(playing: Playing, { control, way }: Step): Promise<void> {
  if (way.length >= DEEPEST) return;

  const revealed = await playing.page.evaluate(() => window.screenCheck.revealedControls());

  await sequence([...revealed], (next) =>
    tryOut(playing, { control: next, way: [...way, control] }),
  );
}

async function tryOut(playing: Playing, step: Step): Promise<void> {
  const { tried } = playing;
  const { control, way } = step;

  if (tried.has(control.key)) return;

  tried.add(control.key);

  if (control.kind === "type") {
    await typeInto(playing, step);

    return;
  }

  if (!(await bringBack(playing, step))) return;

  await press(playing, control);

  const leavesFloat = await playing.page.evaluate(() => window.screenCheck.hasNewFloat());

  await tryRevealed(playing, step);

  if (way.length === 0 || control.submits || leavesFloat) await reset(playing);

  if (control.submits) await submitFilled(playing, step);
}

export async function play(visit: Visit, { controls, known }: Assigned): Promise<Seen> {
  const { at, page } = visit;

  await openPlainly(visit);

  const found = await arrivalFaults(visit);
  const playing: Playing = {
    ...visit,
    found,
    address: page.url(),
    tried: new Set(known),
    add: (rule, all) => {
      found.push(...all.map((what) => ({ rule, at, what })));
    },
  };

  for (const { key } of controls) playing.tried.delete(key);

  await sequence([...controls], (control) => tryOut(playing, { control, way: [] }));

  return { controls: [], findings: found.concat(requestFaults(visit)) };
}
