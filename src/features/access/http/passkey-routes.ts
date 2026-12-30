import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Context } from "hono";

import { OwnerKeyProofSchema } from "../../../core/contract/access-wire.ts";
import {
  AddPasskeyChallengeSchema,
  AddPasskeyRequestSchema,
  PASSKEY_CHALLENGE_MINUTES,
  PasskeyChallengeSchema,
  PasskeyListSchema,
  PasskeySignInRequestSchema,
} from "../../../core/contract/passkey-wire.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import { accessRefusals, gated, jsonBody, jsonRequest, noContent } from "../../../http/openapi.ts";
import { IdParamSchema } from "../../../http/route-input.ts";
import { senderOf } from "../../../http/sender.ts";
import { sendSession, sessionIdOf } from "../../../http/session-cookie.ts";
import { refused } from "../core/access-refusal.ts";
import { passkeyOriginOf, passkeyOriginsAt } from "../core/passkey-site.ts";
import {
  addPasskey,
  challengeToAdd,
  challengeToSignIn,
  listPasskeys,
  removePasskey,
  signInWithPasskey,
} from "../core/passkeys.ts";
import { errorBody } from "./access-contract.ts";

const OWNER = access("owner", { cache: "no-store" });
const ANYONE = access("anyone", { cache: "no-store" });
const WITHIN = `within ${String(PASSKEY_CHALLENGE_MINUTES)} minutes`;

const listRoute = createRoute({
  method: "get",
  path: "/api/passkeys",
  ...gated(OWNER),
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      PasskeyListSchema,
      "Every passkey, newest first, and whether passkeys can work at this address.",
    ),
  },
});

const addChallengeRoute = createRoute({
  method: "post",
  path: "/api/passkeys/challenge",
  ...gated(OWNER),
  request: { body: jsonRequest(OwnerKeyProofSchema) },
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(AddPasskeyChallengeSchema, `A challenge that adds one passkey ${WITHIN}.`),
    403: errorBody(
      "The owner key is wrong, passkeys do not work at this address, or the caller used an agent token.",
    ),
  },
});

const addRoute = createRoute({
  method: "post",
  path: "/api/passkeys",
  ...gated(OWNER),
  request: { body: jsonRequest(AddPasskeyRequestSchema) },
  responses: {
    ...accessRefusals(OWNER),
    204: noContent("The passkey is added."),
    403: errorBody(
      "The owner key is wrong, the passkey answer was refused, passkeys do not work at this address, or the caller used an agent token.",
    ),
  },
});

const removeRoute = createRoute({
  method: "delete",
  path: "/api/passkeys/{id}",
  ...gated(OWNER),
  request: { params: IdParamSchema, body: jsonRequest(OwnerKeyProofSchema) },
  responses: {
    ...accessRefusals(OWNER),
    204: noContent("The passkey is gone."),
    403: errorBody("The owner key is wrong, or the caller used an agent token."),
    409: errorBody("The owner key or session changed while this call ran."),
  },
});

const signInChallengeRoute = createRoute({
  method: "post",
  path: "/api/login/passkey/challenge",
  middleware: ANYONE,
  responses: {
    200: jsonBody(PasskeyChallengeSchema, `A challenge that signs in once ${WITHIN}.`),
    403: errorBody("Passkeys do not work at this address."),
    409: errorBody("This Instance has no owner yet."),
  },
});

const signInRoute = createRoute({
  method: "post",
  path: "/api/login/passkey",
  middleware: ANYONE,
  request: { body: jsonRequest(PasskeySignInRequestSchema) },
  responses: {
    204: noContent("The passkey is right and the response sets the session cookie."),
    403: errorBody("The passkey was refused, or passkeys do not work at this address."),
  },
});

export function registerPasskeyRoutes(app: OpenAPIHono, ports: Ports): void {
  const { publicOrigin } = ports.config;
  const originOf = (c: Context) => passkeyOriginOf(senderOf(c), publicOrigin);
  const elsewhere = refused("passkey-elsewhere");

  app.openapi(listRoute, async (c) =>
    c.json(
      {
        usable: passkeyOriginsAt(senderOf(c).urlHost, publicOrigin).length > 0,
        passkeys: await listPasskeys(ports),
      },
      200,
    ),
  );

  app.openapi(addChallengeRoute, async (c) => {
    if (originOf(c) === null) return c.json(elsewhere.body, elsewhere.status);
    const result = await challengeToAdd(
      ports,
      sessionIdOf(c) ?? "",
      c.req.valid("json").currentKey,
    );

    return result.kind === "refused"
      ? c.json(result.body, result.status)
      : c.json({ challenge: result.challenge, known: result.known }, 200);
  });

  app.openapi(addRoute, async (c) => {
    const origin = originOf(c);
    if (origin === null) return c.json(elsewhere.body, elsewhere.status);
    const result = await addPasskey(ports, sessionIdOf(c) ?? "", origin, c.req.valid("json"));

    return result === "added" ? c.body(null, 204) : c.json(result.body, result.status);
  });

  app.openapi(removeRoute, async (c) => {
    const { id } = c.req.valid("param");
    const { currentKey } = c.req.valid("json");
    const result = await removePasskey(ports, sessionIdOf(c) ?? "", id, currentKey);

    return result === "removed" ? c.body(null, 204) : c.json(result.body, result.status);
  });

  app.openapi(signInChallengeRoute, async (c) => {
    if (originOf(c) === null) return c.json(elsewhere.body, elsewhere.status);
    const result = await challengeToSignIn(ports);

    return result.kind === "refused"
      ? c.json(result.body, result.status)
      : c.json({ challenge: result.challenge }, 200);
  });

  app.openapi(signInRoute, async (c) => {
    const origin = originOf(c);
    if (origin === null) return c.json(elsewhere.body, elsewhere.status);
    const result = await signInWithPasskey(ports, origin, c.req.valid("json"));
    if (result.kind === "refused") return c.json(result.body, result.status);
    sendSession(c, result.session);

    return c.body(null, 204);
  });
}
