import { Defuddle } from "defuddle/node";

const refuseRequests: typeof globalThis.fetch = () =>
  Promise.reject(new Error("an extractor may not make requests"));

export function extractArticle(document: Document, url: string) {
  return Defuddle(document, url, {
    separateMarkdown: true,
    useAsync: false,
    fetch: refuseRequests,
  });
}
