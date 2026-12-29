import {
  BOT_SETUP_PATH,
  HIGHLIGHTS_PATH,
  IMPORT_PATH,
  LIBRARY_PATH,
  LOG_PATH,
  RESET_PATH,
  SETTINGS_PATH,
  pathOf,
  settingAt,
} from "./address.ts";
import type { PagePath } from "./address.ts";
import { HIGHLIGHTS_PAGE } from "./highlights-page-text.ts";
import { LOG_PAGE } from "./log-text.ts";
import { BOT_SETUP_NAME, LIBRARY_LINK } from "./text.ts";

export interface NamedPage {
  readonly path: PagePath;
  readonly label: string;
  readonly owner: boolean;
  readonly main: boolean;
}

export const PAGE = {
  library: {
    path: LIBRARY_PATH,
    title: "Threadsift",
    owner: false,
    label: LIBRARY_LINK,
    main: true,
  },
  highlights: {
    path: HIGHLIGHTS_PATH,
    title: "Highlights",
    owner: false,
    label: HIGHLIGHTS_PAGE.masthead,
    main: true,
  },
  log: {
    path: LOG_PATH,
    title: "Log",
    owner: false,
    label: LOG_PAGE.masthead,
    main: false,
  },
  import: {
    path: IMPORT_PATH,
    title: "Import",
    owner: true,
    label: "Import",
    main: false,
  },
  "bot-setup": {
    path: BOT_SETUP_PATH,
    title: BOT_SETUP_NAME,
    owner: true,
    label: BOT_SETUP_NAME,
    main: false,
  },
  settings: {
    path: SETTINGS_PATH,
    title: "Settings",
    owner: true,
    label: "Settings",
    main: false,
  },
} as const satisfies Readonly<Record<string, NamedPage & { readonly title: string }>>;

export const RESET_PAGE = { path: RESET_PATH, title: "Reset owner key, Threadsift" } as const;

export type PageName = keyof typeof PAGE;

export function isPageName(name: string): name is PageName {
  return Object.hasOwn(PAGE, name);
}

export const PAGE_NAMES = Object.keys(PAGE).filter((name) => isPageName(name));

export function pageAt(path: string): PageName {
  if (settingAt(path) !== null) return "settings";

  return PAGE_NAMES.find((name) => PAGE[name].path === path) ?? "library";
}

export function pageNameAt(address: string): string {
  const name = pageAt(pathOf(address));

  return name === "library" ? LIBRARY_LINK : PAGE[name].title;
}

export function isOwnerOnlyPath(path: string): boolean {
  return PAGE[pageAt(path)].owner;
}

const NAMED: ReadonlyArray<NamedPage> = PAGE_NAMES.map((name) => PAGE[name]);

export const MAIN_PAGES = NAMED.filter(({ main }) => main);

export const MENU_PAGES = NAMED.filter(({ main }) => !main);
