import type { SuppliedPage } from "../contract/supplied-page.ts";
import type { ArticleReading } from "./article.ts";

interface PageReads {
  readonly title: { readonly input: { readonly html: string }; readonly answer: string };
  readonly article: {
    readonly input: { readonly html: string; readonly url: string };
    readonly answer: ArticleReading;
  };
  readonly words: { readonly input: { readonly markdown: string }; readonly answer: number };
  readonly page: {
    readonly input: { readonly page: SuppliedPage };
    readonly answer: ArticleReading;
  };
}

export type PageRequest = {
  [Kind in keyof PageReads]: { readonly kind: Kind } & PageReads[Kind]["input"];
}[keyof PageReads];

export type PageAnswer = PageReads[keyof PageReads]["answer"];

export type RequestsAnswering<Answer> = {
  [Kind in keyof PageReads]: PageReads[Kind]["answer"] extends Answer
    ? { readonly kind: Kind } & PageReads[Kind]["input"]
    : never;
}[keyof PageReads];

export interface PageSource {
  ask(request: Readonly<RequestsAnswering<string>>, deadline: AbortSignal): Promise<string>;
  ask(request: Readonly<RequestsAnswering<number>>, deadline: AbortSignal): Promise<number>;
  ask(
    request: Readonly<RequestsAnswering<ArticleReading>>,
    deadline: AbortSignal,
  ): Promise<ArticleReading>;
}

export interface PageReader {
  readonly maxHtmlBytes: number;
  readonly readablePart: (html: string) => string;
  readonly title: (html: string, deadline: AbortSignal) => Promise<string>;
  readonly article: (html: string, url: string, deadline: AbortSignal) => Promise<ArticleReading>;
  readonly page: (page: SuppliedPage, deadline: AbortSignal) => Promise<ArticleReading>;
  readonly words: (markdown: string, deadline: AbortSignal) => Promise<number>;
}

interface HtmlLimits {
  readonly bytes: number;
  readonly tags: number;
}

function withinTags(html: string, most: number): string {
  let end = -1;

  for (let tags = 0; tags <= most; tags += 1) {
    end = html.indexOf("<", end + 1);

    if (end === -1) return html;
  }

  return html.slice(0, end);
}

export function pageReaderOver(limits: HtmlLimits, source: Readonly<PageSource>): PageReader {
  return {
    maxHtmlBytes: limits.bytes,
    readablePart: (html) => withinTags(html, limits.tags),
    title: (html, deadline) => source.ask({ kind: "title", html }, deadline),
    article: (html, url, deadline) => source.ask({ kind: "article", html, url }, deadline),
    page: (page, deadline) => source.ask({ kind: "page", page }, deadline),
    words: (markdown, deadline) => source.ask({ kind: "words", markdown }, deadline),
  };
}
