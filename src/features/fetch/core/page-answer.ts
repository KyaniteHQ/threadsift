import { articleWordCount } from "../../../core/contract/text-projection.ts";
import type { ArticleReading } from "../../../core/kernel/article.ts";
import type {
  PageAnswer,
  PageRequest,
  RequestsAnswering,
} from "../../../core/kernel/page-reader.ts";

export function answerPage(request: Readonly<RequestsAnswering<string>>): Promise<string>;
export function answerPage(request: Readonly<RequestsAnswering<number>>): Promise<number>;
export function answerPage(
  request: Readonly<RequestsAnswering<ArticleReading>>,
): Promise<ArticleReading>;
export function answerPage(request: Readonly<PageRequest>): Promise<PageAnswer>;
export async function answerPage(request: Readonly<PageRequest>): Promise<PageAnswer> {
  const { readArticle, readSuppliedPage, readTitle } =
    await import("../../../core/kernel/article.ts");

  switch (request.kind) {
    case "title":
      return readTitle(request.html);
    case "article":
      return readArticle(request.html, request.url);
    case "page":
      return readSuppliedPage(request.page);
    case "words":
      return articleWordCount(request.markdown);
    default: {
      const exhaustive: never = request;

      throw new Error(JSON.stringify(exhaustive));
    }
  }
}
