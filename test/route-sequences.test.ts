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
  tuple,
} from "fast-check";

import {
  addressesOf,
  canTravel,
  drawn,
  followFragment,
  openTab,
  refreshed,
  send,
  travel,
} from "./route-history.ts";
import type { Tab } from "./route-history.ts";

type Move =
  | { readonly kind: "open"; readonly page: string }
  | { readonly kind: "travel"; readonly by: number };

type Step =
  | Move
  | { readonly kind: "step"; readonly page: string }
  | { readonly kind: "rush"; readonly first: Move; readonly page: string }
  | { readonly kind: "fragment"; readonly fragment: "#" | "#part" }
  | { readonly kind: "gone" | "deliver" | "leave" | "work" | "refresh" | "sign" };

interface Kept {
  readonly page: string;
  readonly began: string | null;
  readonly link: string | null;
  readonly share: boolean;
}

interface World {
  readonly tab: Tab;
  readonly kept: ReadonlyArray<Kept>;
  readonly at: number;
  readonly moves: number;
  readonly late: ReadonlyArray<Readonly<{ visit: number; moves: number }>>;
}

const LIBRARY: Kept = { page: "/", began: null, link: null, share: false };

const isItem = (page: string): boolean => page.startsWith("/items/");

const keptIn = ({ kept, at }: World): Kept => kept[at] ?? LIBRARY;

const openerOf = ({ page, began, link }: Kept) =>
  isItem(page) && link !== null ? { page: began, link } : null;

const beganOf = (world: World): Kept => ({ ...LIBRARY, page: keptIn(world).began ?? "/" });

const moved = (world: World, tab: Tab): World => ({ ...world, tab, moves: world.moves + 1 });

const replacing = (world: World, next: Kept): World => ({
  ...world,
  kept: world.kept.with(world.at, next),
});

const adding = (world: World, next: Kept): World => ({
  ...world,
  kept: [...world.kept.slice(0, world.at + 1), next],
  at: world.at + 1,
});

const drawing = (world: World): World => ({ ...world, tab: drawn(world.tab) });

function pressing(world: World, page: string, { page: screen, began, link }: Kept): Kept {
  if (!isItem(page)) return { ...LIBRARY, page };

  return isItem(screen)
    ? { page, began, link, share: false }
    : { page, began: screen, link: page, share: false };
}

function pressed(world: World, page: string, screen = keptIn(world)): World {
  return adding(
    moved(world, send(world.tab, { kind: "open", to: page })),
    pressing(world, page, screen),
  );
}

const opening = (world: World, page: string): World =>
  page === keptIn(world).page ? world : pressed(world, page);

function moving(world: World, move: Move): World {
  if (move.kind === "open") return opening(world, move.page);

  return canTravel(world.tab, move.by)
    ? { ...moved(world, travel(world.tab, move.by)), at: world.at + move.by }
    : world;
}

function rushing(world: World, first: Move, page: string): World {
  const undrawn = moving(world, first);

  if (undrawn === world) return undrawn;

  if (first.kind === "travel") return pressed(undrawn, page, keptIn(world));

  return isItem(first.page) && page !== first.page
    ? replacing(
        moved(undrawn, send(undrawn.tab, { kind: "open", to: page })),
        pressing(world, page, keptIn(world)),
      )
    : opening(undrawn, page);
}

function answering(world: World, kind: "gone" | "deliver"): World {
  const [work, ...late] = world.late;

  if (work === undefined) return world;

  const tab = send(world.tab, { kind, visit: work.visit });
  const settledWorld = { ...world, tab, late };

  if (work.moves !== world.moves) return settledWorld;

  if (kind === "deliver") return replacing(settledWorld, { ...keptIn(world), share: false });

  return isItem(keptIn(world).page)
    ? moved(replacing(settledWorld, beganOf(world)), tab)
    : settledWorld;
}

function refreshing(world: World): World {
  return {
    ...moved(world, refreshed(world.tab)),
    kept: world.kept.map((each) => ({ ...each, link: null })),
    late: [],
  };
}

function after(world: World, step: Step): World {
  const { tab } = world;
  const now = keptIn(world);
  const reading = isItem(now.page);

  switch (step.kind) {
    case "open":
    case "travel":
      return moving(world, step);
    case "rush":
      return rushing(world, step.first, step.page);
    case "step":
      return reading
        ? moved(
            replacing(world, { ...now, page: step.page }),
            send(tab, { kind: "step", to: step.page }),
          )
        : world;
    case "leave":
      return reading ? adding(moved(world, send(tab, { kind: "leave" })), beganOf(world)) : world;
    case "work":
      return { ...world, late: [...world.late, { visit: tab.state.visit, moves: world.moves }] };
    case "gone":
    case "deliver":
      return answering(world, step.kind);
    case "refresh":
      return refreshing(world);
    case "sign":
      return moved(world, send(tab, { kind: "renew" }));
    case "fragment":
      return adding({ ...world, tab: followFragment(tab, step.fragment) }, now);
    default:
      return step satisfies never;
  }
}

const itemsFrom = (min: number) =>
  integer({ min, max: min + 4 }).map((id) => `/items/${String(id)}`);

const page = constantFrom("/", "/?topic=a", "/highlights?q=red", "/topics/a", "/log");

const opened = oneof({ weight: 4, arbitrary: itemsFrom(1) }, { weight: 3, arbitrary: page }).map(
  (to): Move => ({ kind: "open", page: to }),
);

const travelled = constantFrom(-2, -1, 1).map((by): Move => ({ kind: "travel", by }));

const step = oneof(
  { weight: 7, arbitrary: opened },
  { weight: 1, arbitrary: itemsFrom(6).map((to): Step => ({ kind: "step", page: to })) },
  { weight: 3, arbitrary: travelled },
  {
    weight: 3,
    arbitrary: tuple(oneof(opened, travelled), itemsFrom(1)).map(([first, to]): Step => ({
      kind: "rush",
      first,
      page: to,
    })),
  },
  {
    weight: 2,
    arbitrary: constantFrom("#", "#part").map((fragment): Step => ({ kind: "fragment", fragment })),
  },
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
          const kept: Kept = { ...LIBRARY, page: first, share };
          let world: World = {
            tab: openTab(addressOf(kept)),
            kept: [kept],
            at: 0,
            moves: 0,
            late: [],
          };

          for (const next of steps) {
            const before = keptIn(world);

            world = drawing(after(world, next));

            assert.equal(world.tab.at, world.at);
            assert.deepEqual(addressesOf(world.tab), world.kept.map(addressOf));
            assert.deepEqual(
              world.tab.entries.map(({ back }) => back),
              world.kept.map(({ began }) => began),
            );
            assert.equal(world.tab.state.address, addressOf(keptIn(world)));
            assert.equal(world.tab.state.back, keptIn(world).began);

            if (isItem(keptIn(world).page)) {
              assert.deepEqual(world.tab.state.opener, openerOf(keptIn(world)));
            } else if (next.kind === "leave" && isItem(before.page)) {
              assert.deepEqual(world.tab.state.opener, openerOf(before));
            }
          }
        },
      ),
      { seed: 20_261_223, numRuns: 2000 },
    );
  });
});
