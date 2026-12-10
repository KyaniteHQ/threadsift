import type { ArticleReading } from "../../../core/kernel/article.ts";
import type { PageRequest, RequestsAnswering } from "../../../core/kernel/page-reader.ts";

export function answerPage(request: Readonly<RequestsAnswering<string>>): Promise<string>;
export function answerPage(
  request: Readonly<RequestsAnswering<ArticleReading>>,
): Promise<ArticleReading>;
export function answerPage(request: Readonly<PageRequest>): Promise<string | ArticleReading>;
export async function answerPage(request: Readonly<PageRequest>): Promise<string | ArticleReading> {
  const { readArticle, readSuppliedPage, readTitle } =
    await import("../../../core/kernel/article.ts");

  switch (request.kind) {
    case "title":
      return readTitle(request.html);
    case "article":
      return readArticle(request.html, request.url);
    case "page":
      return readSuppliedPage(request.page);
    default: {
      const exhaustive: never = request;

      throw new Error(JSON.stringify(exhaustive));
    }
  }
}
