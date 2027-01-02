import { DefuddleClass, createMarkdownContent } from "defuddle/node";
import { parseHTML } from "linkedom";

import { joinTeaserLinks } from "../contract/article-links.ts";
import { unwrapLayoutTables } from "../contract/article-tables.ts";

const refuseRequests: typeof globalThis.fetch = () =>
  Promise.reject(new Error("an extractor may not make requests"));

export async function extractArticle(document: Document, url: string) {
  const defuddle = new DefuddleClass(document, { url, useAsync: false, fetch: refuseRequests });
  const article = await defuddle.parseAsync();
  const { document: content } = parseHTML(`<html><body>${article.content}</body></html>`);
  const hasLayoutTables = unwrapLayoutTables(content);
  const hasTeasers = joinTeaserLinks(content);
  const html = hasLayoutTables || hasTeasers ? content.body.innerHTML : article.content;

  return { ...article, contentMarkdown: createMarkdownContent(html, url) };
}
