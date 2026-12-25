import { FOOTNOTE_LABEL } from "../../../src/core/contract/projection-markers.ts";

const HEADING_TAGS = { h4: 2, h5: 3, h6: 4 } as const;

export type HeadingTag = keyof typeof HEADING_TAGS;

export type HeadingLevel = (typeof HEADING_TAGS)[HeadingTag];

export interface PostHeading {
  readonly index: number;
  readonly level: HeadingLevel;
  readonly title: string;
}

export type ReportHeadings = (headings: ReadonlyArray<PostHeading>) => void;

export const HEADING_LEVELS: ReadonlyArray<HeadingLevel> = Object.values(HEADING_TAGS);

export const NO_HEADINGS: ReadonlyArray<PostHeading> = [];

const LEVEL_OF: ReadonlyMap<string, HeadingLevel> = new Map(Object.entries(HEADING_TAGS));

const DRAWN = Object.keys(HEADING_TAGS)
  .map((tag) => `${tag}.h:not([${FOOTNOTE_LABEL}])`)
  .join(", ");

const ELEMENT_NAMES: ReadonlySet<string> = new Set(
  `address article aside footer header hgroup main nav section h1 h2 h3 h4 h5 h6 blockquote dd div
  dl dt figcaption figure hr li ol p pre ul a abbr b bdi bdo br cite code data dfn em i kbd mark q rp
  rt ruby s samp small span strong sub sup time u var wbr audio img track video picture source del ins
  caption col colgroup table tbody td tfoot th thead tr details summary svg path center font`.split(
    /\s+/u,
  ),
);

const TAG_START = /\/?([a-z][a-z0-9]*)(?=>|\/|\s+[A-Za-z_:/>])/uy;

const NOT_A_TAG = -1;

const UNTERMINATED = -2;

const SPACES = /\s+/gu;

function tagEnd(text: string, open: number): number {
  TAG_START.lastIndex = open + 1;

  const name = TAG_START.exec(text)?.[1];

  if (name === undefined || !ELEMENT_NAMES.has(name)) return NOT_A_TAG;

  let quote = "";

  for (let at = TAG_START.lastIndex; at < text.length; at += 1) {
    const char = text.charAt(at);

    if (quote !== "") {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === ">") {
      return at + 1;
    }
  }

  return UNTERMINATED;
}

function headingLabel(text: string): string {
  const kept: Array<string> = [];
  let from = 0;
  let open = text.indexOf("<");

  while (open !== -1) {
    const end = tagEnd(text, open);

    if (end === UNTERMINATED) break;

    if (end === NOT_A_TAG) {
      open = text.indexOf("<", open + 1);
    } else {
      kept.push(text.slice(from, open));
      from = end;
      open = text.indexOf("<", end);
    }
  }

  kept.push(text.slice(from));

  return kept.join("").replaceAll(SPACES, " ").trim();
}

export function postHeadingElements(post: Element | null): ReadonlyArray<HTMLElement> {
  return post === null ? [] : [...post.querySelectorAll<HTMLElement>(DRAWN)];
}

export function postHeadingsIn(post: Element): ReadonlyArray<PostHeading> {
  return postHeadingElements(post).flatMap((heading, index) => {
    const level = LEVEL_OF.get(heading.localName);
    const title = headingLabel(heading.textContent);

    return level === undefined || title === "" ? [] : [{ index, level, title }];
  });
}
