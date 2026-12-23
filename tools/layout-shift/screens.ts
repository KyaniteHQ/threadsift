import { STYLE } from "../../design/system/settings-table.ts";
import type { Settings } from "../../design/system/settings-table.ts";
import { choose, DEFAULTS, STORAGE_KEY } from "../../design/system/settings.ts";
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
import { measureStyleApply, waitingLook } from "./look-apply.ts";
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
          ...waitingLook(instanceLook),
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

function styleChoices(item: ItemPath): Array<Screen> {
  return [false, true].flatMap((reader) =>
    STYLE.options.map((option, index) => {
      const next = STYLE.options[index + 1] ?? STYLE.options[0];
      const pick: Steps = async (page, tools) => {
        if (tools.phone && !reader) return;

        await button(page.locator(reader ? ".rd-bar" : ".mh-row"), "Look settings").click();
        await tools.settle();
        const panel = page.getByRole("dialog", { name: "Look settings" });
        await measureStyleApply(page, tools, next.id, () =>
          chooseRadio(panel, STYLE.label, next.label),
        );
      };
      return Object.assign(
        screen(
          "list",
          reader ? item("four-bay") : "/",
          `${reader ? "Reader" : "library"} stored Style ${option.id}, pick ${next.id}`,
          pick,
        ),
        { storageState: stateOf("list", choose(DEFAULTS, "style", option.id)) },
      );
    }),
  );
}

const gridLoads = (): Array<Screen> => [
  screen("grid", "/", "library"),
  {
    ...screen("grid", "/", "library, stored Card images differs from the Instance"),
    storageState: stateOf(
      "grid",
      { ...DEFAULTS, layout: "grid" },
      signedIn,
      choose(DEFAULTS, "images", "off"),
    ),
    ready: async (page) => {
      await loaded(page);
      await page.locator('.app[data-images="off"] .items article.it').first().waitFor();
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
    ...screen("list", item("four-bay"), "Reader, stored look differs from the Instance"),
    storageState: stateOf("list", DEFAULTS, signedIn, choose(DEFAULTS, "style", "desk")),
    ready: async (page) => {
      await loaded(page);
      await page.locator('.app[data-style="desk"]').first().waitFor();
    },
  },
  ...styleChoices(item),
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
