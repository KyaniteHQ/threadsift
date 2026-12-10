import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import {
  XReaderInputSchema,
  XSettingsViewSchema,
} from "../../../core/contract/x-settings-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import { jsonBody, jsonRequest, accessNote, accessRefusals } from "../../../http/openapi.ts";
import { chooseXReader, readXSettings } from "../core/x-settings.ts";

const OWNER = access("owner");

const readRoute = createRoute({
  method: "get",
  path: "/api/settings/x",
  middleware: OWNER,
  description: accessNote(OWNER),
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      XSettingsViewSchema,
      "Which reader the owner chose for X links (`reader`: `auto`, `grok-bot` or `x-api`), the state of the Grok Bot (`bot`: `ready`, `not-configured`, `secret-missing` or `refused`), whether an X API Bearer token is saved (`api`: `none`, `saved` or `unreadable`), and which reader `auto` uses now and why (`auto.reader` and `auto.because`: `bot-ready`, `api-token-saved` or `no-reader`). With `auto`, a ready Grok Bot reads X links, otherwise the X API when its token is saved, otherwise the link stays Link-only. The X API spends the owner's X credit.",
    ),
  },
});

const saveRoute = createRoute({
  method: "put",
  path: "/api/settings/x",
  middleware: OWNER,
  description: accessNote(OWNER),
  request: { body: jsonRequest(XReaderInputSchema) },
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      XSettingsViewSchema,
      "The settings after the change. The chosen reader alone reads an X link; when it cannot be used, the Item stays Link-only with a note that names the cause, and no other reader is tried. A Paste that carries the thread as `content` ignores the choice. The change applies to fetches that start after it.",
    ),
  },
});

export function registerXRoutes(app: OpenAPIHono, ports: Ports): void {
  app.openapi(readRoute, async (c) => c.json(await readXSettings(ports), 200));
  app.openapi(saveRoute, async (c) =>
    c.json(await chooseXReader(ports, c.req.valid("json").reader), 200),
  );
}
