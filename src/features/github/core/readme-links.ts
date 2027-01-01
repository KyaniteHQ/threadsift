import remarkParse from "remark-parse";
import { unified } from "unified";
import type { Data, Plugin } from "unified";

import { GFM_PLUGINS } from "../../../core/contract/gfm-markdown.ts";
import type { RepositoryRef } from "../../../core/contract/repository-ref.ts";

const SITE = "https://github.com";

const ABSOLUTE = /^(?:[a-z][\d+.a-z-]*:|\/\/|#|$)/iu;

const TRIMMED = /[\s\p{Cc}]/gu;

const ESCAPED = { "(": "%28", ")": "%29", "|": "%7C", "\\": "%5C" } as const;

const REFERENCE = /&(?=#?[\da-z]+;)/giu;

const BYTE_ORDER_MARK = "\uFEFF";

const WINDOW_UNITS = 16_000;

const BLOCK_MARKS_MAX = 5000;

const MARK = /[\r\n[|]/gu;

const LABEL = String.raw`\[((?:[^[\]\\]|\\[^])+)\]`;

const DEFINED = new RegExp(`${LABEL}:`, "gu");

const UNDESCRIBED = new RegExp(String.raw`!\[\]${LABEL}`, "gu");

interface Destination {
  readonly start: number;
  readonly end: number;
  readonly url: string;
}

interface Labels {
  readonly defined: ReadonlySet<string>;
  readonly undescribed: ReadonlySet<string>;
}

type One<List> = Exclude<NonNullable<List>, ReadonlyArray<unknown>>;
type Syntax = NonNullable<Data["micromarkExtensions"]>[number];
type Construct = One<NonNullable<Syntax["document"]>[string]>;
type Tree = One<NonNullable<Data["fromMarkdownExtensions"]>[number]>;
type Handle = NonNullable<NonNullable<Tree["exit"]>[string]>;

function keysOf(label: RegExp, markdown: string): ReadonlySet<string> {
  return new Set(
    [...markdown.matchAll(label)].map(([, text = ""]) =>
      text.trim().replaceAll(/\s+/gu, " ").toLowerCase().toUpperCase(),
    ),
  );
}

function blocksOf(markdown: string, { defined, undescribed }: Labels) {
  const found: Array<Destination> = [];
  let isSeeded = false;

  const seeded: Construct = {
    tokenize(_effects, _ok, nok) {
      if (!isSeeded) this.parser.defined.push(...defined);
      isSeeded = true;

      return nok;
    },
  };

  const taken: Handle = function taken({ start, end }) {
    const node = this.stack.at(-1);

    if (node?.type !== "link" && node?.type !== "image" && node?.type !== "definition") return;
    if (node.type === "image" && node.alt === "") return;
    if (node.type === "definition" && undescribed.has(node.identifier.toUpperCase())) return;
    if (markdown.startsWith("[^", node.position?.start.offset)) return;

    found.push({ start: start.offset, end: end.offset, url: node.url });
  };

  const collected: Plugin = function collected() {
    const data = this.data();

    data.micromarkExtensions ??= [];
    data.micromarkExtensions.push({ document: { null: seeded } });
    data.fromMarkdownExtensions ??= [];
    data.fromMarkdownExtensions.push({
      exit: { resourceDestination: taken, definitionDestination: taken },
    });
  };

  const { children } = unified().use(remarkParse).use(GFM_PLUGINS).use(collected).parse(markdown);
  const last = children.at(-1)?.position?.start.offset ?? markdown.length;
  const before = markdown.slice(0, last);

  return { found, last: Math.max(before.lastIndexOf("\n"), before.lastIndexOf("\r")) + 1 };
}

function destinationsIn(markdown: string): ReadonlyArray<Destination> {
  const labels = {
    defined: keysOf(DEFINED, markdown),
    undescribed: keysOf(UNDESCRIBED, markdown),
  };
  const all: Array<Destination> = [];
  let from = 0;
  let size = WINDOW_UNITS;

  while (from < markdown.length) {
    if (markdown.startsWith(BYTE_ORDER_MARK, from)) {
      from += 1;
      continue;
    }

    const isLast = from + size >= markdown.length;
    const block = markdown.slice(from, from + size);

    if (size > WINDOW_UNITS && (block.match(MARK)?.length ?? 0) > BLOCK_MARKS_MAX) break;

    const { found, last } = blocksOf(block, labels);
    const until = isLast ? size : last;
    const at = from;

    all.push(
      ...found
        .filter(({ start }) => start < until)
        .map(({ start, end, url }) => ({ start: start + at, end: end + at, url })),
    );
    from += until;
    size = until === 0 ? size * 2 : WINDOW_UNITS;
  }

  return all;
}

function encoded(path: string): string {
  return path
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

export function withGithubLinks(
  readme: string,
  { owner, name }: Readonly<RepositoryRef>,
  path: string,
): string {
  const files = `${SITE}/${encoded(`${owner}/${name}`)}/blob/HEAD/`;

  const addressOf = (url: string): string | null => {
    if (ABSOLUTE.test(url)) return null;

    const kept = url.replaceAll(TRIMMED, (space) => encodeURIComponent(space));
    const address = kept.startsWith("/")
      ? URL.parse(`.${kept}`, files)
      : URL.parse(kept, files + encoded(path));

    return address?.origin === SITE
      ? Object.entries(ESCAPED).reduce(
          (href, [mark, code]) => href.replaceAll(mark, code),
          address.href.replaceAll(REFERENCE, "&amp;"),
        )
      : null;
  };

  let text = "";
  let from = 0;

  for (const { start, end, url } of destinationsIn(readme)) {
    const address = addressOf(url);

    if (address === null) continue;

    text += readme.slice(from, start) + address;
    from = end;
  }

  return text + readme.slice(from);
}
