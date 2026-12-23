import { STYLE } from "../../design/system/settings-table.ts";
import type { Settings } from "../../design/system/settings-table.ts";
import { choose, DEFAULTS, STORAGE_KEY } from "../../design/system/settings.ts";
import { readInfo, sweepOutput } from "./info.ts";
import type { BrowserInstance } from "./info.ts";
import { thirdCountDigit, returnToLibrary } from "./library-counts.ts";
import { changeLook, filterAndSearch, importRun, openAndClose, paste } from "./library-flows.ts";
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
        await button(page.locator(reader ? ".rd-bar" : ".mh-row"), "Look settings").click();
        await tools.settle();
        const panel = page.getByRole("dialog", { name: "Look settings" });
        await measureStyleApply(page, tools, next.id, () =>
          chooseRadio(panel, STYLE.label, next.label),
        );
      };
      return Object.assign(
        screen(
          "signed-in",
          reader ? item("four-bay") : "/",
          `${reader ? "Reader" : "library"} stored Style ${option.id}, pick ${next.id}`,
          pick,
        ),
        { storageState: stateOf("signed-in", choose(DEFAULTS, "style", option.id)) },
      );
    }),
  );
}

const storedCardImages = (): ReadonlyArray<Screen> => [
  {
    ...screen("signed-in", "/", "library, stored Card images differs from the Instance"),
    storageState: stateOf("signed-in", DEFAULTS, signedIn, choose(DEFAULTS, "images", "off")),
    ready: async (page) => {
      await loaded(page);
      await page.locator('.app[data-images="off"] .items article.it').first().waitFor();
    },
  },
];

const loads = (item: ItemPath): ReadonlyArray<Screen> => [
  screen("signed-in", "/", "library"),
  ...storedCardImages(),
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
    ...screen("signed-in", item("four-bay"), "Reader, stored look differs from the Instance"),
    storageState: stateOf("signed-in", DEFAULTS, signedIn, choose(DEFAULTS, "style", "desk")),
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
