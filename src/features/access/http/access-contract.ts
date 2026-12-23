import { createRoute } from "@hono/zod-openapi";

import {
  LOG_RESET_ACTIVATION_WINDOW_MS,
  LOG_RESET_CODE_LABEL,
  LOG_RESET_CODE_LIFETIME_MS,
  LOG_RESET_CODE_WINDOW_MS,
} from "../../../core/contract/access-contract.ts";
import {
  ActivateOwnerKeyRequestSchema,
  CallerScopesResponseSchema,
  ChangeBudgetRequestSchema,
  ChangeOwnerKeyRequestSchema,
  CreateTokenRequestSchema,
  CreatedTokenResponseSchema,
  LoginRequestSchema,
  OwnerKeyResponseSchema,
  ResetCodeWrittenResponseSchema,
  ResetKeyResponseSchema,
  ResetOwnerKeyRequestSchema,
  RevokeTokensRequestSchema,
  SessionStateSchema,
  SetupCodeRequestSchema,
  TokenListResponseSchema,
  TokenSummaryResponseSchema,
} from "../../../core/contract/access-wire.ts";
import {
  DEFAULT_SCOPES,
  DEFAULT_TOKEN_BUDGET,
} from "../../../core/contract/agent-token-contract.ts";
import { ErrorResponseSchema } from "../../../core/contract/error-wire.ts";
import { access } from "../../../http/access.ts";
import {
  accessNote,
  accessRefusals,
  cacheHeaderList,
  codeList,
  jsonBody,
  jsonRequest,
  noContent,
} from "../../../http/openapi.ts";
import { IdParamSchema } from "../../../http/route-input.ts";

const errorBody = (description: string) => jsonBody(ErrorResponseSchema, description);

const ACTIVATION_MINUTES = String(LOG_RESET_ACTIVATION_WINDOW_MS / 60_000);

const OWNER = access("owner");

const READER = access("read");

const SETUP_ERRORS = {
  403: errorBody("The setup code is wrong; `code` is `wrong-setup-code`."),
  409: errorBody("An owner exists already."),
  503: errorBody("The Instance has no usable setup code; `code` says why."),
};

export const sessionRoute = createRoute({
  method: "get",
  path: "/api/session",
  middleware: access("anyone", { cache: "no-store", demoRead: true }),
  responses: {
    200: jsonBody(
      SessionStateSchema,
      `\`demo\` with \`database\` on a read-only demo Instance. Both library states include \`noItems\`, true when the library holds no Items. Otherwise \`setup\` while no owner exists, with \`code\` saying whether the Instance has a usable setup code (\`set\`, \`missing\` or \`short\`), else \`signed-out\` with \`needsOwnerKey\` indicating that the operator must reset the owner key and \`resetWay\` naming how a reset proves the operator's control (\`log\` for a container whose reset code is written to its log, \`environment\` for the other container installs and \`secret\` for Cloudflare), or \`signed-in\` with \`spentResetCodeIn\`, which names where a configured reset code that a reset already spent still sits (\`environment\` or \`secret\`) or is null, \`signIn\`, which names this sign-in and signs nobody in, and \`database\`, a random value made when the database is created and made again when a Restore finishes, so the web app can keep its browser storage apart per database. Every answer carries ${cacheHeaderList("no-store")}.`,
    ),
  },
});

export const setupCodeRoute = createRoute({
  method: "post",
  path: "/api/setup/code",
  middleware: access("anyone"),
  request: { body: jsonRequest(SetupCodeRequestSchema) },
  responses: { 204: noContent("The setup code is right."), ...SETUP_ERRORS },
});

const PUBLIC_KEY_ISSUE = {
  method: "post",
  middleware: access("anyone", { cache: "no-store" }),
} as const;

const issuedKey = (description: string) => jsonBody(OwnerKeyResponseSchema, description);

