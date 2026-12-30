const LINKS = /https?:\/\/(?:(?!,https?:\/\/)[^\s"<>])+/giu;

const TRAILING_PUNCTUATION = /(?<![.,;:!?)\]}'"])[.,;:!?)\]}'"]+$/u;

interface SharedFields {
  readonly title: string;
  readonly text: string;
  readonly url: string;
}

export type SharedContent =
  | { readonly kind: "link"; readonly url: string }
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "empty" };

export function linksIn(field: string): ReadonlyArray<string> {
  return Array.from(field.matchAll(LINKS), ([link]) => link.replace(TRAILING_PUNCTUATION, ""));
}

export function sharedContentOf({ title, text, url }: Readonly<SharedFields>): SharedContent {
  const link = [url, text, title]
    .map((field) => linksIn(field)[0])
    .find((found) => found !== undefined);

  if (link !== undefined) {
    return { kind: "link", url: link };
  }

  const words = [text, url, title].map((field) => field.trim()).find((field) => field !== "");

  return words === undefined ? { kind: "empty" } : { kind: "text", text: words };
}
