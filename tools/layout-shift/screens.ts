import { SETTINGS } from "../../design/system/settings-table.ts";
import type { Settings } from "../../design/system/settings-table.ts";
import { choose, DEFAULTS, STORAGE_KEY } from "../../design/system/settings.ts";
import { pendingLookEntry } from "../../web/src/look-storage.ts";
import { readInfo, sweepOutput } from "./info.ts";
import type { BrowserInstance } from "./info.ts";
import { thirdCountDigit, returnToLibrary } from "./library-counts.ts";
import {
  changeLayout,
  changeLook,
  filterAndSearch,
  importRun,
  openAndClose,
  paste,
} from "./library-flows.ts";
import { measureLookApply } from "./look-apply.ts";
import { modelRegionCase } from "./model-flows.ts";
import {
  botSetupActions,
  focusInReaderBar,
  highlightsActions,
  pageToPage,
  readerActions,
  setUp,
  settingsActions,
  signInRefusals,
  todayActions,
} from "./page-flows.ts";
import { button, choose as chooseRadio, loaded } from "./presses.ts";
import type { Screen, SessionState, Steps } from "./presses.ts";

const WIDTHS = { phone: [390, 844], desktop: [1440, 900] } as const;

type Variant = "list" | "grid" | "signed-out";

const info = readInfo();
const signedIn = "cookie" in info ? info : undefined;

function stateOf(
  variant: Variant,
  settings?: Settings,
  instance: BrowserInstance | undefined = signedIn,
  instanceLook = settings ?? DEFAULTS,
): SessionState {
  if (variant === "signed-out" || instance === undefined) return { cookies: [], origins: [] };

  return {
    cookies: [
      {
        ...instance.cookie,
        domain: "127.0.0.1",
        path: "/",
        expires: -1,
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      },
    ],
    origins: [
      {
        origin: instance.base,
        localStorage: [
          {
            name: STORAGE_KEY,
            value: JSON.stringify({ ...DEFAULTS, layout: variant, ...settings }),
          },
          pendingLookEntry(instance.database, instanceLook),
        ],
      },
    ],
  };
}

const screen = (variant: Variant, path: string, name: string, steps?: Steps): Screen => ({
  name: `${name} [${variant}]`,
  path,
  storageState: stateOf(variant),
  ready: loaded,
  steps,
});

type ItemPath = (key: string) => string;

function lookChoices(item: ItemPath): Array<Screen> {
  return SETTINGS.flatMap((row) => {
    const key = row.key;
    if (key !== "style" && key !== "font") return [];
    return [false, true].flatMap((reader) =>
      row.options.map((option, index) => {
        const next = row.options[index + 1] ?? row.options[0];
        const pick: Steps = async (page, tools) => {
          await button(page.locator(reader ? ".rd-bar" : ".mh-row"), "Look settings").click();
          await tools.settle();
          const panel = page.getByRole("dialog", { name: "Look settings" });
          await measureLookApply(page, tools, key, next.id, async () => {
            if (key === "font") {
              await panel
                .getByRole("combobox", { name: row.label })
                .press(next === row.options[0] ? "Home" : "ArrowDown");
            } else {
              await chooseRadio(panel, row.label, next.label);
            }
          });
        };
        return {
          ...screen(
            "list",
            reader ? item("four-bay") : "/",
            `${reader ? "Reader" : "library"} stored ${row.label} ${option.id}, pick ${next.id}`,
            pick,
          ),
          storageState: stateOf("list", choose(DEFAULTS, key, option.id)),
        };
      }),
    );
  });
}

function storedGrid(density: Settings["density"]): Screen {
  return {
    ...screen("grid", "/", `library stored Density ${density}`),
    storageState: stateOf("grid", { ...DEFAULTS, layout: "grid", density }),
  };
}

const gridLoads = (): Array<Screen> => [
  storedGrid("compact"),
  storedGrid("comfortable"),
  {
    ...screen("grid", "/", "library, stored Density differs from the Instance"),
    storageState: stateOf(
      "grid",
      { ...DEFAULTS, layout: "grid" },
      signedIn,
      choose(DEFAULTS, "density", "comfortable"),
    ),
    ready: async (page) => {
      await loaded(page);
      await page.locator('.app[data-density="comfortable"] .items article.it').first().waitFor();
      const columns = page.viewportSize()?.width === WIDTHS.desktop[0] ? 3 : 1;
      await page.waitForFunction((expected) => {
        const cards = Array.from(document.querySelectorAll(".items article.it"));
        const top = cards[0]?.getBoundingClientRect().top;
        return cards.filter((card) => card.getBoundingClientRect().top === top).length === expected;
      }, columns);
    },
  },
];

