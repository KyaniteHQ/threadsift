import Defuddle, { createMarkdownContent } from "defuddle/full";

import { nameBoxes } from "../../src/core/contract/article-boxes.ts";
import { keepShortEnds } from "../../src/core/contract/article-ends.ts";
import { joinTeaserLinks } from "../../src/core/contract/article-links.ts";
import { replaceMedia } from "../../src/core/contract/article-media.ts";
import { renameContentParts } from "../../src/core/contract/article-names.ts";
import { repairNotes } from "../../src/core/contract/article-notes.ts";
import {
  fillTableSpans,
  markRowEnds,
  unwrapLayoutTables,
} from "../../src/core/contract/article-tables.ts";
import type { CapturedPage } from "./save.ts";

const DESCRIPTOR = /^\d+(?:\.\d+)?[wx]$/u;

const SELECTION_ATTRIBUTES = [
  "srcset",
  "sizes",
  "data-src",
  "data-srcset",
  "data-lazy-src",
  "loading",
] as const;

interface ShownImage {
  readonly selected: string;
  readonly position: number;
}

function urlsOf(value: string | null): ReadonlyArray<string> {
  return (value ?? "")
    .trim()
    .split(/\s+/u)
    .map((token) => token.replaceAll(/^,|,$/gu, ""))
    .filter((token) => token !== "" && !DESCRIPTOR.test(token));
}

function candidatesOf(image: Element, base: string): ReadonlyArray<string> {
  const sources = [...(image.closest("picture")?.querySelectorAll("source") ?? [])];

  const raw = [image, ...sources].flatMap((element) =>
    ["src", "data-src", "srcset", "data-srcset"].flatMap((name) =>
      urlsOf(element.getAttribute(name)),
    ),
  );

  return raw.flatMap((value) => URL.parse(value, base)?.href ?? []);
}

function isBlank({ naturalWidth, naturalHeight }: HTMLImageElement): boolean {
  return naturalWidth === 1 && naturalHeight === 1;
}

function shownImages(live: Document): ReadonlyMap<string, ShownImage> {
  const shown = new Map<string, ShownImage>();

  for (const [position, image] of [...live.images].entries()) {
    const selected = image.currentSrc;

    if (!/^https?:/u.test(selected) || isBlank(image)) continue;

    const picture = { selected, position };

    for (const address of candidatesOf(image, live.baseURI)) {
      if (!shown.has(address)) shown.set(address, picture);
    }
  }

  return shown;
}

function showSelected(image: Element, selected: string): void {
  image.setAttribute("src", selected);

  for (const name of SELECTION_ATTRIBUTES) image.removeAttribute(name);

  for (const source of image.closest("picture")?.querySelectorAll("source") ?? []) {
    source.remove();
  }
}

function showSelectedImages(
  content: Document,
  shown: ReadonlyMap<string, ShownImage>,
  base: string,
): void {
  for (const image of content.querySelectorAll("img")) {
    let match: ShownImage | undefined;

    for (const address of candidatesOf(image, base)) {
      const found = shown.get(address);

      if (found !== undefined && (match === undefined || found.position < match.position)) {
        match = found;
      }
    }

    if (match !== undefined) showSelected(image, match.selected);
  }
}

function extractedFrom(live: Document, url: string) {
  const cloneNode = live.cloneNode.bind(live);
  const hasShadowRoots = [...live.querySelectorAll("*")].some(({ shadowRoot }) => shadowRoot);

  Object.defineProperty(live, "cloneNode", {
    configurable: true,
    value: (subtree?: boolean) => {
      const copy = cloneNode(subtree);

      if (copy instanceof Document) {
        markRowEnds(copy);
        nameBoxes(copy);
        keepShortEnds(copy, !hasShadowRoots);
        repairNotes(copy, live.baseURI);
        renameContentParts(copy, live.baseURI);
      }

      return copy;
    },
  });

  try {
    return new Defuddle(live, { url }).parse();
  } finally {
    Reflect.deleteProperty(live, "cloneNode");
  }
}

export function capturePage(live: Document): CapturedPage {
  const url = live.location.href;
  const shown = shownImages(live);
  const extracted = extractedFrom(live, url);
  const content = new DOMParser().parseFromString(extracted.content, "text/html");

  replaceMedia(content, live.baseURI);
  showSelectedImages(content, shown, live.baseURI);
  unwrapLayoutTables(content);
  fillTableSpans(content);
  joinTeaserLinks(content);

  return {
    url,
    markdown: createMarkdownContent(content.body.innerHTML, url),
    title: live.title.trim() === "" ? extracted.title : live.title,
    author: extracted.author,
    published: extracted.published,
  };
}
