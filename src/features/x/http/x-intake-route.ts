import { createRoute } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import { ErrorResponseSchema, TooLargeResponseSchema } from "../../../core/contract/error-wire.ts";
import { byteSize } from "../../../core/contract/format.ts";
import { AI_TASK_PATH } from "../../../core/contract/grok-bot-contract.ts";
import { MAX_ROW_BYTES } from "../../../core/contract/limits.ts";
import { IntakeAnswerSchema, refusedBodyOf } from "../../../core/contract/x-intake-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access, ITEM_CAP } from "../../../http/access.ts";
import { jsonBody, jsonRequest, noContent } from "../../../http/openapi.ts";
import { IdParamSchema } from "../../../http/route-input.ts";
import { UNSUPPORTED_TASK, answered } from "../../../http/task-answer.ts";
import { CREDENTIAL_REFUSALS } from "../../../http/task-credential.ts";
import { acceptIntake } from "../core/x-intake-answer.ts";
import { countedRefusals, refusedBody } from "./x-intake-body.ts";

const intakeRoute = createRoute({
  method: "post",
  path: `${AI_TASK_PATH}/intake`,
  middleware: [access("callback", { body: ITEM_CAP }), countedRefusals] as const,
  request: {
    params: IdParamSchema,
    body: jsonRequest(IntakeAnswerSchema),
  },
  responses: {
    204: noContent(
      `With \`content\`, the X thread is stored for the task's Item without being shown, the Digest (when the body holds one) is kept for the Item's Digest job, the task is done and the Item's fetch job is closed. A verification job then checks every post of the thread against X's own embed answer and shows only what X confirms; a thread whose post X does not confirm, or that X cannot confirm after the job's retries, ends the Item with the fetch result \`unreadable\`, which keeps the saved copy of an Item that had one and leaves a new Item without content. The thread is limited to ${byteSize(MAX_ROW_BYTES)} of JSON, as for any other row. With \`unavailable\`, the task is done, the fetch job is closed and the Item stays a Link-only Item. A second call lands on 409.`,
    ),
    400: jsonBody(
      ErrorResponseSchema,
      `The task is not an X link task (\`${UNSUPPORTED_TASK}\`); the body is neither \`{ "content": <text>, "digest"?: <Digest> }\` nor \`{ "unavailable": true }\`; or \`content\` is not an X thread JSON text of the task's post, with the reasons in \`error\`. The task stays open, so the bot can answer again. The second refusal of one send moves the task's deadline to now, so the same deadline transition runs: the task fails as a timeout and the next send follows at the job's retry delay.`,
    ),
    ...CREDENTIAL_REFUSALS,
    409: jsonBody(
      ErrorResponseSchema,
      "The task is not running, is past its deadline, or already holds an answer, or the Item's content changed or its fetch job closed since the task was sent. Nothing is published. In the last case the task fails and its fetch job is due again. A repeated call lands here, so the bot treats 409 as done.",
    ),
    413: jsonBody(TooLargeResponseSchema, "Nothing changes."),
  },
});

export function registerXIntakeRoute(app: OpenAPIHono, ports: Ports): void {
  app.openapi(
    intakeRoute,
    async (c) => {
      const outcome = await acceptIntake(ports, c.get("callbackTask"), c.req.valid("json"));

      if (outcome.kind === "invalid") c.set("intakeRefusal", outcome.logged);

      return answered(c, outcome);
    },
    (result, c) => (result.success ? undefined : refusedBody(c, refusedBodyOf(result.error))),
  );
}
