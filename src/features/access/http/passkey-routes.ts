import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Context } from "hono";

import {
  AddPasskeyChallengeRequestSchema,
  AddPasskeyRequestSchema,
  AskPasskeySchema,
  ConfirmWithPasskeyRequestSchema,
  MakePasskeySchema,
  OwnerProofRequestSchema,
  PASSKEY_CHALLENGE_MINUTES,
  PasskeyListSchema,
  PasskeySignInRequestSchema,
  RenamePasskeyRequestSchema,
} from "../../../core/contract/passkey-wire.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import { accessRefusals, gated, jsonBody, jsonRequest, noContent } from "../../../http/openapi.ts";
import { IdParamSchema } from "../../../http/route-input.ts";
import { senderOf } from "../../../http/sender.ts";
import { sessionIdOf, sessionSent } from "../../../http/session-cookie.ts";
import { refused } from "../core/access-refusal.ts";
import { passkeyOriginOf, passkeyOriginsAt } from "../core/passkey-site.ts";
import {
  addPasskey,
  challengeToAdd,
  challengeToConfirm,
  challengeToSignIn,
  listPasskeys,
  removePasskey,
  renamePasskey,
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
      "Every passkey, newest first, and the addresses at which passkeys can work.",
    ),
  },
});

const confirmRoute = createRoute({
  method: "post",
  path: "/api/passkeys/confirm",
  ...gated(OWNER),
  request: { body: jsonRequest(ConfirmWithPasskeyRequestSchema) },
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      AskPasskeySchema,
      `The question for a passkey of this address. Its answer proves the owner for one added or one removed passkey ${WITHIN}.`,
    ),
    403: errorBody("Passkeys do not work at this address, or the caller used an agent token."),
    409: errorBody("This Instance has no owner yet."),
  },
});

const addChallengeRoute = createRoute({
  method: "post",
  path: "/api/passkeys/challenge",
  ...gated(OWNER),
  request: { body: jsonRequest(AddPasskeyChallengeRequestSchema) },
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(MakePasskeySchema, `The question that adds one passkey ${WITHIN}.`),
    403: errorBody(
      "The owner key or the passkey was refused, passkeys do not work at this address, or the caller used an agent token.",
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
      "The owner key is wrong, a passkey answer was refused, passkeys do not work at this address, or the caller used an agent token.",
    ),
  },
});

const removeRoute = createRoute({
  method: "delete",
  path: "/api/passkeys/{id}",
  ...gated(OWNER),
  request: { params: IdParamSchema, body: jsonRequest(OwnerProofRequestSchema) },
  responses: {
    ...accessRefusals(OWNER),
    204: noContent("The passkey is gone."),
    403: errorBody("The owner key or the passkey was refused, or the caller used an agent token."),
    409: errorBody("The owner key, the session or the passkey changed while this call ran."),
  },
});

const renameRoute = createRoute({
  method: "patch",
  path: "/api/passkeys/{id}",
  ...gated(OWNER),
  request: { params: IdParamSchema, body: jsonRequest(RenamePasskeyRequestSchema) },
  responses: {
    ...accessRefusals(OWNER),
    204: noContent("The passkey has the new name."),
    404: errorBody("The passkey is gone."),
  },
});

const signInChallengeRoute = createRoute({
  method: "post",
  path: "/api/login/passkey/challenge",
  middleware: ANYONE,
  responses: {
    200: jsonBody(AskPasskeySchema, `The question that signs in once ${WITHIN}.`),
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
    404: errorBody(
      "The passkey was made at this address and the Instance has it no longer; `code` is `passkey-removed`.",
    ),
  },
});

export function registerPasskeyRoutes(app: OpenAPIHono, ports: Ports): void {
  const { publicOrigin } = ports.config;
  const originOf = (c: Context) => passkeyOriginOf(senderOf(c), publicOrigin);
  const elsewhere = refused("passkey-elsewhere");

  app.openapi(listRoute, async (c) =>
    c.json(await listPasskeys(ports, passkeyOriginsAt(senderOf(c).urlHost, publicOrigin)), 200),
  );

  app.openapi(confirmRoute, async (c) => {
    const origin = originOf(c);
    if (origin === null) return c.json(elsewhere.body, elsewhere.status);
    const { removes } = c.req.valid("json");
    const action = removes === null ? "add" : (`remove/${removes}` as const);
    const result = await challengeToConfirm(ports, sessionIdOf(c) ?? "", origin, action);

    return result.kind === "refused"
      ? c.json(result.body, result.status)
      : c.json(result.options, 200);
  });

  app.openapi(addChallengeRoute, async (c) => {
    const origin = originOf(c);
    if (origin === null) return c.json(elsewhere.body, elsewhere.status);
    const result = await challengeToAdd(ports, sessionIdOf(c) ?? "", origin, c.req.valid("json"));

    return result.kind === "refused"
      ? c.json(result.body, result.status)
      : c.json(result.options, 200);
  });

  app.openapi(addRoute, async (c) => {
    const origin = originOf(c);
    if (origin === null) return c.json(elsewhere.body, elsewhere.status);
    const result = await addPasskey(ports, sessionIdOf(c) ?? "", origin, c.req.valid("json"));

    return result === "added" ? c.body(null, 204) : c.json(result.body, result.status);
  });

  app.openapi(removeRoute, async (c) => {
    const { id } = c.req.valid("param");
    const { proof } = c.req.valid("json");
    const result = await removePasskey(ports, sessionIdOf(c) ?? "", originOf(c), id, proof);

    return result === "removed" ? c.body(null, 204) : c.json(result.body, result.status);
  });

  app.openapi(renameRoute, async (c) => {
    const { id } = c.req.valid("param");
    const { name } = c.req.valid("json");

    return (await renamePasskey(ports, sessionIdOf(c) ?? "", id, name))
      ? c.body(null, 204)
      : c.json({ error: "No such passkey" }, 404);
  });

  app.openapi(signInChallengeRoute, async (c) => {
    const origin = originOf(c);
    if (origin === null) return c.json(elsewhere.body, elsewhere.status);
    const result = await challengeToSignIn(ports, origin);

    return result.kind === "refused"
      ? c.json(result.body, result.status)
      : c.json(result.options, 200);
  });

  app.openapi(signInRoute, async (c) => {
    const origin = originOf(c);
    if (origin === null) return c.json(elsewhere.body, elsewhere.status);
    const result = await signInWithPasskey(ports, origin, c.req.valid("json"));

    return result.kind === "refused" ? c.json(result.body, result.status) : sessionSent(c, result);
  });
}
