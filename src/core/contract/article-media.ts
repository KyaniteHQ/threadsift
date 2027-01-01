import { webUrlOf } from "./addresses.ts";
import { embedLinkOf } from "./article-embed-links.ts";

const SOURCE_ATTRIBUTES = ["src", "data-src", "data-lazy-src"] as const;

export function baseOf(document: Document, url: string): string {
  const declared = document.querySelector("base[href]")?.getAttribute("href");
  const base = declared === null || declared === undefined ? null : URL.parse(declared, url);

  return base?.href ?? url;
}

function webUrl(source: string | null, base: string): string | null {
  return source === null || source === "" ? null : (webUrlOf(source, base)?.href ?? null);
}

function urlsOf(element: Element, base: string): ReadonlyArray<string> {
  const sources = [element, ...element.querySelectorAll("source")];
  const urls = new Set<string>();

  for (const source of sources) {
    const url = SOURCE_ATTRIBUTES.map((name) => webUrl(source.getAttribute(name), base)).find(
      (found) => found !== null,
    );

    if (url !== undefined) urls.add(url);
  }

  return [...urls];
}

function linksOf(element: Element, base: string): ReadonlyArray<string> {
  const urls = urlsOf(element, base);

  return element.tagName.toLowerCase() === "iframe"
    ? urls.map((url) => embedLinkOf(url) ?? url)
    : urls;
}

function paragraphOf(document: Document, url: string): Element {
  const paragraph = document.createElement("p");
  const anchor = document.createElement("a");

  anchor.setAttribute("href", url);
  anchor.textContent = url;
  paragraph.append(anchor);

  return paragraph;
}

export function replaceMedia(document: Document, base: string): void {
  for (const element of document.querySelectorAll("video, audio, iframe")) {
    element.replaceWith(...linksOf(element, base).map((url) => paragraphOf(document, url)));
  }
}
