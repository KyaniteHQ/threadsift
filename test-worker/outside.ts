const PARAGRAPH = "A saved sentence about the quokka that the article keeps. ".repeat(40);

const ARTICLE = `<html><head><title>A quokka article</title></head><body><article><h1>A quokka article</h1><p>${PARAGRAPH}</p></article></body></html>`;

const received: Array<{ url: string; authorization: string | null }> = [];

export function answerFromOutside(request: Request): Response {
  const url = new URL(request.url);
  const authorization = request.headers.get("authorization");

  if (url.host === "recorder.test") return Response.json(received);

  received.push({ url: request.url, authorization });

  if (url.host === "article.test") {
    return new Response(ARTICLE, { headers: { "content-type": "text/html; charset=utf-8" } });
  }

  if (url.host === "x-api.test" && authorization === "Bearer redirected-token") {
    return new Response(null, {
      status: 302,
      headers: { location: "https://elsewhere.test/credits" },
    });
  }

  if (url.host === "x-api.test" && authorization === "Bearer unreachable-token") {
    return new Response("error code: 1016", { status: 530 });
  }

  return new Response("No test host answers this request.", { status: 500 });
}