export const setupRoute = createRoute({
  ...PUBLIC_KEY_ISSUE,
  path: "/api/setup",
  request: { body: jsonRequest(SetupCodeRequestSchema) },
  responses: {
    200: issuedKey("The pending owner key. Activate it to set up the owner and start a session."),
    ...SETUP_ERRORS,
  },
});

export const loginRoute = createRoute({
  method: "post",
  path: "/api/login",
  middleware: access("anyone"),
  request: { body: jsonRequest(LoginRequestSchema) },
  responses: {
    204: noContent("The owner key is right and the response sets the session cookie."),
    403: errorBody("The owner key is wrong or an operator reset is required. The code says which."),
    409: errorBody("The owner key changed while this call ran."),
  },
});

const KEY_OWNER = access("owner", { cache: "no-store" });

export const activateOwnerKeyRoute = createRoute({
  ...PUBLIC_KEY_ISSUE,
  path: "/api/owner-key/activate",
  request: { body: jsonRequest(ActivateOwnerKeyRequestSchema) },
  responses: {
    204: noContent("The owner key is active and the response sets the session cookie."),
    409: errorBody(
      `The owner key is no longer waiting to be activated (\`owner-key-changed\`), or a reset code from the log made it and the ${ACTIVATION_MINUTES} minutes to activate it have passed (\`reset-expired\`).`,
    ),
  },
});

export const changeOwnerKeyRoute = createRoute({
  method: "post",
  path: "/api/owner-key",
  middleware: KEY_OWNER,
  description: accessNote(KEY_OWNER),
  request: { body: jsonRequest(ChangeOwnerKeyRequestSchema) },
  responses: {
    ...accessRefusals(KEY_OWNER),
    200: issuedKey("The pending owner key. Activating it replaces the current key and sessions."),
    403: errorBody("The owner key proof failed, or the caller used an agent token."),
    409: errorBody("The owner key or this session changed while the call ran."),
  },
});

export const writeResetCodeRoute = createRoute({
  ...PUBLIC_KEY_ISSUE,
  path: "/api/owner-key/reset-code",
  responses: {
    200: jsonBody(
      ResetCodeWrittenResponseSchema,
      `Registered only on a container whose \`THREADSIFT_RESET_CODE_IN_LOG\` is \`true\`. On every other Instance the path is unrouted and answers as any unrouted path does: 401 without credentials and 404 for a signed-in owner. \`written\` is true when this call wrote a new reset code to the container's log as a line that starts with \`${LOG_RESET_CODE_LABEL}\` and ends with \`written\` and the time of the write (\`issuedAt\`, in milliseconds) in UTC. It is false when the newest code is less than ${String(LOG_RESET_CODE_WINDOW_MS / 1000)} seconds old: \`issuedAt\` is then the time of the newest code that has not been used, or null when every live code was used. \`nextAt\` is the time a call can write a new code. \`useWithinMs\` is the time left in which the code of \`issuedAt\` can start a reset, or null when \`issuedAt\` is null. A code works once and can start a reset for ${String(LOG_RESET_CODE_LIFETIME_MS / 60_000)} minutes, whichever line of the log holds it. The key that reset makes can be activated for ${ACTIVATION_MINUTES} minutes after the reset.`,
    ),
  },
});

export const resetOwnerKeyRoute = createRoute({
  ...PUBLIC_KEY_ISSUE,
  path: "/api/owner-key/reset",
  request: { body: jsonRequest(ResetOwnerKeyRequestSchema) },
  responses: {
    200: jsonBody(
      ResetKeyResponseSchema,
      `The pending owner key. Activating it spends the reset code and replaces the current key and sessions. For a reset code from the log, the key can be activated for ${ACTIVATION_MINUTES} minutes after this reset, and \`activateWithinMs\` is the time left of that when the answer is sent. A configured reset code has no such limit and no such field.`,
    ),
    403: errorBody("The reset code is wrong or expired."),
    409: errorBody(
      "The code was used already, the Instance has no owner, or the owner key changed.",
    ),
    503: errorBody("The Instance has no usable reset code. The code says why."),
  },
});

