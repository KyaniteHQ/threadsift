const PARAGRAPH = "A saved sentence about the quokka that the article keeps. ".repeat(40);

const ARTICLE = `<html><head><title>A quokka article</title></head><body><article><h1>A quokka article</h1><p>${PARAGRAPH}</p></article></body></html>`;

const received: Array<{
  method: string;
  url: string;
  authorization: string | null;
  length: string | null;
}> = [];

const REFUSING = new Map([
  ["no-host.test", { status: 530, text: "error code: 1016" }],
  ["down.test", { status: 530, text: "error code: 1033" }],
  ["busy.test", { status: 503, text: "Busy." }],
]);

const stored = new Map<string, string>();

const parts = new Map<string, Map<string, number>>();

async function answerOfParts(request: Request, { origin, pathname, searchParams }: URL) {
  const object = `${origin}${pathname}`;
  const { byteLength } = await request.arrayBuffer();

  if (searchParams.has("uploads")) {
    parts.set(object, new Map());

    return new Response("<R><UploadId>an-upload</UploadId></R>");
  }

  const ofObject = parts.get(object);

  if (ofObject === undefined || searchParams.get("uploadId") !== "an-upload") {
    return new Response(null, { status: 404 });
  }

  if (request.method === "PUT") {
    ofObject.set(String(searchParams.get("partNumber")), byteLength);

    return new Response(null, { headers: { etag: `"${String(byteLength)}"` } });
  }

  if (request.method === "POST") {
    stored.set(object, String([...ofObject.values()].reduce((sum, length) => sum + length, 0)));
  }

  return new Response(null);
}

async function answerFromBucket(request: Request): Promise<Response> {
  const url = new URL(request.url);

  if (url.search !== "") return answerOfParts(request, url);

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

  const refused = REFUSING.get(url.host);

  if (refused !== undefined) return new Response(refused.text, { status: refused.status });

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
