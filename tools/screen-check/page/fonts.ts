import { drawn, FIELDS, hasText, placeOf } from "./elements.ts";
import type { Fault } from "./elements.ts";
import { calm } from "./look.ts";

const DEVICE_FACE = /^(?:ui-|system-ui$)/u;
const FACES_MS = 5000;
const MISSED = "screen-check-missed-faces";

const plainName = (family: string) => family.replaceAll(/["']/gu, "").trim();

const facesThatAre = (status: FontFaceLoadStatus) =>
  new Set(
    [...document.fonts].flatMap((face) => (face.status === status ? [plainName(face.family)] : [])),
  );

function strange(): Array<readonly [element: Element, family: string]> {
  const loaded = facesThatAre("loaded");

  return drawn().flatMap((element) => {
    if (!hasText(element) && !element.matches(FIELDS)) return [];

    const { fontFamily } = getComputedStyle(element);
    const family = plainName(fontFamily.split(",")[0] ?? "");
    const isKnown = loaded.has(family) || (DEVICE_FACE.test(family) && fontFamily.includes(","));

    return isKnown ? [] : [[element, family]];
  });
}

const missedFaces = () => (sessionStorage.getItem(MISSED) ?? "").split("|");

export async function dressed(end = performance.now() + FACES_MS): Promise<void> {
  const missed = missedFaces();
  const awaited = strange().flatMap(([, family]) => (missed.includes(family) ? [] : [family]));

  if (facesThatAre("error").size > 0 || awaited.length === 0) return;

  if (performance.now() > end) {
    sessionStorage.setItem(MISSED, [...new Set([...missed, ...awaited])].join("|"));

    return;
  }

  await calm(2, FACES_MS);
  await document.fonts.ready;
  await dressed(end);
}

export const fontFaults = (): Array<Fault> => [
  ...[...facesThatAre("error")].map((family) => ({
    rule: "failed-font",
    what: `${family} did not load`,
  })),
  ...strange().map(([element, family]) => ({
    rule: "foreign-font",
    what: `${placeOf(element)} asks for ${family}, and no face of that name is loaded`,
  })),
];
