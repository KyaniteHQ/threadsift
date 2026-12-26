import { STYLE } from "../../design/system/settings-table.ts";
import type { Settings } from "../../design/system/settings-table.ts";
import type { Ids } from "../sample-instance/seed-types.ts";

export type Theme = "light" | "dark" | "sepia";

export interface Shot {
  readonly name: string;
  readonly path: (ids: Ids) => string;
  readonly width: number;
  readonly height: number;
  readonly phone: boolean;
  readonly style: Settings["style"];
  readonly theme: Theme;
  readonly jumpToComments: boolean;
}

const WINDOW = { width: 1280, height: 800 } as const;

const NARROW_PAGE = { width: 960, height: 760 } as const;

const STYLE_WINDOW = { width: 1440, height: 900 } as const;

const PHONE = { width: 390, height: 844 } as const;

const TOPIC_PATH = "/topics/home%20servers";

const itemPath = (key: string) => (ids: Ids) => `/items/${String(ids[key])}`;

interface Place {
  readonly name: string;
  readonly path: Shot["path"];
  readonly width: number;
  readonly height: number;
  readonly jumpToComments?: boolean;
}

const PAGES: ReadonlyArray<Place> = [
  { name: "library", path: () => "/", ...WINDOW },
  { name: "reader", path: itemPath("four-bay"), ...WINDOW, jumpToComments: true },
  { name: "highlights", path: () => "/highlights", ...NARROW_PAGE },
  { name: "topic", path: () => TOPIC_PATH, ...NARROW_PAGE },
];

const inMarker = (place: Place, theme: Theme): Shot => ({
  jumpToComments: false,
  ...place,
  name: `${place.name}-${theme}`,
  phone: false,
  style: "marker",
  theme,
});

export const PAGE_SHOTS: ReadonlyArray<Shot> = PAGES.flatMap((place) => [
  inMarker(place, "light"),
  inMarker(place, "dark"),
]);

const libraryIn = (style: Settings["style"]): Shot => ({
  name: style,
  path: () => "/",
  ...STYLE_WINDOW,
  phone: false,
  style,
  theme: "light",
  jumpToComments: false,
});

export const STYLE_SHOTS: ReadonlyArray<Shot> = STYLE.options.map(({ id }) => libraryIn(id));

const onPhone = (style: Settings["style"], theme: Theme, path: Shot["path"]): Shot => ({
  name: `phone-${style}`,
  path,
  ...PHONE,
  phone: true,
  style,
  theme,
  jumpToComments: false,
});

export const PHONE_SHOTS: ReadonlyArray<Shot> = [
  onPhone("marker", "light", () => "/"),
  onPhone("field", "dark", itemPath("ups")),
  onPhone("gallery", "sepia", () => TOPIC_PATH),
];
