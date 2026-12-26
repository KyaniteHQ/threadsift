import { pageReaderOver } from "../../core/kernel/page-reader.ts";
import type { PageReader } from "../../core/kernel/page-reader.ts";
import { answerPage } from "../../features/fetch/core/page-answer.ts";

const MAX_HTML_BYTES = 900 * 1024;

const MAX_HTML_TAGS = 60_000;

const TITLE_ONLY = {
  author: null,
  words: 0,
  postText: "",
  postedAt: null,
  videos: [],
  images: [],
} as const;

const reader = pageReaderOver(MAX_HTML_BYTES, { ask: answerPage });

function withinTags(html: string): string {
  let end = -1;

  for (let tags = 0; tags <= MAX_HTML_TAGS; tags += 1) {
    end = html.indexOf("<", end + 1);

    if (end === -1) return html;
  }

  return html.slice(0, end);
}

export const workerPageReader: PageReader = {
  ...reader,
  title: (html, deadline) => reader.title(withinTags(html), deadline),
  article: async (html, url, deadline) => {
    const readable = withinTags(html);

    return readable === html
      ? reader.article(html, url, deadline)
      : { ...TITLE_ONLY, title: await reader.title(readable, deadline) };
  },
};
