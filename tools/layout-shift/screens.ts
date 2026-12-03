import { tmpdir } from "node:os";
import { join } from "node:path";

import { STORAGE_KEY } from "../../design/system/settings.ts";
import { readInfo } from "./info.ts";
import {
  changeLayout,
  changeLook,
  filterAndSearch,
  importRun,
  openAndClose,
  paste,
} from "./library-flows.ts";
import {
  focusInReaderBar,
  highlightsActions,
  pageToPage,
  readerActions,
  setUp,
  settingsActions,
  signInRefusals,
} from "./page-flows.ts";
import { type Screen, type SessionState, type Steps, loaded } from "./presses.ts";

const WIDTHS = { phone: [390, 844], desktop: [1440, 900] } as const;

const VARIANTS = {
  list: { layout: "list" },
  "grid-page": { layout: "grid", openAs: "page" },
  "grid-sheet": { layout: "grid", openAs: "sheet" },
  "list-news": { layout: "list", font: "news" },
  "list-monocle": { layout: "list", style: "monocle", theme: "sepia" },
} as const;

type Variant = keyof typeof VARIANTS | "signed-out";

const info = readInfo();

function stateOf(variant: Variant): SessionState {
  if (variant === "signed-out" || !("cookie" in info)) return { cookies: [], origins: [] };

  return {
    cookies: [
      {
        ...info.cookie,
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
        origin: info.base,
        localStorage: [{ name: STORAGE_KEY, value: JSON.stringify(VARIANTS[variant]) }],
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

function seededScreens(ids: Readonly<Record<string, number>>): readonly Screen[] {
  const item = (key: string) => `/items/${String(ids[key])}`;
  const thread = item("four-bay");

  return [
    screen("list", "/", "library"),
    screen("grid-page", "/", "library"),
    screen("list", thread, "Reader, Reddit thread"),
    screen("list", item("ups"), "Reader, article with a picture"),
    screen("list", item("keebs"), "Reader, X post"),
    screen("grid-page", thread, "Reader, Reddit thread"),
    screen("grid-sheet", thread, "Reader, Reddit thread"),
    screen("grid-sheet", item("ups"), "Reader, article with a picture"),
    screen("list", "/topics", "Index"),
    screen("list", "/topics/home%20servers", "Topic page"),
    screen("list", "/highlights", "Highlights page"),
    screen("list", "/proposals", "Proposals page"),
    screen("list", "/log", "Log"),
    screen("list", "/import", "Import"),
    screen("list", "/settings", "Settings"),
    screen("list", "/settings#backup", "Settings, Backup"),
    screen("list-news", thread, "Reader, stored Font"),
    screen("list-monocle", "/", "library, stored Style"),
    screen("signed-out", "/", "sign-in"),
    screen("signed-out", "/reset", "reset password"),
    screen("list", "/", "open and close an Item", openAndClose("list")),
    screen("grid-page", "/", "open and close an Item", openAndClose("grid-page")),
    screen("grid-sheet", "/", "open and close an Item", openAndClose("grid-sheet")),
    screen("list", "/", "filter and search", filterAndSearch),
    screen("grid-page", "/", "filter and search", filterAndSearch),
    screen("list", "/", "Paste", paste("list")),
    screen("grid-sheet", "/", "Paste", paste("grid-sheet")),
    screen("list", "/", "change Layout", changeLayout),
    screen("list", "/", "change Look settings on the library", changeLook),
    screen("list", thread, "change Look settings in the Reader", changeLook),
    screen("list", thread, "Reader actions", readerActions),
    screen("grid-sheet", thread, "Reader actions", readerActions),
    screen("grid-page", thread, "focus in the Reader bar", focusInReaderBar),
    screen("list", "/settings", "Settings actions", settingsActions),
    screen("list", "/import", "Import run", importRun),
    screen("list", "/highlights", "Highlights page actions", highlightsActions),
    screen("list", "/", "page to page", pageToPage),
    screen("signed-out", "/", "sign-in refusals", signInRefusals),
  ];
}

const only = process.env["LAYOUT_SHIFT_ONLY"];

const width = process.env["LAYOUT_SHIFT_WIDTH"] === "desktop" ? "desktop" : "phone";

const screens =
  "ids" in info
    ? seededScreens(info.ids)
    : [screen("signed-out", "/", "set up a new Instance", setUp(info.code))];

export default {
  baseURL: info.base,
  out: process.env["LAYOUT_SHIFT_OUT"] ?? join(tmpdir(), "threadsift-layout-shift"),
  widths: "ids" in info ? WIDTHS : { [width]: WIDTHS[width] },
  screens:
    only === undefined ? screens : screens.filter(({ name }) => new RegExp(only, "u").test(name)),
};
