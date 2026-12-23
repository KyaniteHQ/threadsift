import type { Settings } from "../../design/system/settings-table.ts";
import type { Ids } from "./seed.ts";

export type Theme = "light" | "dark" | "sepia";

export interface Shot {
  readonly name: string;
  readonly path: (ids: Ids) => string;
  readonly width: number;
  readonly height: number;
  readonly style: Settings["style"];
  readonly themes: ReadonlyArray<Theme>;
  readonly jumpToComments: boolean;
}

const WINDOW = { width: 1280, height: 800 } as const;

const NARROW_PAGE = { width: 960, height: 720 } as const;

const HIGHLIGHTS_PAGE = { width: 960, height: 900 } as const;

const PAGE_OF_THE_STYLES = { width: 520, height: 740 } as const;

const itemPath = (key: string) => (ids: Ids) => `/items/${String(ids[key])}`;

export const SHOTS: ReadonlyArray<Shot> = [
  {
    name: "library",
    path: () => "/",
    ...WINDOW,
    style: "library",
    themes: ["light", "dark"],
    jumpToComments: false,
  },
  {
    name: "reader",
    path: itemPath("four-bay"),
    ...WINDOW,
    style: "library",
    themes: ["light", "dark"],
    jumpToComments: true,
  },
  {
    name: "highlights",
    path: () => "/highlights",
    ...HIGHLIGHTS_PAGE,
    style: "library",
    themes: ["light", "dark"],
    jumpToComments: false,
  },
  {
    name: "topic",
    path: () => "/topics/home%20servers",
    ...NARROW_PAGE,
    style: "library",
    themes: ["light", "dark"],
    jumpToComments: false,
  },
];

function styleShot(
  style: Settings["style"],
  theme: Theme,
  path: Shot["path"] = () => "/topics/home%20servers",
): Shot {
  return {
    name: `styles-${style}`,
    path,
    ...PAGE_OF_THE_STYLES,
    style,
    themes: [theme],
    jumpToComments: false,
  };
}

export const STYLE_SHOTS: ReadonlyArray<Shot> = [
  styleShot("library", "light"),
  styleShot("broadsheet", "sepia", itemPath("four-bay")),
  styleShot("workbench", "dark"),
];