export const logoutRoute = createRoute({
  method: "post",
  path: "/api/logout",
  middleware: OWNER,
  description: accessNote(OWNER),
  responses: {
    204: noContent("The session is deleted and the cookie cleared."),
    ...accessRefusals(OWNER),
  },
});

export const logoutAllRoute = createRoute({
  method: "post",
  path: "/api/logout/all",
  middleware: OWNER,
  description: accessNote(OWNER),
  responses: {
    ...accessRefusals(OWNER),
    204: noContent("Every session is deleted and the cookie cleared. Agent tokens keep working."),
  },
});

export const revokeAllTokensRoute = createRoute({
  method: "delete",
  path: "/api/tokens",
  middleware: OWNER,
  description: accessNote(OWNER),
  request: { body: jsonRequest(RevokeTokensRequestSchema) },
  responses: {
    ...accessRefusals(OWNER),
    409: errorBody(
      "The stored token IDs differ from the confirmed IDs. Read the token list and confirm again.",
    ),
    204: noContent("Every agent token is revoked."),
  },
});

export const createTokenRoute = createRoute({
  method: "post",
  path: "/api/tokens",
  middleware: OWNER,
  description: accessNote(OWNER),
  request: { body: jsonRequest(CreateTokenRequestSchema) },
  responses: {
    ...accessRefusals(OWNER),
    201: jsonBody(
      CreatedTokenResponseSchema,
      `The token, with the \`scopes\` it holds and its \`budget\`, and its value, which is never shown again. \`scopes\` in the request defaults to ${codeList(DEFAULT_SCOPES)}. \`dailyBudget\` is the number of new Items the token may add each UTC day; it defaults to ${String(DEFAULT_TOKEN_BUDGET)} and \`null\` means no budget.`,
    ),
  },
});

export const listTokensRoute = createRoute({
  method: "get",
  path: "/api/tokens",
  middleware: OWNER,
  description: accessNote(OWNER),
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      TokenListResponseSchema,
      'Every token with its `scopes` (`{"kind":"unreadable"}` when the Instance cannot read them) and its `budget`, newest first, without its value. `botInstall` is `true` for the one token whose install report the Threadsift bot may send. `budget` is `unlimited` with the Items added today, `within` with the `limit`, the Items added today and how many are `left`, or `spent` with the `limit` and the time in milliseconds when the budget starts again.',
    ),
  },
});

export const callerScopesRoute = createRoute({
  method: "get",
  path: "/api/scopes",
  middleware: READER,
  description: accessNote(READER),
  responses: {
    ...accessRefusals(READER),
    200: jsonBody(
      CallerScopesResponseSchema,
      "The `scopes` the caller holds: those of the agent token it sends, or every scope for the owner's session. It changes no library data, so a client can call it to check its address and token.",
    ),
  },
});

export const revokeTokenRoute = createRoute({
  method: "delete",
  path: "/api/tokens/{id}",
  middleware: OWNER,
  description: accessNote(OWNER),
  request: { params: IdParamSchema },
  responses: {
    ...accessRefusals(OWNER),
    204: noContent("The token is revoked and its next use gets 401."),
    404: errorBody("No such token."),
  },
});

export const changeBudgetRoute = createRoute({
  method: "patch",
  path: "/api/tokens/{id}",
  middleware: OWNER,
  description: accessNote(OWNER),
  request: { params: IdParamSchema, body: jsonRequest(ChangeBudgetRequestSchema) },
  responses: {
    ...accessRefusals(OWNER),
    200: jsonBody(
      TokenSummaryResponseSchema,
      "The token with its new `budget`. A budget lower than the Items added today leaves the token spent until 00:00 UTC.",
    ),
    404: errorBody("No such token."),
  },
});
