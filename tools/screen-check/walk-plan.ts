import { LOOK_ROWS, SETTINGS, STYLE, THEME } from "../../design/system/settings-table.ts";
import { DEFAULTS, STORAGE_KEY } from "../../design/system/settings.ts";
import { ITEM_VIEWS } from "../../src/core/contract/item-contract.ts";
import { itemPath } from "../../src/core/contract/item-path.ts";
import { topicPath } from "../../src/core/contract/topic-path.ts";
import { SETTING_IDS, settingPath, withFilters } from "../../web/src/base/address.ts";
import { inView, NO_FILTERS, viewOf } from "../../web/src/base/filters.ts";
import { isPageName, PAGE, RESET_PAGE } from "../../web/src/base/pages.ts";
import type { PageName } from "../../web/src/base/pages.ts";
import { SETTING_TITLES } from "../../web/src/base/settings-text.ts";
import { LOOK_PATH } from "../../web/src/look/look-api.ts";
import { HARD_NAMES } from "../sample-instance/hard-items.ts";
import { openProposals } from "../sample-instance/hard-proposals.ts";
import type { Instance } from "../sample-instance/instance.ts";
import type { Ids } from "../sample-instance/seed-types.ts";
import { SEEDED_NAMES } from "../sample-instance/seed.ts";
import type { Part, WalkPlan, WalkScreen } from "./walk-screens.ts";
import type { Landmarks } from "./walk-visit.ts";

const AT_ONCE = 6;
const TEXT_SIZE = "size";
const SEARCH = { role: "searchbox", name: "Search items" } as const;
const VIEWS = [SEARCH, { role: "navigation", name: "View" }] as const;
const SHOWS = {
  library: [SEARCH, { role: "region", name: "Shelf" }],
  index: [
    { role: "heading", name: PAGE.index.title },
    { role: "heading", name: "Databases" },
  ],
  highlights: [{ role: "searchbox", name: "Search highlights" }],
  proposals: [{ role: "heading", name: "No open proposals" }],
  log: [
    { role: "heading", name: PAGE.log.title },
    { role: "heading", name: "Today" },
  ],
  import: [
    { role: "textbox", name: "Links" },
    { role: "button", name: "Choose a file" },
  ],
  "bot-setup": [{ role: "textbox", name: "Webhook address" }],
  settings: [{ role: "navigation", name: PAGE.settings.title }],
  topic: [{ role: "region", name: "Overview" }],
} as const satisfies Readonly<Record<PageName, Landmarks>>;
const ITEM_SHOWS = [
  { role: "heading", name: "Summary" },
  { role: "textbox", name: "Note" },
] as const;
const COST = 5;
const PLANTED_COST = 28;
const COSTS: Readonly<Record<string, number>> = {
  library: 45,
  "settings-tokens": 24,
  "item-hard-page": 24,
  "settings-obsidian": 10,
  highlights: 10,
  "settings-owner-key": 8,
  "settings-x-posts": 8,
  "settings-ai": 8,
  settings: 8,
  "proposals-open": 8,
};
const READ_ITEMS = ["hard-page", "hard-thread", "four-bay", "local-first", "ups"];

export interface Topic {
  readonly key: string;
  readonly name: string;
}

type KeyedName = {
  [Name in PageName]: (typeof PAGE)[Name] extends { readonly path: string } ? never : Name;
}[PageName];

interface Instances extends Pick<WalkPlan, "widths"> {
  readonly part: Part;
  readonly full: Instance;
  readonly ids: Ids;
  readonly topics: ReadonlyArray<Topic>;
  readonly plain: Instance;
  readonly plainTopic: Topic;
  readonly empty: Instance;
}

function cookieOf({ cookie }: Instance) {
  const at = cookie.indexOf("=");

  return { name: cookie.slice(0, at), value: cookie.slice(at + 1) };
}

function idOf(ids: Ids, key: string): number {
  const id = ids[key];

  if (id === undefined) throw new Error(`The seeds hold no Item ${key} to walk.`);

  return id;
}

type Unturned = Omit<WalkScreen, "turn">;

const on = (instance: Instance, name: string, path: string, shows: Landmarks): Unturned => ({
  name,
  path,
  shows,
  base: instance.base,
  cookie: cookieOf(instance),
});

const onTopic = (instance: Instance, at: string, { key, name }: Topic) =>
  on(instance, at, topicPath(key), [{ role: "heading", name }, ...SHOWS.topic]);

