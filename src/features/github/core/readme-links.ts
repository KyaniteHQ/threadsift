import remarkParse from "remark-parse";
import { unified } from "unified";
import type { Data, Plugin } from "unified";

import { GFM_PLUGINS } from "../../../core/contract/gfm-markdown.ts";
import type { RepositoryRef } from "../../../core/contract/repository-ref.ts";

const SITE = "https://github.com";

const ABSOLUTE = /^(?:[a-z][\d+.a-z-]*:|\/\/|#|$)/iu;

const ESCAPED = { "(": "%28", ")": "%29", "|": "%7C" } as const;

interface Destination {
  readonly start: number;
  readonly end: number;
  readonly url: string;
}

type Extension = Exclude<
  NonNullable<Data["fromMarkdownExtensions"]>[number],
  ReadonlyArray<unknown>
>;
type Handle = NonNullable<NonNullable<Extension["exit"]>[string]>;

function destinationsIn(markdown: string): ReadonlyArray<Destination> {
  const found: Array<Destination> = [];

  const taken: Handle = function taken({ start, end }) {
    const node = this.stack.at(-1);

    if (node?.type !== "link" && node?.type !== "image" && node?.type !== "definition") return;
    if (node.type === "image" && node.alt === "") return;

    found.push({ start: start.offset, end: end.offset, url: node.url });
  };

  const collected: Plugin = function collected() {
    const data = this.data();

    data.fromMarkdownExtensions ??= [];
    data.fromMarkdownExtensions.push({
      exit: { resourceDestination: taken, definitionDestination: taken },
    });
  };

  unified().use(remarkParse).use(GFM_PLUGINS).use(collected).parse(markdown);

  return found;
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

    const address = url.startsWith("/")
      ? URL.parse(`.${url}`, files)
      : URL.parse(url, files + encoded(path));

    return address?.origin === SITE
      ? Object.entries(ESCAPED).reduce(
          (href, [mark, code]) => href.replaceAll(mark, code),
          address.href,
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
