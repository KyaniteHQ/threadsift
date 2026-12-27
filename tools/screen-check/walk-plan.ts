import { SETTINGS, STYLE, THEME } from "../../design/system/settings-table.ts";
import { DEFAULTS, STORAGE_KEY } from "../../design/system/settings.ts";
import { ITEM_VIEWS } from "../../src/core/contract/item-contract.ts";
import { itemPath } from "../../src/core/contract/item-path.ts";
import { topicPath } from "../../src/core/contract/topic-path.ts";
import { SETTING_IDS, settingPath, withFilters } from "../../web/src/base/address.ts";
import { inView, NO_FILTERS, viewOf } from "../../web/src/base/filters.ts";
import { PAGE, RESET_PAGE } from "../../web/src/base/pages.ts";
import { openProposals } from "../sample-instance/hard-proposals.ts";
import type { Instance } from "../sample-instance/instance.ts";
import type { Ids } from "../sample-instance/seed-types.ts";
import type { WalkPlan, WalkScreen, Width } from "./walk-screens.ts";

const AT_ONCE = 4;
const READ_ITEMS = ["hard-page", "hard-thread", "four-bay", "local-first", "ups"];

interface Instances {
  readonly full: Instance;
  readonly ids: Ids;
  readonly topics: ReadonlyArray<string>;
  readonly plain: Instance;
  readonly plainTopic: string;
  readonly empty: Instance;
  readonly widths: ReadonlyArray<Width>;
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

const on = (instance: Instance, name: string, path: string): WalkScreen => ({
  name,
  path,
  base: instance.base,
  cookie: cookieOf(instance),
});

export function walkPlan({
  widths,
  empty,
  full,
  ids,
  plain,
  plainTopic,
  topics,
}: Instances): WalkPlan {
  const otherViews = ITEM_VIEWS.filter((view) => view !== viewOf(NO_FILTERS));
  const pages = Object.entries(PAGE).flatMap(([name, page]) =>
    "path" in page ? [on(full, name, page.path)] : [],
  );

  return {
    atOnce: AT_ONCE,
    widths,
    looks: {
      storageKey: STORAGE_KEY,
      first: Object.fromEntries(SETTINGS.map(({ key }) => [key, DEFAULTS[key]])),
      styles: STYLE.options.map(({ id }) => ({ [STYLE.key]: id })),
      themes: THEME.options.flatMap(({ followsDevice, id }) =>
        followsDevice === undefined ? [id] : [],
      ),
    },
    screens: [
      ...pages,
      ...otherViews.map((view) =>
        on(full, `library-${view}`, withFilters(PAGE.library.path, inView(NO_FILTERS, view))),
      ),
      on(full, "library-filtered", withFilters(PAGE.library.path, { ...NO_FILTERS, source: "x" })),
      ...SETTING_IDS.map((id) => on(full, `settings-${id}`, settingPath(id))),
      ...topics.map((key, index) => on(full, `topic-${String(index + 1)}`, topicPath(key))),
      ...READ_ITEMS.map((key) => on(full, `item-${key}`, itemPath(idOf(ids, key)))),
      on(plain, "topic-without-overview", topicPath(plainTopic)),
      on(empty, "library-empty", PAGE.library.path),
      { ...on(full, "proposals-open", PAGE.proposals.path), proposals: openProposals(Date.now()) },
      { ...on(full, "sign-in", PAGE.library.path), cookie: null },
      { ...on(full, "reset", RESET_PAGE.path), cookie: null },
    ],
  };
}
