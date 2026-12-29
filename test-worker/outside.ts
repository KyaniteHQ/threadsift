const PARAGRAPH = "A saved sentence about the quokka that the article keeps. ".repeat(40);

const ARTICLE = `<html><head><title>A quokka article</title></head><body><article><h1>A quokka article</h1><p>${PARAGRAPH}</p></article></body></html>`;

const received: Array<{
  method: string;
  url: string;
  authorization: string | null;
  length: string | null;
}> = [];

const stored = new Map<string, string>();

async function answerFromBucket(request: Request): Promise<Response> {
  if (request.method === "PUT") {
    stored.set(request.url, String((await request.arrayBuffer()).byteLength));

    return new Response(null);
  }

  const length = stored.get(request.url);

  return length === undefined
    ? new Response(null, { status: 404 })
    : new Response(null, { headers: { "content-length": length } });
}

export function answerFromOutside(request: Request): Promise<Response> | Response {
  const url = new URL(request.url);
  const authorization = request.headers.get("authorization");

  if (url.host === "recorder.test") return Response.json(received);

  received.push({
    method: request.method,
    url: request.url,
    authorization,
    length: request.headers.get("content-length"),
  });

  if (url.host === "bucket.test") return answerFromBucket(request);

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
