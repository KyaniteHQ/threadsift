import {
  HIGHLIGHTS_PATH,
  LIBRARY_PATH,
  RESET_PATH,
  SETTINGS_PATH,
  pathOf,
  settingAt,
} from "./address.ts";
import type { PagePath } from "./address.ts";
import { HIGHLIGHTS_PAGE } from "./highlights-page-text.ts";
import { LIBRARY_LINK } from "./text.ts";

export interface NamedPage {
  readonly path: PagePath;
  readonly label: string;
  readonly owner: boolean;
}

export const PAGE = {
  library: {
    path: LIBRARY_PATH,
    title: "Threadsift",
    label: LIBRARY_LINK,
    owner: false,
  },
  highlights: {
    path: HIGHLIGHTS_PATH,
    title: "Highlights",
    label: HIGHLIGHTS_PAGE.title,
    owner: false,
  },
  settings: {
    path: SETTINGS_PATH,
    title: "Settings",
    label: "Settings",
    owner: true,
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
  return PAGE[pageAt(pathOf(address))].label;
}

export function isOwnerOnlyPath(path: string): boolean {
  return PAGE[pageAt(path)].owner;
}

export const MENU_PAGES: ReadonlyArray<NamedPage> = [PAGE.library, PAGE.highlights, PAGE.settings];
