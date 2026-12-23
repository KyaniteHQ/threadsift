import type { Settings } from "./settings-table.ts";

const IN_ENTRY_CSS = () => Promise.resolve();

export const FACES = {
  "atkinson-hyperlegible-next": IN_ENTRY_CSS,
  besley: IN_ENTRY_CSS,
  belleza: () => import("@fontsource/belleza/400.css"),
  cutive: () => import("@fontsource/cutive/400.css"),
  inter: () => import("@fontsource-variable/inter/wght.css"),
  "libre-caslon-condensed": () => import("@fontsource-variable/libre-caslon-condensed/wght.css"),
  "libre-caslon-text": () =>
    Promise.all([
      import("@fontsource/libre-caslon-text/400.css"),
      import("@fontsource/libre-caslon-text/400-italic.css"),
      import("@fontsource/libre-caslon-text/700.css"),
    ]),
  "libre-franklin": () =>
    Promise.all([
      import("@fontsource-variable/libre-franklin/wght.css"),
      import("@fontsource-variable/libre-franklin/wght-italic.css"),
    ]),
  literata: () =>
    Promise.all([
      import("@fontsource-variable/literata/opsz.css"),
      import("@fontsource-variable/literata/opsz-italic.css"),
    ]),
  "national-park": () => import("@fontsource-variable/national-park/wght.css"),
  "ysabeau-office": () =>
    Promise.all([
      import("@fontsource-variable/ysabeau-office/wght.css"),
      import("@fontsource-variable/ysabeau-office/wght-italic.css"),
    ]),
} as const;

export type FaceId = keyof typeof FACES;

export const STYLE_FACES: Readonly<Record<Settings["style"], ReadonlyArray<FaceId>>> = {
  marker: ["besley", "atkinson-hyperlegible-next"],
  desk: ["cutive", "libre-franklin"],
  ink: ["libre-caslon-condensed", "libre-caslon-text"],
  field: ["national-park", "literata"],
  gallery: ["belleza", "ysabeau-office"],
  "reading-room": ["literata", "inter"],
};

export async function loadFaces(style: Settings["style"]): Promise<void> {
  await Promise.allSettled(STYLE_FACES[style].map((face) => FACES[face]()));
}
