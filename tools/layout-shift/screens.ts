import { SETTINGS } from "../../design/system/settings-table.ts";
import type { Settings } from "../../design/system/settings-table.ts";
import { choose, DEFAULTS, STORAGE_KEY } from "../../design/system/settings.ts";
import { pendingLookEntry } from "../../web/src/look-storage.ts";
import { readInfo, sweepOutput } from "./info.ts";
import type { BrowserInstance } from "./info.ts";
import { thirdCountDigit, returnToLibrary } from "./library-counts.ts";
import { changeLook, filterAndSearch, importRun, openAndClose, paste } from "./library-flows.ts";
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

type Variant = "signed-in" | "signed-out";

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
            value: JSON.stringify(settings ?? DEFAULTS),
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
            "signed-in",
            reader ? item("four-bay") : "/",
            `${reader ? "Reader" : "library"} stored ${row.label} ${option.id}, pick ${next.id}`,
            pick,
          ),
          storageState: stateOf("signed-in", choose(DEFAULTS, key, option.id)),
        };
      }),
    );
  });
}

const storedDensity = (): ReadonlyArray<Screen> => [
  {
    ...screen("signed-in", "/", "library stored Density comfortable"),
    storageState: stateOf("signed-in", choose(DEFAULTS, "density", "comfortable")),
  },
  {
    ...screen("signed-in", "/", "library, stored Density differs from the Instance"),
    storageState: stateOf(
      "signed-in",
      DEFAULTS,
      signedIn,
      choose(DEFAULTS, "density", "comfortable"),
    ),
    ready: async (page) => {
      await loaded(page);
      await page.locator('.app[data-density="comfortable"] .items article.it').first().waitFor();
    },
  },
];

const loads = (item: ItemPath): ReadonlyArray<Screen> => [
  screen("signed-in", "/", "library"),
  ...storedDensity(),
  screen("signed-in", "/today", "Today page"),
  screen("signed-in", item("four-bay"), "Reader, Reddit thread"),
  screen("signed-in", item("ups"), "Reader, article with a picture"),
  screen("signed-in", item("local-first"), "Reader, X post"),
  screen("signed-in", "/topics", "Index"),
  screen("signed-in", "/topics/home%20servers", "Topic page"),
  screen("signed-in", "/highlights", "Highlights page"),
  screen("signed-in", "/proposals", "Proposals page"),
  screen("signed-in", "/log", "Log"),
  screen("signed-in", "/import", "Import"),
  screen("signed-in", "/bot-setup", "Bot setup"),
  screen("signed-in", "/settings", "Settings"),
  screen("signed-in", "/settings#backup", "Settings, Backup"),
  {
    ...screen("signed-in", item("four-bay"), "Reader, stored Hyphenation"),
    storageState: stateOf("signed-in", choose(DEFAULTS, "hyphenation", "on")),
  },
  {
    ...screen("signed-in", item("four-bay"), "Reader, stored Justification"),
    storageState: stateOf("signed-in", choose(DEFAULTS, "justify", "on")),
  },
  {
    ...screen("signed-in", item("four-bay"), "Reader, stored look differs from the Instance"),
    storageState: stateOf("signed-in", DEFAULTS, signedIn, choose(DEFAULTS, "style", "broadsheet")),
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
  screen("signed-in", "/", "Source count 99 to 100", thirdCountDigit),

  ...(["levels", "custom", "catalog", "failure"] as const).map((name) =>
    screen("signed-in", "/settings", `Model region ${name}`, modelRegionCase(name)),
  ),
  screen("signed-in", "/", "open and close an Item", openAndClose),
  screen("signed-in", "/", "filter and search", filterAndSearch),
  screen("signed-in", "/", "Paste", paste),
  screen("signed-in", "/", "change Look settings on the library", changeLook(".mh-row")),
  screen(
    "signed-in",
    item("four-bay"),
    "change Look settings in the Reader",
    changeLook(".rd-bar"),
  ),
  screen("signed-in", item("four-bay"), "Reader actions", readerActions),
  screen("signed-in", item("four-bay"), "focus in the Reader bar", focusInReaderBar),
  screen("signed-in", "/settings", "Settings actions", settingsActions),
  screen("signed-in", "/import", "Import run", importRun),
  screen("signed-in", "/highlights", "Highlights page actions", highlightsActions),
  screen("signed-in", "/bot-setup", "Bot setup actions", botSetupActions),
  screen("signed-in", "/today", "Today page actions", todayActions),
  screen("signed-in", "/", "page to page", pageToPage),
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
          ...screen(
            "signed-in",
            empty.base,
            "return to library after an Item arrives",
            returnToLibrary,
          ),
          storageState: stateOf("signed-in", undefined, empty),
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
