import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { BOT_TASK_KINDS } from "../../../core/compose/bot-kinds.ts";
import { ErrorResponseSchema, TooLargeResponseSchema } from "../../../core/contract/error-wire.ts";
import { AI_TASK_PATH, ERROR_TEXT_MAX } from "../../../core/contract/grok-bot-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access, RESULT_CAP } from "../../../http/access.ts";
import { cacheHeaderList, jsonBody, jsonRequest, noContent } from "../../../http/openapi.ts";
import { IdParamSchema } from "../../../http/route-input.ts";
import { TASK_CLOSED, UNSUPPORTED_TASK, answered } from "../../../http/task-answer.ts";
import { CREDENTIAL_REFUSALS } from "../../../http/task-credential.ts";
import { TaskReadSchema, readableTask } from "../core/ai-task-read.ts";
import { BotAnswerSchema, acceptBotAnswer } from "../core/bot-answer.ts";

const readRoute = createRoute({
  method: "get",
  path: AI_TASK_PATH,
  middleware: access("callback", { body: RESULT_CAP, cache: "no-store" }),
  request: { params: IdParamSchema },
  responses: {
    200: jsonBody(
      TaskReadSchema,
      `What the bot is asked to do: the task's \`kind\`, its \`instructions\`, its \`input\` as the text Threadsift stored and the JSON Schema its answer has to fit. Reading changes nothing, so the bot can read again. Every answer of this route carries ${cacheHeaderList("no-store")}.`,
    ),
    400: jsonBody(
      ErrorResponseSchema,
      `The task's kind has nothing to read (\`${UNSUPPORTED_TASK}\`).`,
    ),
    ...CREDENTIAL_REFUSALS,
    409: jsonBody(
      ErrorResponseSchema,
      "The task is not running, is past its deadline, or already holds an answer. Nothing is returned.",
    ),
  },
});

const resultRoute = createRoute({
  method: "post",
  path: `${AI_TASK_PATH}/result`,
  middleware: access("callback", { body: RESULT_CAP }),
  request: {
    params: IdParamSchema,
    body: jsonRequest(BotAnswerSchema),
  },
  responses: {
    204: noContent(
      "The answer is stored on the task and the job that owns the task is due now. The task's credential still matches but no second answer is accepted.",
    ),
    400: jsonBody(
      ErrorResponseSchema,
      `The body is neither \`{ "result": <JSON> }\` nor \`{ "error": <1 to ${String(ERROR_TEXT_MAX)} characters> }\`; the task's kind does not use this route (\`${UNSUPPORTED_TASK}\`); or the result does not fit the task's schema, with the reasons in \`error\`. The task stays open, so the bot can answer again.`,
    ),
    ...CREDENTIAL_REFUSALS,
    409: jsonBody(
      ErrorResponseSchema,
      "The task is not running, is past its deadline, or already holds an answer. Nothing changes. A repeated call lands here, so the bot treats 409 as done.",
    ),
    413: jsonBody(TooLargeResponseSchema, "Nothing changes."),
  },
});

export function registerAiTaskRoutes(app: OpenAPIHono, ports: Ports): void {
  app.openapi(readRoute, async (c) => {
    const reading = await readableTask(ports.db, BOT_TASK_KINDS, c.get("callbackTask"));

    switch (reading.kind) {
      case "open":
        return c.json(reading.task, 200);
      case "unsupported":
        return c.json({ error: UNSUPPORTED_TASK }, 400);
      case "closed":
        return c.json({ error: TASK_CLOSED }, 409);
      default: {
        const exhaustive: never = reading;

        return exhaustive;
      }
    }
  });
  app.openapi(resultRoute, async (c) => {
    const body = c.req.valid("json");

    return answered(
      c,
      await acceptBotAnswer(
        ports,
        BOT_TASK_KINDS,
        c.get("callbackTask"),
        "error" in body ? { kind: "error", text: body.error } : { kind: "result", body },
      ),
    );
  });
}
