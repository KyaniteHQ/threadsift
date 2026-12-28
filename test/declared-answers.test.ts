import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { expect, it } from "vitest";

import { checkAnswers } from "./declared-answers.ts";

const ROUTE = createRoute({
  method: "get",
  path: "/api/notes/{id}",
  request: { params: z.object({ id: z.string() }) },
  responses: { 200: { description: "The Note" } },
});

function answering(path: string, declared: 200 | 204, answered: 200 | 204 | 409 | 500) {
  const app = new OpenAPIHono();
  const route = createRoute({
    method: "get",
    path,
    responses: { [declared]: { description: "Declared" } },
  });

  app.openapi(route, (context) => context.body(null, answered));

  return { app, expectFault: checkAnswers(app, false) };
}

it("fails a request that is answered with a status the served document leaves out", async () => {
  const app = new OpenAPIHono();

  app.openapi(ROUTE, (context) => context.body(null, context.req.param("id") === "1" ? 200 : 404));
  checkAnswers(app, false);

  expect((await app.request("/api/notes/1")).status).toBe(200);
  await expect(app.request("/api/notes/2")).rejects.toThrow(
    /declares no 404 for GET \/api\/notes\/\{id\}/u,
  );
});

it("fails an internal error that the document leaves out", async () => {
  await expect(answering("/api/a", 200, 500).app.request("/api/a")).rejects.toThrow(
    /declares no 500/u,
  );
});

it("allows one internal error for each fault that a test injects", async () => {
  const { app, expectFault } = answering("/api/a", 200, 500);
  expectFault();

  expect((await app.request("/api/a")).status).toBe(500);
  await expect(app.request("/api/a")).rejects.toThrow(/declares no 500/u);
});

it("judges each app by its own routes and responses", async () => {
  expect((await answering("/api/a", 200, 200).app.request("/api/a")).status).toBe(200);
  await expect(answering("/api/b", 200, 409).app.request("/api/b")).rejects.toThrow(
    /declares no 409/u,
  );
  await expect(answering("/api/a", 204, 200).app.request("/api/a")).rejects.toThrow(
    /declares no 200/u,
  );
});

it("reads an escaped path as the router does", async () => {
  await expect(answering("/api/session", 200, 409).app.request("/api/%73ession")).rejects.toThrow(
    /declares no 409 for GET \/api\/session/u,
  );
});
