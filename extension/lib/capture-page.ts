import Defuddle, { createMarkdownContent } from "defuddle/full";

import { joinTeaserLinks } from "../../src/core/contract/article-links.ts";
import { replaceMedia } from "../../src/core/contract/article-media.ts";
import { fillTableSpans } from "../../src/core/contract/article-tables.ts";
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
  readonly candidates: ReadonlyArray<string>;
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

function shownImages(live: Document): ReadonlyArray<ShownImage> {
  return [...live.images].flatMap((image) =>
    /^https?:/u.test(image.currentSrc) && !isBlank(image)
      ? [{ selected: image.currentSrc, candidates: candidatesOf(image, live.baseURI) }]
      : [],
  );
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
  shown: ReadonlyArray<ShownImage>,
  base: string,
): void {
  for (const image of content.querySelectorAll("img")) {
    const own = candidatesOf(image, base);

    const match = shown.find(({ candidates }) =>
      own.some((address) => candidates.includes(address)),
    );

    if (match !== undefined) showSelected(image, match.selected);
  }
}

export function capturePage(live: Document): CapturedPage {
  const url = live.location.href;
  const shown = shownImages(live);
  const extracted = new Defuddle(live, { url }).parse();
  const content = new DOMParser().parseFromString(extracted.content, "text/html");

  replaceMedia(content, live.baseURI);
  showSelectedImages(content, shown, live.baseURI);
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
