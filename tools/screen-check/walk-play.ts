import { sequence } from "../sample-instance/sequence.ts";
import type { Control, Reach } from "./page/moves.ts";
import { FLOORS, openPlainly, settle } from "./walk-visit.ts";
import type { Finding, Visit } from "./walk-visit.ts";

const SHORT_WINDOW = 420;
const TYPED = Array.from("https://a.example/b");

export interface Assigned {
  readonly press: ReadonlyArray<Control>;
  readonly type: ReadonlyArray<Control>;
}

interface Playing extends Visit {
  readonly add: (rule: string, all: ReadonlyArray<string>) => void;
  readonly tried: Set<string>;
}

const reachOf = ({ chooses, submits }: Control): Reach =>
  submits ? "form" : chooses ? "group" : "row";

const ruleOf = ({ chooses, submits }: Control) =>
  submits ? "refusal-moves" : chooses ? "choice-moves" : "press-moves";

async function movesOf({ page }: Playing, { name }: Control): Promise<ReadonlyArray<string>> {
  const all = await page.evaluate(() => window.screenCheck.moved());

  return all.map((what) => `${what} after a press on ${name}`);
}

async function aim(playing: Playing, control: Control, reach = reachOf(control)) {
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

async function chooseEach(playing: Playing, control: Control, options: ReadonlyArray<number>) {
  const { page } = playing;
  const choose = (option: number) =>
    page.evaluate((index) => window.screenCheck.chooseOption(index), option);
  const settled = async () => {
    await page.evaluate(() => document.fonts.ready.then(() => null));
    await settle(playing);
  };
  const before = await choose(options[0] ?? 0);

  await sequence([...options], async (option) => {
    await choose(option);
    await settled();
    playing.add("choice-moves", await movesOf(playing, control));
  });
  await choose(before);
  await settled();
}

async function inspect(playing: Playing, { name }: Control): Promise<boolean> {
  const { add, isPhone, page, size } = playing;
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
    (phone) => [...window.screenCheck.boxFaults(), ...window.screenCheck.controlFaults(phone)],
    isPhone,
  );

  add("sideways", sideways);
  add("cut-text", cutText);
  for (const { rule, what } of faults) add(rule, [what]);

  if (!hasLayer) return false;

  await outside("");

  if (isPhone) {
    const { smallTargets } = await page.evaluate(
      (floors) => window.screenCheck.measureLayer(floors),
      FLOORS,
    );

    add("small-target", smallTargets);
  }

  await page.setViewportSize({ width: size.width, height: SHORT_WINDOW });
  await settle(playing);
  await outside(` in a window ${String(SHORT_WINDOW)}px high`);
  await page.setViewportSize(size);
  await settle(playing);

  return true;
}

async function press(playing: Playing, control: Control): Promise<boolean> {
  const { add, page } = playing;
  const spot = await aim(playing, control);

  if (spot === null) return false;

  const options = await page.evaluate((key) => window.screenCheck.optionsOf(key), control.key);

  if (options.length > 0) {
    await chooseEach(playing, control, options);

    return false;
  }

  await page.mouse.click(spot.x, spot.y);
  await settle(playing);

  if (control.chooses) await page.evaluate(() => window.screenCheck.still());

  add(ruleOf(control), await movesOf(playing, control));

  return (await page.evaluate(() => window.screenCheck.hasChanged())) && inspect(playing, control);
}

async function reset(playing: Playing, address: string): Promise<void> {
  const { page } = playing;

  if (page.url() === address) {
    await page.keyboard.press("Escape");
    await settle(playing);
  }

  if (page.url() !== address || (await page.evaluate(() => window.screenCheck.layerIsOpen()))) {
    await openPlainly(playing);
  }
}

async function pressFully(playing: Playing, control: Control, address: string): Promise<void> {
  if (playing.tried.has(control.key)) return;

  playing.tried.add(control.key);

  if (await press(playing, control)) {
    const inside = await playing.page.evaluate(() => window.screenCheck.layerControls());

    await sequence(
      inside.filter(({ key }) => !playing.tried.has(key)),
      async (choice) => {
        playing.tried.add(choice.key);
        await press(playing, choice);
      },
    );
  }

  await reset(playing, address);

  if (!control.submits) return;

  await sequence([500, 429] as const, async (refusal) => {
    playing.network.refusal = refusal;
    await playing.page.evaluate((key) => window.screenCheck.fillForm(key), control.key);
    await settle(playing);
    await press(playing, control);
    await reset(playing, address);
  });
  playing.network.refusal = 500;
}

async function typeInto(playing: Playing, control: Control): Promise<void> {
  const { add, page } = playing;
  const spot = await aim(playing, control, "form");

  if (spot === null) return;

  await page.mouse.click(spot.x, spot.y);
  await settle(playing);
  await aim(playing, control, "form");

  const all = new Map<string, string>();

  await sequence(TYPED, async (letter) => {
    await page.keyboard.insertText(letter);
    await page.evaluate(() => window.screenCheck.calm(2, 200));
    for (const what of await page.evaluate(() => window.screenCheck.moved())) {
      const [place = "", by = ""] = what.split(" moved ");

      all.set(place, all.get(place) ?? by);
    }
  });
  add(
    "typing-moves",
    [...all].map(([place, by]) => `${place} moved ${by} while typing into ${control.name}`),
  );
  await openPlainly(playing);
}

export async function play(
  visit: Visit,
  { press: presses, type }: Assigned,
): Promise<Array<Finding>> {
  const { at, page } = visit;
  const found: Array<Finding> = [];
  const playing: Playing = {
    ...visit,
    tried: new Set(),
    add: (rule, all) => {
      found.push(...all.map((what) => ({ rule, at, what })));
    },
  };

  await openPlainly(visit);

  const address = page.url();

  await sequence([...presses], (control) => pressFully(playing, control, address));
  await sequence([...type], (control) => typeInto(playing, control));

  return found;
}