function shareOf(screens: ReadonlyArray<WalkScreen>, { at, of }: Part, hasPlanted: boolean) {
  const unknown = Object.keys(COSTS).filter((name) => !screens.some((each) => each.name === name));

  if (unknown.length > 0) throw new Error(`The walk has no screen ${unknown.join(", ")}.`);

  const loads = [
    ...screens.map((screen) => ({ screen, cost: COSTS[screen.name] ?? COST })),
    ...(hasPlanted ? [{ screen: null, cost: PLANTED_COST }] : []),
  ].toSorted((one, other) => other.cost - one.cost);
  const parts = Array.from({ length: of }, () => ({
    cost: 0,
    share: new Set<WalkScreen | null>(),
  }));

  for (const { cost, screen } of loads) {
    const [lightest] = parts.toSorted((one, other) => one.cost - other.cost);

    if (lightest !== undefined) {
      lightest.cost += cost;
      lightest.share.add(screen);
    }
  }

  const share = parts[at - 1]?.share ?? new Set();

  return { screens: screens.filter((screen) => share.has(screen)), isPlanted: share.has(null) };
}

export function walkPlan({
  part,
  widths,
  empty,
  full,
  ids,
  plain,
  plainTopic,
  topics,
}: Instances): WalkPlan & { readonly isPlanted: boolean } {
  const otherViews = ITEM_VIEWS.filter((view) => view !== viewOf(NO_FILTERS));
  const names = Object.keys(PAGE).filter((name) => isPageName(name));
  const pages = names.flatMap((name) => {
    const page = PAGE[name];

    return "path" in page ? [on(full, name, page.path, SHOWS[name])] : [];
  });

  const keyed: Readonly<Record<KeyedName, ReadonlyArray<Unturned>>> = {
    topic: topics.map((topic, index) => onTopic(full, `topic-${String(index + 1)}`, topic)),
  };

  const listed: ReadonlyArray<Unturned> = [
    ...pages,
    ...otherViews.map((view) =>
      on(full, `library-${view}`, withFilters(PAGE.library.path, inView(NO_FILTERS, view)), VIEWS),
    ),
    on(
      full,
      "library-filtered",
      withFilters(PAGE.library.path, { ...NO_FILTERS, source: "x" }),
      VIEWS,
    ),
    ...SETTING_IDS.map((id) =>
      on(full, `settings-${id}`, settingPath(id), [{ role: "region", name: SETTING_TITLES[id] }]),
    ),
    ...Object.values(keyed).flat(),
    ...READ_ITEMS.map((key) => on(full, `item-${key}`, itemPath(idOf(ids, key)), ITEM_SHOWS)),
    onTopic(plain, "topic-without-overview", plainTopic),
    on(empty, "library-empty", PAGE.library.path, [{ role: "heading", name: "No items yet" }]),
    {
      ...on(full, "proposals-open", PAGE.proposals.path, [
        { role: "heading", name: "Remove this highlight" },
      ]),
      proposals: openProposals(Date.now()),
    },
    {
      ...on(full, "sign-in", PAGE.library.path, [{ role: "textbox", name: "Owner key" }]),
      cookie: null,
    },
    {
      ...on(full, "reset", RESET_PAGE.path, [{ role: "form", name: "Reset owner key" }]),
      cookie: null,
    },
  ];
  const all = listed.map((screen, turn) => Object.assign({ turn }, screen));
  const share = shareOf(all, part, widths.includes("phone"));
  const [first = null] = all;
  const textSize = LOOK_ROWS.find(({ key }) => key === TEXT_SIZE);

  if (textSize === undefined) throw new Error("The Look has no Text size to walk.");

  return {
    atOnce: AT_ONCE,
    widths,
    looks: {
      storageKey: STORAGE_KEY,
      savePath: LOOK_PATH,
      first: Object.fromEntries(SETTINGS.map(({ key }) => [key, DEFAULTS[key]])),
      styles: STYLE.options.map(({ id }) => ({ [STYLE.key]: id })),
      themes: THEME.options.flatMap(({ followsDevice, id }) =>
        followsDevice === undefined ? [id] : [],
      ),
      textSizes: {
        attribute: textSize.attribute,
        options: textSize.options.map(({ id }) => id),
      },
      seededNames: SEEDED_NAMES.concat(HARD_NAMES),
    },
    screens: share.screens,
    playedElsewhere: share.screens.some((screen) => screen === first) ? null : first,
    isPlanted: share.isPlanted,
  };
}
