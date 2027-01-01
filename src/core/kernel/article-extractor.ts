import { DefuddleClass, createMarkdownContent } from "defuddle/node";
import { parseHTML } from "linkedom";

import { joinTeaserLinks } from "../contract/article-links.ts";

const refuseRequests: typeof globalThis.fetch = () =>
  Promise.reject(new Error("an extractor may not make requests"));

export async function extractArticle(document: Document, url: string) {
  const defuddle = new DefuddleClass(document, { url, useAsync: false, fetch: refuseRequests });
  const article = await defuddle.parseAsync();
  const { document: content } = parseHTML(`<html><body>${article.content}</body></html>`);
  const html = joinTeaserLinks(content) ? content.body.innerHTML : article.content;

  return { ...article, contentMarkdown: createMarkdownContent(html, url) };
}
