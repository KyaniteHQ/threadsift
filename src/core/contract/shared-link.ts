const LINKS = /https?:\/\/(?:(?!(?:[,;，、]|\]\()https?:\/\/)[^\s"<>])+/giu;

const PUNCTUATION: ReadonlySet<string> = new Set(".,;:!?'\"`”’“‘»›…。，、；：");

const OPENING: ReadonlyMap<string, string> = new Map([
  [")", "("],
  ["]", "["],
  ["}", "{"],
  ["）", "（"],
  ["」", "「"],
  ["』", "『"],
  ["】", "【"],
  ["》", "《"],
]);

interface SharedFields {
  readonly title: string;
  readonly text: string;
  readonly url: string;
}

export type SharedContent =
  | { readonly kind: "link"; readonly url: string }
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "empty" };

function withoutTrailing(link: string): string {
  const unopened = new Map(
    Array.from(OPENING, ([closing, opening]) => [
      closing,
      link.split(closing).length - link.split(opening).length,
    ]),
  );
  let end = link.length;

  for (; end > 0; end -= 1) {
    const last = link.charAt(end - 1);
    const extra = unopened.get(last) ?? 0;

    if (!PUNCTUATION.has(last) && extra <= 0) break;

    unopened.set(last, extra - 1);
  }

  return link.slice(0, end);
}

export function linksIn(field: string): ReadonlyArray<string> {
  return Array.from(field.matchAll(LINKS), ([link]) => withoutTrailing(link));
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
