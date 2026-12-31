import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { z } from "zod";

import { loggable, report } from "../core/kernel/failure-log.ts";
import { access } from "./access.ts";
import { accessRefusals, gated, noContent } from "./openapi.ts";
import { REPORTS_PATH } from "./web-headers.ts";

const OWNER = access("owner", { cache: "no-store" });

const LOGGED_AT_ONCE = 10;

const BrowserReportSchema = z.object({
  type: z.string(),
  url: z.string().default(""),
  body: z
    .object({
      effectiveDirective: z.string().nullish(),
      featureId: z.string().nullish(),
      id: z.string().nullish(),
      reason: z.string().nullish(),
      blockedURL: z.string().nullish(),
      sourceFile: z.string().nullish(),
      lineNumber: z.number().nullish(),
    })
    .nullish()
    .transform((body) => body ?? {}),
});

type BrowserReport = z.output<typeof BrowserReportSchema>;

const EXTENSION = /^[a-z-]+-extension\b/u;

function pathOf(address: string): string {
  return URL.parse(address)?.pathname ?? "";
}

function fromExtension({ body: { sourceFile } }: BrowserReport): boolean {
  return EXTENSION.test(sourceFile ?? "");
}

function logReport({ type, url, body }: BrowserReport): void {
  report("browser-report", {
    type: loggable(type),
    about: loggable(body.effectiveDirective ?? body.featureId ?? body.id ?? body.reason ?? ""),
    blocked: loggable(body.blockedURL ?? ""),
    page: loggable(pathOf(url)),
    source: loggable(pathOf(body.sourceFile ?? "")),
    line: body.lineNumber ?? null,
  });
}

const browserReportRoute = createRoute({
  method: "post",
  path: REPORTS_PATH,
  ...gated(OWNER, "Writes what the browser reports about the app's pages to the log."),
  request: {
    body: {
      required: true,
      content: { "application/reports+json": { schema: z.array(BrowserReportSchema) } },
    },
  },
  responses: { ...accessRefusals(OWNER), 204: noContent("The reports are in the log.") },
});

export function registerBrowserReportRoute(app: OpenAPIHono): void {
  app.openapi(browserReportRoute, (c) => {
    const reports = c.req.valid("json").filter((sent) => !fromExtension(sent));

    for (const sent of reports.slice(0, LOGGED_AT_ONCE)) logReport(sent);

    return c.body(null, 204);
  });
}
