import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Context } from "hono";

import { evenIfOvertaken } from "../../../core/kernel/guards.ts";
import { startedAhead } from "../../../core/kernel/in-order.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { signInRequired } from "../../../http/bearer.ts";
import {
  clearSession,
  ownerHasSession,
  sessionIdOf,
  sendSession,
} from "../../../http/session-cookie.ts";
import { heldScopes } from "../../../http/token-scopes.ts";
import type { LogRecovery } from "../core/log-recovery.ts";
import { activateOwnerKey, changeOwnerKey, resetOwnerKey, setUpOwner } from "../core/owner-keys.ts";
import type { IssuedKey } from "../core/owner-keys.ts";
import {
  anonymousState,
  checkSetupCode,
  librarySession,
  login,
  newestUnspentLogCode,
  spentResetCodeIn,
} from "../core/owner.ts";
import type { SignedIn } from "../core/owner.ts";
import { endAllSessions, endSession, signInOf } from "../core/sessions.ts";
import {
  changeBudget,
  createToken,
  listTokens,
  revokeConfirmedTokens,
  revokeToken,
} from "../core/tokens.ts";
import {
  activateOwnerKeyRoute,
  callerScopesRoute,
  changeOwnerKeyRoute,
  changeBudgetRoute,
  createTokenRoute,
  listTokensRoute,
  loginRoute,
  logoutAllRoute,
  logoutRoute,
  resetOwnerKeyRoute,
  revokeAllTokensRoute,
  revokeTokenRoute,
  sessionRoute,
  setupCodeRoute,
  setupRoute,
  writeResetCodeRoute,
} from "./access-contract.ts";

function issuedKey(c: Context, { ownerKey }: IssuedKey) {
  return c.json({ ownerKey }, 200);
}

function sessionSent(c: Context, { session }: SignedIn) {
  sendSession(c, session);

  return c.body(null, 204);
}

async function signedInSession(ports: Ports, sessionId: string) {
  const [session, spentIn] = await Promise.all([
    librarySession(ports.db, "signed-in"),
    spentResetCodeIn(ports),
  ]);

  return { ...session, spentResetCodeIn: spentIn, signIn: signInOf(ports.crypto, sessionId) };
}

async function sessionState(c: Context, ports: Ports, recovery: LogRecovery | null) {
  const sessionId = sessionIdOf(c);

  if (sessionId === undefined) return anonymousState(ports, recovery);

  const signedIn = startedAhead(signedInSession(ports, sessionId));

  return (await ownerHasSession(c, ports)) ? signedIn : anonymousState(ports, recovery);
}

function registerSetupRoutes(app: OpenAPIHono, ports: Ports, recovery: LogRecovery | null): void {
  app.openapi(sessionRoute, async (c) =>
    c.json(
      ports.config.demoMode
        ? await librarySession(ports.db, "demo")
        : await sessionState(c, ports, recovery),
      200,
    ),
  );

  app.openapi(setupCodeRoute, async (c) => {
    const block = await checkSetupCode(ports, c.req.valid("json").code);

    return block === null ? c.body(null, 204) : c.json(block.body, block.status);
  });

  app.openapi(setupRoute, async (c) => {
    const result = await setUpOwner(ports, c.req.valid("json").code);
    return result.kind === "issued" ? issuedKey(c, result) : c.json(result.body, result.status);
  });
}

function registerSessionRoutes(app: OpenAPIHono, ports: Ports): void {
  app.openapi(loginRoute, async (c) => {
    const result = await login(ports, c.req.valid("json").key);

    return result.kind === "refused" ? c.json(result.body, result.status) : sessionSent(c, result);
  });

  app.openapi(logoutAllRoute, async (c) => {
    await evenIfOvertaken(endAllSessions(ports.db));
    clearSession(c);

    return c.body(null, 204);
  });

  app.openapi(logoutRoute, async (c) => {
    const id = sessionIdOf(c);

    if (id !== undefined) {
      await endSession(ports, id);
    }

    clearSession(c);

    return c.body(null, 204);
  });
}

