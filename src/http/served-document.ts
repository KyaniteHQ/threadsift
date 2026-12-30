import type { OpenAPIHono } from "@hono/zod-openapi";
import { z } from "zod";

import { DEMO_REFUSAL } from "../core/contract/error-wire.ts";
import { demoReadOf } from "./access.ts";

export const API_V1 = "/api/v1";

const INFO = {
  openapi: "3.1.0",
  info: { title: "Threadsift", version: "1" },
} as const;

const JSON_PATTERNS = /"pattern":"((?:[^"\\]|\\.)*)"/gu;

const REGEX_SYNTAX = /[.*+?^${}()|[\]\\]/gu;

const SOURCES = new WeakMap<z.ZodType, ReadonlyArray<string>>();

function registeredSchemas(app: OpenAPIHono) {
  return app.openAPIRegistry.definitions.flatMap((definition) => {
    if (definition.type !== "route") return [];

    const { request = {}, responses } = definition.route;

    const contents = [
      request.body?.content ?? {},
      ...Object.values(responses).map((response) =>
        "content" in response ? (response.content ?? {}) : {},
      ),
    ];

    return [
      request.params,
      request.query,
      ...contents.flatMap((content) =>
        Object.values(content).map((media) =>
          media !== undefined && "schema" in media ? media.schema : undefined,
        ),
      ),
    ].filter((schema) => schema instanceof z.ZodType);
  });
}

function sourcesOf(app: OpenAPIHono): ReadonlyArray<string> {
  const sources = new Set<string>();

  for (const schema of new Set(registeredSchemas(app))) {
    const known =
      SOURCES.get(schema) ??
      (["input", "output"] as const).flatMap((io) =>
        [
          ...JSON.stringify(z.toJSONSchema(schema, { io, unrepresentable: "any" })).matchAll(
            JSON_PATTERNS,
          ),
        ].flatMap(([, source = ""]) => source),
      );

    SOURCES.set(schema, known);

    for (const source of known) sources.add(source);
  }

  return [...sources];
}

const DEMO_REFUSALS = {
  403: {
    description: DEMO_REFUSAL,
    content: {
      "application/json": {
        schema: {
          type: "object",
          properties: {
            error: { type: "string", const: DEMO_REFUSAL },
          },
          required: ["error"],
        },
      },
    },
  },
} as const;

export function servedDocument(app: OpenAPIHono, demo = false, under = `${API_V1}/`): string {
  const document = app.getOpenAPI31Document(INFO);

  document.paths = Object.fromEntries(
    Object.entries(document.paths ?? {}).filter(([path]) => path.startsWith(under)),
  );

  if (demo) {
    const publicGets = new Set(
      app.routes
        .filter((route) => route.method === "GET" && demoReadOf(route.handler))
        .map((route) => route.path.replaceAll(/\/:([^/]+)/gu, "/{$1}")),
    );
    for (const [path, methods] of Object.entries(document.paths ?? {})) {
      for (const method of [
        "get",
        "head",
        "put",
        "post",
        "delete",
        "patch",
        "options",
        "trace",
      ] as const) {
        const operation = methods?.[method];
        if (operation === undefined) continue;
        if (method === "get" && publicGets.has(path)) {
          operation.description = "Anyone can read this route on the demo Instance.";
          delete operation.responses?.["401"];
          delete operation.responses?.["403"];
        } else {
          operation.description = "The demo Instance refuses this operation.";
          operation.responses = DEMO_REFUSALS;
        }
      }
    }
  }
  const text = JSON.stringify(document);
  const sources = sourcesOf(app).map((source) => source.replaceAll(REGEX_SYNTAX, String.raw`\$&`));

  if (sources.length === 0) return text;

  const flagged = new RegExp(`"pattern":"(${sources.join("|")})\\/[dgimsuvy]+"`, "gu");

  return text.replaceAll(flagged, '"pattern":"$1"');
}
