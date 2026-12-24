import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";

import { array, assert as checkProperty, asyncProperty, nat } from "fast-check";

import { inOrder } from "./library-fixtures.ts";
import { OneTab } from "./one-tab.ts";
import type { Plan } from "./one-tab.ts";

export const CALM: Plan = {
  presses: 0,
  moves: [],
  foreign: 0,
  texts: 0,
  restores: 0,
  loses: false,
};

type Step = readonly [name: string, run: () => void];

function ownerSteps(tab: OneTab): ReadonlyArray<Step> {
  const presses = [true, false].map((read): Step => [
    `press ${read ? "read" : "unread"}`,
    () => {
      tab.pressed(read);
    },
  ]);
  const move: Step = [
    "move",
    () => {
      tab.moved();
    },
  ];

  return [...(tab.left.presses > 0 ? presses : []), ...(tab.left.moves > 0 ? [move] : [])];
}

function savingSteps(tab: OneTab): ReadonlyArray<Step> {
  return tab.due
    ? (["keep", "flush"] as const).map((how): Step => [
        how,
        () => {
          tab.saved(how);
        },
      ])
    : [];
}

function worldSteps({ left, instance }: OneTab): ReadonlyArray<Step> {
  const events = {
    foreign: () => {
      instance.markElsewhere();
    },
    texts: () => {
      instance.replaceText();
    },
    restores: () => {
      instance.replaceLibrary();
    },
  };

  return (["foreign", "texts", "restores"] as const).flatMap((name): ReadonlyArray<Step> => {
    const happens: Step = [
      name,
      () => {
        left[name] -= 1;
        events[name]();
      },
    ];

    return left[name] > 0 ? [happens] : [];
  });
}

function networkSteps({ travelling }: OneTab): ReadonlyArray<Step> {
  return travelling.flatMap((each): ReadonlyArray<Step> => {
    const arrives: Step = [
      `${each.kind} arrives`,
      () => {
        each.arrive();
        each.state = "arrived";
      },
    ];
    const answered: Step = [
      `${each.kind} is answered`,
      () => {
        each.answer();
        each.open = false;
      },
    ];

    if (each.state === "sent") return [arrives];

    return each.open ? [answered] : [];
  });
}

function lossSteps({ travelling, plan }: OneTab): ReadonlyArray<Step> {
  if (!plan.loses) return [];

  return travelling
    .filter(({ open }) => open)
    .map((each) => [
      `${each.kind} gets no answer`,
      () => {
        each.lose();
        each.open = false;
      },
    ]);
}

async function take(steps: ReadonlyArray<Step>, drawn: number, path: Array<string>) {
  const step = steps[drawn % steps.length];

  if (step === undefined) return;

  path.push(step[0]);
  step[1]();
  await setImmediate();
}

async function settle(tab: OneTab, path: Array<string>): Promise<void> {
  const steps = [...savingSteps(tab), ...networkSteps(tab)];

  if (steps.length === 0) return;

  await take(steps, 0, path);
  await settle(tab, path);
}

function check(tab: OneTab, path: string): void {
  const { stored, now } = tab.instance;
  const last = tab.press?.number ?? null;
  const quiet = now.foreign === 0 && now.text === 0 && now.library === 0;

  assert.equal(tab.marks.wishes().size, 0, `a dot still waits: ${path}`);
  assert.ok(tab.marksSent <= (last ?? -1) + 1, `more marks than presses: ${path}`);

  if (last !== null && !tab.told) {
    assert.ok(stored.includes(last), `the last press was neither stored nor told: ${path}`);
    if (quiet) assert.equal(stored.at(-1), last, `an older press won: ${path}`);
  }

  if (quiet && !tab.lost) {
    assert.equal(tab.told, false, `a mark was refused with no other writer: ${path}`);

    const { readingProgress, readToEnd, revision } = tab.row();

    assert.deepEqual(
      { percent: readingProgress, read: readToEnd, revision },
      { percent: now.percent, read: now.read, revision: now.revision },
      `the tab and the Instance differ: ${path}`,
    );
  }
}

async function play(tab: OneTab, draws: ReadonlyArray<number>): Promise<void> {
  const path: Array<string> = [];

  await inOrder(draws, (drawn) =>
    take(
      [
        ...ownerSteps(tab),
        ...savingSteps(tab),
        ...networkSteps(tab),
        ...lossSteps(tab),
        ...worldSteps(tab),
      ],
      drawn,
      path,
    ),
  );
  await settle(tab, path);
  check(tab, path.join(" > "));
}

export async function everyOrder(seed: number, plan: Partial<Plan>, runs = 1500): Promise<void> {
  await checkProperty(
    asyncProperty(array(nat({ max: 59 }), { maxLength: 30 }), (draws) =>
      play(new OneTab({ ...CALM, ...plan }), draws),
    ),
    { seed, numRuns: runs },
  );
}