function registerOwnerKeyRoutes(
  app: OpenAPIHono,
  ports: Ports,
  recovery: LogRecovery | null,
): void {
  app.openapi(activateOwnerKeyRoute, async (c) => {
    const result = await activateOwnerKey(ports, c.req.valid("json").key, recovery);

    return result.kind === "refused" ? c.json(result.body, result.status) : sessionSent(c, result);
  });

  app.openapi(changeOwnerKeyRoute, async (c) => {
    const { currentKey } = c.req.valid("json");
    const result = await changeOwnerKey(ports, sessionIdOf(c) ?? "", currentKey);
    return result.kind === "issued" ? issuedKey(c, result) : c.json(result.body, result.status);
  });

  app.openapi(resetOwnerKeyRoute, async (c) => {
    const { code, revokeTokens } = c.req.valid("json");
    const result = await resetOwnerKey(ports, code, revokeTokens ?? false, recovery);
    if (result.kind === "refused") return c.json(result.body, result.status);

    return result.kind === "issued"
      ? issuedKey(c, result)
      : c.json({ ownerKey: result.ownerKey, activateWithinMs: result.activateWithinMs }, 200);
  });
}

function registerResetCodeRoute(app: OpenAPIHono, ports: Ports, recovery: LogRecovery): void {
  app.openapi(writeResetCodeRoute, async (c) => {
    const request = recovery.request();
    const { nextAt } = request;

    if (request.kind === "written") {
      const { issuedAt, leftMs } = request;
      return c.json({ written: true, issuedAt, nextAt, useWithinMs: leftMs }, 200);
    }

    const code = await newestUnspentLogCode(ports, recovery);

    return c.json(
      code === null
        ? { written: false, issuedAt: null, nextAt, useWithinMs: null }
        : { written: false, issuedAt: code.issuedAt, nextAt, useWithinMs: code.leftMs },
      200,
    );
  });
}

function registerTokenRoutes(app: OpenAPIHono, ports: Ports): void {
  app.openapi(createTokenRoute, async (c) => {
    const { name, scopes, dailyBudget } = c.req.valid("json");

    const result = await createToken(ports, sessionIdOf(c) ?? "", { name, scopes, dailyBudget });
    return result === null ? signInRequired(c) : c.json(result, 201);
  });

  app.openapi(changeBudgetRoute, async (c) => {
    const token = await changeBudget(
      ports,
      sessionIdOf(c) ?? "",
      c.req.valid("param").id,
      c.req.valid("json").dailyBudget,
    );

    if (token === null) return signInRequired(c);

    return token === undefined ? c.json({ error: "No such token" }, 404) : c.json({ token }, 200);
  });

  app.openapi(listTokensRoute, async (c) => c.json({ tokens: await listTokens(ports) }, 200));

  app.openapi(callerScopesRoute, (c) => c.json({ scopes: heldScopes(c) }, 200));

  app.openapi(revokeAllTokensRoute, async (c) => {
    const revoked = await revokeConfirmedTokens(ports.db, c.req.valid("json").ids);
    return revoked ? c.body(null, 204) : c.json({ error: "The agent token list changed" }, 409);
  });

  app.openapi(revokeTokenRoute, async (c) => {
    const revoked = await revokeToken(ports, sessionIdOf(c) ?? "", c.req.valid("param").id);

    if (revoked === null) return signInRequired(c);

    return revoked ? c.body(null, 204) : c.json({ error: "No such token" }, 404);
  });
}

export function registerAccessRoutes(
  app: OpenAPIHono,
  ports: Ports,
  recovery: LogRecovery | null,
): void {
  registerSetupRoutes(app, ports, recovery);
  registerSessionRoutes(app, ports);
  registerOwnerKeyRoutes(app, ports, recovery);
  if (recovery !== null) registerResetCodeRoute(app, ports, recovery);
  registerTokenRoutes(app, ports);
}
