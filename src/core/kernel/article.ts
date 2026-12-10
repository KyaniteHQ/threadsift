import { parseHTML } from "linkedom";
import { z } from "zod";

import type { EmbedLink } from "../contract/article-embed-links.ts";
import { baseOf, replaceMedia, retainedVideos } from "../contract/article-media.ts";
import { collapsed } from "../contract/format.ts";
import { MAX_ARTICLE_DEPTH, MAX_ARTICLE_IMAGES, MIN_ARTICLE_WORDS } from "../contract/limits.ts";
import type { SuppliedPage } from "../contract/supplied-page.ts";
import { articleWordCount } from "../contract/text-projection.ts";
import { MarkdownImageSchema, NOTHING_SCANNED, scanMarkdown } from "./markdown-images.ts";
import { PageUnreadable } from "./page-unreadable.ts";

const ArticleReadingSchema = z.object({
  title: z.string(),
  author: z.string().nullable(),
  words: z.number(),
  postText: z.string(),
  postedAt: z.number().nullable(),
  videos: z.array(z.string()).readonly(),
  images: z.array(MarkdownImageSchema).readonly(),
});

export type ArticleReading = z.infer<typeof ArticleReadingSchema>;

const PublishedSchema = z.union([
  z.iso.datetime({ offset: true }).transform((value) => Date.parse(value)),
  z.iso.date().transform((value) => Date.parse(`${value}T00:00:00Z`)),
]);

function postedAtOf(published: string): number | null {
  const parsed = PublishedSchema.safeParse(published);

  return parsed.success ? parsed.data : null;
}

function nextOutside(element: Element): Element | null {
  for (
    let climbing: Element | null = element;
    climbing !== null;
    climbing = climbing.parentElement
  ) {
    if (climbing.nextElementSibling !== null) return climbing.nextElementSibling;
  }

  return null;
}

function firstTitle(document: Document): Element | null {
  let element = document.firstElementChild;

  while (element !== null) {
    const name = element.localName.toLowerCase();

    if (name === "title") return element;

    element =
      name !== "svg" && element.firstElementChild !== null
        ? element.firstElementChild
        : nextOutside(element);
  }

  return null;
}

function titleIn(document: Document): string {
  return collapsed(firstTitle(document)?.textContent ?? "");
}

export function readTitle(html: string): string {
  return titleIn(parseHTML(html).document);
}

interface Parts {
  readonly title: string;
  readonly author: string;
  readonly postText: string;
  readonly words: number;
  readonly postedAt: number | null;
  readonly linked: ReadonlyArray<EmbedLink>;
}

function assembled({
  title,
  author,
  postText,
  words,
  postedAt,
  linked,
}: Readonly<Parts>): ArticleReading {
  const isArticle = words >= MIN_ARTICLE_WORDS;
  const wantsLinks = linked.some(({ video }) => video);
  const scan = isArticle ? scanMarkdown(postText, wantsLinks) : NOTHING_SCANNED;
  const trimmedAuthor = author.trim();

  return {
    title,
    author: trimmedAuthor === "" ? null : trimmedAuthor,
    words,
    postText,
    postedAt,
    videos: retainedVideos(linked, scan.links),
    images: scan.images,
  };
}

function checkPageStructure(document: Document): void {
  let images = 0;

  function visit(parent: Document | Element, depth: number): void {
    for (
      let element = parent.firstElementChild;
      element !== null;
      element = element.nextElementSibling
    ) {
      if (element.localName.toLowerCase() === "img") images += 1;

      if (depth > MAX_ARTICLE_DEPTH || images > MAX_ARTICLE_IMAGES) throw new PageUnreadable();

      visit(element, depth + 1);
    }
  }

  visit(document, 1);
}

export async function readArticle(html: string, url: string): Promise<ArticleReading> {
  const { document } = parseHTML(html);
  checkPageStructure(document);

  const pageTitle = titleIn(document);
  const linked = replaceMedia(document, baseOf(document, url));
  const { extractArticle } = await import("./article-extractor.ts");
  const result = await extractArticle(document, url);

  return assembled({
    title: pageTitle === "" ? collapsed(result.title) : pageTitle,
    author: result.author,
    postText: (result.contentMarkdown ?? "").trim(),
    words: result.wordCount,
    postedAt: postedAtOf(result.published),
    linked,
  });
}

export function readSuppliedPage(page: SuppliedPage): ArticleReading {
  const linked = (page.videos ?? []).flatMap((video) => {
    const url = URL.parse(video)?.href;

    return url === undefined ? [] : [{ url, video: true }];
  });

  const postText = page.markdown.trim();

  return assembled({
    title: collapsed(page.title),
    author: page.author ?? "",
    postText,
    words: articleWordCount(postText),
    postedAt: postedAtOf(page.published ?? ""),
    linked,
  });
}
