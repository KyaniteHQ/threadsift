import monoRanges from "@fontsource-variable/atkinson-hyperlegible-mono/unicode.json" with { type: "json" };
import nextRanges from "@fontsource-variable/atkinson-hyperlegible-next/unicode.json" with { type: "json" };
import { preload } from "react-dom";

import type { Settings } from "./settings-table.ts";

const IN_ENTRY_CSS = () => Promise.resolve();

export const FACES = {
  "schibsted-grotesk": IN_ENTRY_CSS,
  "commit-mono": IN_ENTRY_CSS,
  "atkinson-hyperlegible-next": IN_ENTRY_CSS,
  "atkinson-hyperlegible-mono": IN_ENTRY_CSS,
  "source-serif-4": () =>
    Promise.all([
      import("@fontsource-variable/source-serif-4/opsz.css"),
      import("@fontsource-variable/source-serif-4/opsz-italic.css"),
    ]),
} as const;

export type FaceId = keyof typeof FACES;

interface UprightFace {
  readonly family: string;
  readonly url: URL;
  readonly unicodeRange: string;
  readonly weight: string;
}

interface Font {
  readonly faces: ReadonlyArray<FaceId>;
  readonly preload?: ReadonlyArray<UprightFace>;
}

export const FONT_FACES: Readonly<Record<Settings["font"], Font>> = {
  library: { faces: ["schibsted-grotesk", "commit-mono"] },
  broadsheet: { faces: ["schibsted-grotesk", "commit-mono", "source-serif-4"] },
  workbench: { faces: ["schibsted-grotesk", "commit-mono"] },
  atkinson: {
    faces: ["atkinson-hyperlegible-next", "atkinson-hyperlegible-mono"],
    preload: [
      {
        family: "Atkinson Hyperlegible Next Variable",
        unicodeRange: nextRanges.latin,
        weight: "200 800",
        url: new URL(
          "../../node_modules/@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2",
          import.meta.url,
        ),
      },
      {
        family: "Atkinson Hyperlegible Mono Variable",
        unicodeRange: monoRanges.latin,
        weight: "200 800",
        url: new URL(
          "../../node_modules/@fontsource-variable/atkinson-hyperlegible-mono/files/atkinson-hyperlegible-mono-latin-wght-normal.woff2",
          import.meta.url,
        ),
      },
    ],
  },
};

const pickedFaces = new Map<string, FontFace>();

function loadUpright({ url, family, weight, unicodeRange }: UprightFace): Promise<FontFace> {
  const prior = pickedFaces.get(url.href);
  if (prior && prior.status !== "error") return prior.load();
  const face = new FontFace(family, `url("${url.href}")`, { weight, unicodeRange });
  pickedFaces.set(url.href, face);
  return face.load();
}

export async function prepareFont(
  font: Settings["font"],
  pick?: Readonly<{ deadlineMs: number; signal: AbortSignal }>,
): Promise<boolean> {
  const sources = FONT_FACES[font].preload;
  if (!sources) return true;
  for (const { url } of sources) {
    preload(url.href, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  }
  if (pick === undefined) return true;

  const expired = Promise.withResolvers<null>();
  const timer = window.setTimeout(() => {
    expired.resolve(null);
  }, pick.deadlineMs);
  try {
    const faces = await Promise.race([
      expired.promise,
      Promise.all(sources.map((source) => loadUpright(source))),
    ]);
    if (faces === null || pick.signal.aborted) return false;
    for (const face of faces) document.fonts.add(face);
    return true;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function loadFaces({ faces }: Font): Promise<void> {
  await Promise.allSettled(faces.map((face) => FACES[face]()));
}
