import { topicKeyOf } from "../../src/core/contract/topic-path.ts";
import {
  BOT_SETUP_PATH,
  HIGHLIGHTS_PATH,
  IMPORT_PATH,
  INDEX_PATH,
  LIBRARY_PATH,
  LOG_PATH,
  PROPOSALS_PATH,
  RESET_PATH,
  SETTINGS_PATH,
  TODAY_PATH,
  pathOf,
  settingAt,
} from "./address.ts";
import type { PagePath } from "./address.ts";
import { HIGHLIGHTS_PAGE } from "./highlights-page-text.ts";
import { INDEX_PAGE } from "./index-text.ts";
import { LOG_PAGE } from "./log-text.ts";
import { once } from "./module-unavailable.ts";
import { PROPOSALS_PAGE } from "./proposals-text.ts";
import { BOT_SETUP_NAME, LIBRARY_LINK } from "./text.ts";
import { TODAY_PAGE } from "./today-text.ts";

export type NavPage = "library" | "index" | "highlights";

interface PageFields {
  readonly title: string;
  readonly owner: boolean;
  readonly place: NavPage | null;
  readonly load: (() => Promise<object>) | null;
}

interface FixedPage extends PageFields {
  readonly path: PagePath;
  readonly label: string;
}

interface KeyedPage extends PageFields {
  readonly keyOf: (path: string) => string | null;
}

export const PAGE = {
  library: {
    path: LIBRARY_PATH,
    title: "Threadsift",
    owner: false,
    label: LIBRARY_LINK,
    place: "library",
    load: null,
  },
  today: {
    path: TODAY_PATH,
    title: "Today",
    owner: true,
    label: TODAY_PAGE.masthead,
    place: null,
    load: once(() => import("./TodayPage.tsx").then((m) => m.TodayPage)),
  },
  index: {
    path: INDEX_PATH,
    title: "Index",
    owner: false,
    label: INDEX_PAGE.masthead,
    place: "index",
    load: once(() => import("./IndexPage.tsx").then((m) => m.IndexPage)),
  },
  highlights: {
    path: HIGHLIGHTS_PATH,
    title: "Highlights",
    owner: false,
    label: HIGHLIGHTS_PAGE.masthead,
    place: "highlights",
    load: once(() => import("./HighlightsPage.tsx").then((m) => m.HighlightsPage)),
  },
  proposals: {
    path: PROPOSALS_PATH,
    title: "Proposals",
    owner: false,
    label: PROPOSALS_PAGE.masthead,
    place: null,
    load: once(() => import("./ProposalsPage.tsx").then((m) => m.ProposalsPage)),
  },
  log: {
    path: LOG_PATH,
    title: "Log",
    owner: false,
    label: LOG_PAGE.masthead,
    place: null,
    load: once(() => import("./LogPage.tsx").then((m) => m.LogPage)),
  },
  import: {
    path: IMPORT_PATH,
    title: "Import",
    owner: true,
    label: "Import",
    place: null,
    load: once(() => import("./ImportPage.tsx").then((m) => m.ImportPage)),
  },
  "bot-setup": {
    path: BOT_SETUP_PATH,
    title: BOT_SETUP_NAME,
    owner: true,
    label: BOT_SETUP_NAME,
    place: null,
    load: once(() => import("./BotSetupPage.tsx").then((m) => m.BotSetupPage)),
  },
  settings: {
    path: SETTINGS_PATH,
    title: "Settings",
    owner: true,
    label: "Settings",
    place: null,
    load: once(() => import("./SettingsPage.tsx").then((m) => m.SettingsPage)),
  },
  topic: {
    keyOf: topicKeyOf,
    title: "Topic",
    owner: false,
    place: "index",
    load: once(() => import("./TopicPage.tsx").then((m) => m.TopicPage)),
  },
} as const satisfies Readonly<Record<string, FixedPage | KeyedPage>>;

export const RESET_PAGE = { path: RESET_PATH, title: "Reset owner key, Threadsift" } as const;

type PageName = keyof typeof PAGE;

type FixedName = Exclude<PageName, "topic">;

export type LibraryState =
  | { readonly [Name in FixedName]: { readonly name: Name } }[FixedName]
  | { readonly name: "topic"; readonly key: string };

export function isPageName(name: string): name is PageName {
  return Object.hasOwn(PAGE, name);
}

function isFixedName(name: string): name is FixedName {
  return name !== "topic" && isPageName(name);
}

const FIXED = Object.keys(PAGE).filter((name) => isFixedName(name));

export function pageAt(path: string): LibraryState {
  const key = PAGE.topic.keyOf(path);

  if (key !== null) return { name: "topic", key };

  if (settingAt(path) !== null) return { name: "settings" };

  return { name: FIXED.find((name) => PAGE[name].path === path) ?? "library" };
}

export function pageNameAt(address: string): string {
  const { name } = pageAt(pathOf(address));

  return name === "library" ? LIBRARY_LINK : PAGE[name].title;
}

export function isOwnerOnlyPath(path: string): boolean {
  return PAGE[pageAt(path).name].owner;
}

export interface NamedPage {
  readonly path: PagePath;
  readonly label: string;
  readonly place: NavPage | null;
  readonly owner: boolean;
}

const NAMED: ReadonlyArray<NamedPage> = FIXED.map((name) => PAGE[name]);

export const MAIN_PAGES = NAMED.filter(({ place }) => place !== null);

export const MENU_PAGES = NAMED.filter(({ place }) => place === null);
