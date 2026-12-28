import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { expect, it } from "vitest";

import { checkAnswers } from "./declared-answers.ts";

const ROUTE = createRoute({
  method: "get",
  path: "/api/notes/{id}",
  request: { params: z.object({ id: z.string() }) },
  responses: { 200: { description: "The Note" } },
});

it("fails a request that is answered with a status the served document leaves out", async () => {
  const app = new OpenAPIHono();

  app.openapi(ROUTE, (context) => context.body(null, context.req.param("id") === "1" ? 200 : 404));
  checkAnswers(app, false);

  expect((await app.request("/api/notes/1")).status).toBe(200);
  await expect(app.request("/api/notes/2")).rejects.toThrow(
    /declares no 404 for GET \/api\/notes\/\{id\}/u,
  );
});