const loads = (item: ItemPath): ReadonlyArray<Screen> => [
  screen("list", "/", "library"),
  ...gridLoads(),
  screen("list", "/today", "Today page"),
  screen("list", item("four-bay"), "Reader, Reddit thread"),
  screen("list", item("ups"), "Reader, article with a picture"),
  screen("list", item("local-first"), "Reader, X post"),
  screen("grid", item("four-bay"), "Reader, Reddit thread"),
  screen("grid", item("ups"), "Reader, article with a picture"),
  screen("list", "/topics", "Index"),
  screen("list", "/topics/home%20servers", "Topic page"),
  screen("list", "/highlights", "Highlights page"),
  screen("list", "/proposals", "Proposals page"),
  screen("list", "/log", "Log"),
  screen("list", "/import", "Import"),
  screen("list", "/bot-setup", "Bot setup"),
  screen("list", "/settings", "Settings"),
  screen("list", "/settings#backup", "Settings, Backup"),
  {
    ...screen("list", item("four-bay"), "Reader, stored Hyphenation"),
    storageState: stateOf("list", choose(DEFAULTS, "hyphenation", "on")),
  },
  {
    ...screen("list", item("four-bay"), "Reader, stored Justification"),
    storageState: stateOf("list", choose(DEFAULTS, "justify", "on")),
  },
  {
    ...screen("list", item("four-bay"), "Reader, stored look differs from the Instance"),
    storageState: stateOf("list", DEFAULTS, signedIn, choose(DEFAULTS, "style", "broadsheet")),
    ready: async (page) => {
      await loaded(page);
      await page.locator('.app[data-style="broadsheet"]').first().waitFor();
    },
  },
  ...lookChoices(item),
  screen("signed-out", "/", "sign-in"),
  screen("signed-out", "/reset", "reset owner key"),
];

const flows = (item: ItemPath): ReadonlyArray<Screen> => [
  screen("list", "/", "Source count 99 to 100", thirdCountDigit),

  ...(["levels", "custom", "catalog", "failure"] as const).map((name) =>
    screen("list", "/settings", `Model region ${name}`, modelRegionCase(name)),
  ),
  screen("list", "/", "open and close an Item", openAndClose("list")),
  screen("grid", "/", "open and close an Item", openAndClose("grid")),
  screen("list", "/", "filter and search", filterAndSearch),
  screen("grid", "/", "filter and search", filterAndSearch),
  screen("list", "/", "Paste", paste("list")),
  screen("grid", "/", "Paste", paste("grid")),
  screen("list", "/", "change Layout", changeLayout),
  screen("list", "/", "change Look settings on the library", changeLook(".mh-row")),
  screen("list", item("four-bay"), "change Look settings in the Reader", changeLook(".rd-bar")),
  screen("list", item("four-bay"), "Reader actions", readerActions(false)),
  screen("grid", item("four-bay"), "Reader actions", readerActions(true)),
  screen("grid", item("four-bay"), "focus in the Reader bar", focusInReaderBar),
  screen("list", "/settings", "Settings actions", settingsActions),
  screen("list", "/import", "Import run", importRun),
  screen("list", "/highlights", "Highlights page actions", highlightsActions),
  screen("list", "/bot-setup", "Bot setup actions", botSetupActions),
  screen("list", "/today", "Today page actions", todayActions),
  screen("list", "/", "page to page", pageToPage),
  screen("signed-out", "/", "sign-in refusals", signInRefusals),
];

function seededScreens(ids: Readonly<Record<string, number>>): ReadonlyArray<Screen> {
  const item = (key: string) => {
    const id = ids[key];

    if (id === undefined) throw new Error(`The seeded library has no Item ${key}`);

    return `/items/${String(id)}`;
  };

  const empty = "empty" in info ? info.empty : undefined;
  const returnVisit = empty
    ? [
        {
          ...screen("list", empty.base, "return to library after an Item arrives", returnToLibrary),
          storageState: stateOf("list", undefined, empty),
        },
      ]
    : [];
  return [...loads(item), ...flows(item), ...returnVisit];
}

function newInstanceWidth(): keyof typeof WIDTHS {
  const named = process.env["LAYOUT_SHIFT_WIDTH"] ?? "phone";

  if (named !== "phone" && named !== "desktop") {
    throw new Error(`LAYOUT_SHIFT_WIDTH is ${named}; it takes phone or desktop`);
  }

  return named;
}

const width = newInstanceWidth();

const screens =
  "ids" in info
    ? seededScreens(info.ids)
    : [screen("signed-out", "/", "set up a new Instance", setUp(info.code))];

export default {
  baseURL: info.base,
  out: sweepOutput(),
  widths: "ids" in info ? WIDTHS : { [width]: WIDTHS[width] },
  video: "ids" in info,
  screens,
};
