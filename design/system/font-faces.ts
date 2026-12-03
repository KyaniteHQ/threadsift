import type { Settings } from "./settings-table.ts";

const IN_ENTRY_CSS = () => Promise.resolve();

export const FACES = {
  "schibsted-grotesk": IN_ENTRY_CSS,
  "commit-mono": IN_ENTRY_CSS,
  "atkinson-hyperlegible-next": () =>
    Promise.all([
      import("@fontsource-variable/atkinson-hyperlegible-next/wght.css"),
      import("@fontsource-variable/atkinson-hyperlegible-next/wght-italic.css"),
    ]),
  "atkinson-hyperlegible-mono": () =>
    Promise.all([
      import("@fontsource-variable/atkinson-hyperlegible-mono/wght.css"),
      import("@fontsource-variable/atkinson-hyperlegible-mono/wght-italic.css"),
    ]),
  "source-serif-4": () =>
    Promise.all([
      import("@fontsource-variable/source-serif-4/opsz.css"),
      import("@fontsource-variable/source-serif-4/opsz-italic.css"),
    ]),
} as const;

export type FaceId = keyof typeof FACES;

export const FONT_FACES: Readonly<Record<Settings["font"], readonly FaceId[]>> = {
  library: ["schibsted-grotesk", "commit-mono"],
  broadsheet: ["schibsted-grotesk", "commit-mono", "source-serif-4"],
  workbench: ["schibsted-grotesk", "commit-mono"],
  atkinson: ["atkinson-hyperlegible-next", "atkinson-hyperlegible-mono"],
};

export async function loadFaces(faces: readonly FaceId[]): Promise<void> {
  await Promise.allSettled(faces.map((face) => FACES[face]()));
}
