import { parseHTML } from "linkedom";
import { z } from "zod";

import { baseOf, replaceMedia } from "../contract/article-media.ts";
import { fillTableSpans } from "../contract/article-tables.ts";
import { collapsed } from "../contract/format.ts";
import {
  MAX_ARTICLE_DEPTH,
  MAX_ARTICLE_TABLE_REREADS,
  MAX_ARTICLE_TITLE,
  MIN_ARTICLE_WORDS,
} from "../contract/limits.ts";
import { shortened } from "../contract/shortened.ts";
import type { SuppliedPage } from "../contract/supplied-page.ts";
import { articleWordCount, projectWithTree } from "../contract/text-projection.ts";
import { wordCount } from "../contract/word-count.ts";
import { MarkdownImageSchema, imagesIn, imagesInTree } from "./markdown-images.ts";
import type { MarkdownNode } from "./markdown-images.ts";
import { PageUnreadable } from "./page-unreadable.ts";

const ArticleReadingSchema = z.object({
  title: z.string(),
  author: z.string().nullable(),
  words: z.number(),
  postText: z.string(),
  postedAt: z.number().nullable(),
  images: z.array(MarkdownImageSchema).readonly(),
});

export type ArticleReading = z.infer<typeof ArticleReadingSchema>;

const PublishedSchema = z.union([
  z.iso.datetime({ offset: true }).transform((value) => Date.parse(value)),
  z.iso.datetime({ offset: true, precision: -1 }).transform((value) => Date.parse(value)),
  z.iso.date().transform((value) => Date.parse(`${value}T00:00:00Z`)),
]);

const OFFSET_WITHOUT_COLON = /(?<=T.*[+-]\d{2})(?=\d{2}$)/u;

const SECOND_DATE = /, \d{4}-.*$/u;

const DATE_WITH_SLASHES = /^(?<year>\d{4})\/(?<month>\d{2})\/(?<day>\d{2})$/u;

const SPACED_TIME =
  /^(?<date>[\d-]{10}) (?<time>[\d:.]{5,}) ?(?<offset>[+-]\d{2}:?\d{2}|Z)(?: UTC)?$/u;

function isoForm(published: string): string {
  return published
    .replaceAll(/[٠-٩۰-۹]/gu, (digit) => String((digit.codePointAt(0) ?? 0) % 16))
    .replace(SECOND_DATE, "")
    .replace(DATE_WITH_SLASHES, "$<year>-$<month>-$<day>")
    .replace(SPACED_TIME, "$<date>T$<time>$<offset>")
    .replace(OFFSET_WITHOUT_COLON, ":");
}

function postedAtOf(published: string): number | null {
  const parsed = PublishedSchema.safeParse(isoForm(published));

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

const CDATA = /^<!\[CDATA\[(?<text>.*)\]\]>$/u;

function titleIn(document: Document): string {
  const title = collapsed(firstTitle(document)?.textContent ?? "");
  const text = CDATA.exec(title)?.groups?.["text"];

  return shortened(text === undefined ? title : collapsed(text), MAX_ARTICLE_TITLE);
}

export function readTitle(html: string): string {
  return titleIn(parseHTML(html).document);
}

interface Parts extends Readonly<
  Pick<ArticleReading, "title" | "postText" | "words" | "postedAt">
> {
  readonly author: string;
  readonly tree?: MarkdownNode | undefined;
}

const ACCOUNT_NUMBER = /^\d{5,}$/u;

function assembled({
  title,
  author,
  postText,
  words,
  postedAt,
  tree,
}: Readonly<Parts>): ArticleReading {
  const isArticle = words >= MIN_ARTICLE_WORDS;
  const images = isArticle ? (tree === undefined ? imagesIn(postText) : imagesInTree(tree)) : [];
  const trimmedAuthor = author.trim();
  const isNamed = trimmedAuthor !== "" && !ACCOUNT_NUMBER.test(trimmedAuthor);

  return {
    title,
    author: isNamed ? trimmedAuthor : null,
    words,
    postText,
    postedAt,
    images,
  };
}

export interface StructureLimits {
  readonly totalDepth: number;
  readonly images: number;
}

const NO_STRUCTURE_LIMITS: StructureLimits = {
  totalDepth: Number.POSITIVE_INFINITY,
  images: Number.POSITIVE_INFINITY,
};

function checkNestedTables(document: Document, most: number): void {
  let reread = 0;

  for (const table of document.querySelectorAll("table table")) {
    reread += table.innerHTML.length;

    if (reread > most) throw new PageUnreadable();
  }
}

function checkPageStructure(document: Document, limits: StructureLimits): void {
  let images = 0;
  let totalDepth = 0;

  function visit(parent: Document | Element, depth: number): void {
    for (
      let element = parent.firstElementChild;
      element !== null;
      element = element.nextElementSibling
    ) {
      totalDepth += depth;
      if (element.localName.toLowerCase() === "img") images += 1;

      if (depth > MAX_ARTICLE_DEPTH || totalDepth > limits.totalDepth || images > limits.images) {
        throw new PageUnreadable();
      }

      visit(element, depth + 1);
    }
  }

  visit(document, 1);
}

export async function readArticle(
  html: string,
  url: string,
  limits: StructureLimits = NO_STRUCTURE_LIMITS,
): Promise<ArticleReading> {
  const { document } = parseHTML(html);
  checkPageStructure(document, limits);
  checkNestedTables(document, html.length * MAX_ARTICLE_TABLE_REREADS);

  const pageTitle = titleIn(document);

  replaceMedia(document, baseOf(document, url));
  fillTableSpans(document);

  const { extractArticle } = await import("./article-extractor.ts");
  const result = await extractArticle(document, url);

  return assembled({
    title: pageTitle === "" ? shortened(collapsed(result.title), MAX_ARTICLE_TITLE) : pageTitle,
    author: result.author,
    postText: (result.contentMarkdown ?? "").trim(),
    words: result.wordCount,
    postedAt: postedAtOf(result.published),
  });
}

export function readSuppliedPage(page: SuppliedPage): ArticleReading {
  const postText = page.markdown.trim();
  const parsed = postText.includes("![") ? projectWithTree(postText) : undefined;

  return assembled({
    title: collapsed(page.title),
    author: page.author ?? "",
    postText,
    words: parsed === undefined ? articleWordCount(postText) : wordCount(parsed.text),
    tree: parsed?.tree,
    postedAt: postedAtOf(page.published ?? ""),
  });
}
