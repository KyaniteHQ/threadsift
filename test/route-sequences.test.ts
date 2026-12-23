import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  assert as checkProperty,
  array,
  constant,
  constantFrom,
  integer,
  oneof,
  property,
} from "fast-check";

import {
  addressesOf,
  canTravel,
  drawn,
  leave,
  open,
  openTab,
  refreshed,
  send,
  travel,
} from "./route-history.ts";
import type { Tab } from "./route-history.ts";

type Step =
  | { readonly kind: "open" | "step"; readonly page: string }
  | { readonly kind: "travel"; readonly by: number }
  | { readonly kind: "gone" | "deliver" | "leave" | "work" | "refresh" | "sign" };

interface Kept {
  readonly page: string;
  readonly began: string | null;
  readonly share: boolean;
}

interface World {
  readonly tab: Tab;
  readonly kept: ReadonlyArray<Kept>;
  readonly at: number;
  readonly moves: number;
  readonly late: ReadonlyArray<Readonly<{ visit: number; moves: number }>>;
}

const LIBRARY: Kept = { page: "/", began: null, share: false };

const isItem = (page: string): boolean => page.startsWith("/items/");

const keptIn = ({ kept, at }: World): Kept => kept[at] ?? LIBRARY;

const beganOf = (world: World): Kept => ({ ...LIBRARY, page: keptIn(world).began ?? "/" });

const moved = (world: World, tab: Tab): World => ({ ...world, tab, moves: world.moves + 1 });

const replacing = (world: World, next: Kept): World => ({
  ...world,
  kept: world.kept.with(world.at, next),
});

const pushing = (world: World, tab: Tab, next: Kept): World =>
  next.page === keptIn(world).page
    ? { ...world, tab }
    : {
        ...moved(world, tab),
        kept: [...world.kept.slice(0, world.at + 1), next],
        at: world.at + 1,
      };

function opening(world: World, page: string): World {
  const now = keptIn(world);
  const from = isItem(now.page) ? now.began : now.page;

  return pushing(world, open(world.tab, page), {
    page,
    began: isItem(page) ? from : null,
    share: false,
  });
}

function answering(world: World, kind: "gone" | "deliver"): World {
  const [work, ...late] = world.late;

  if (work === undefined) return world;

  const tab = drawn(send(world.tab, { kind, visit: work.visit }));
  const settledWorld = { ...world, tab, late };

  if (work.moves !== world.moves) return settledWorld;

  if (kind === "deliver") return replacing(settledWorld, { ...keptIn(world), share: false });

  return isItem(keptIn(world).page)
    ? moved(replacing(settledWorld, beganOf(world)), tab)
    : settledWorld;
}

function after(world: World, step: Step): World {
  const { tab } = world;
  const reading = isItem(keptIn(world).page);

  switch (step.kind) {
    case "open":
      return opening(world, step.page);
    case "step":
      return reading
        ? moved(
            replacing(world, { ...keptIn(world), page: step.page }),
            drawn(send(tab, { kind: "step", to: step.page })),
          )
        : world;
    case "travel":
      return canTravel(tab, step.by)
        ? { ...moved(world, drawn(travel(tab, step.by))), at: world.at + step.by }
        : world;
    case "leave":
      return reading ? pushing(world, leave(tab), beganOf(world)) : world;
    case "work":
      return { ...world, late: [...world.late, { visit: tab.state.visit, moves: world.moves }] };
    case "gone":
    case "deliver":
      return answering(world, step.kind);
    case "refresh":
      return { ...moved(world, drawn(refreshed(tab))), late: [] };
    case "sign":
      return moved(world, drawn(send(tab, { kind: "renew" })));
    default:
      return step satisfies never;
  }
}

const itemsFrom = (min: number, kind: "open" | "step") =>
  integer({ min, max: min + 4 }).map((id): Step => ({ kind, page: `/items/${String(id)}` }));

const page = constantFrom("/", "/?topic=a", "/highlights?q=red", "/topics/a", "/log");

const step = oneof(
  { weight: 4, arbitrary: itemsFrom(1, "open") },
  { weight: 3, arbitrary: page.map((to): Step => ({ kind: "open", page: to })) },
  { weight: 1, arbitrary: itemsFrom(6, "step") },
  { weight: 3, arbitrary: constantFrom(-2, -1, 1).map((by): Step => ({ kind: "travel", by })) },
  {
    weight: 8,
    arbitrary: constantFrom("leave", "leave", "work", "work", "gone", "deliver").map(
      (kind): Step => ({ kind }),
    ),
  },
  { weight: 1, arbitrary: constant<Step>({ kind: "refresh" }) },
  { weight: 1, arbitrary: constant<Step>({ kind: "sign" }) },
);

const addressOf = (kept: Kept): string => {
  if (!kept.share) return kept.page;

  return `${kept.page}${kept.page.includes("?") ? "&" : "?"}saved=7`;
};

describe("generated histories keep every entry at the page the owner put there", () => {
  it("after every one of up to 60 events", () => {
    checkProperty(
      property(
        constantFrom("/", "/?topic=a"),
        constantFrom(true, false),
        array(step, { maxLength: 60 }),
        (first, share, steps) => {
          const kept: Kept = { page: first, began: null, share };
          let world: World = {
            tab: drawn(openTab(addressOf(kept))),
            kept: [kept],
            at: 0,
            moves: 0,
            late: [],
          };

          for (const next of steps) {
            world = after(world, next);

            assert.equal(world.tab.at, world.at);
            assert.deepEqual(addressesOf(world.tab), world.kept.map(addressOf));
            assert.deepEqual(
              world.tab.entries.map(({ back }) => back),
              world.kept.map(({ began }) => began),
            );
            assert.equal(world.tab.state.address, addressOf(keptIn(world)));
          }
        },
      ),
      { seed: 20_261_223, numRuns: 2000 },
    );
  });
});
