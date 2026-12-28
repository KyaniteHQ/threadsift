import type { CallToolResult } from "@modelcontextprotocol/server";
import type { z } from "zod";

import type {
  ItemDetailResponseSchema,
  ItemReadResponseSchema,
  SavedItemResponseSchema,
} from "../core/contract/item-route-wire.ts";
import { logFailure, loggable } from "../core/kernel/failure-log.ts";
import { INTERNAL_ERROR } from "./refusals.ts";

type Structured =
  | z.infer<typeof ItemReadResponseSchema>
  | z.infer<typeof ItemDetailResponseSchema>
  | z.infer<typeof SavedItemResponseSchema>;

export function answered<Body extends Structured>(
  outputSchema: z.ZodType<Body>,
  structuredContent: Readonly<Body>,
): CallToolResult {
  outputSchema.parse(structuredContent);

  return {
    content: [{ type: "text", text: JSON.stringify(structuredContent) }],
    structuredContent,
  };
}

interface RefusalDetails {
  readonly code: string;
  readonly retryAfter: number;
}

export function refused(message: string, details?: Readonly<RefusalDetails>): CallToolResult {
  const result: CallToolResult = { content: [{ type: "text", text: message }], isError: true };

  if (details !== undefined) result.structuredContent = { ...details };

  return result;
}

export function guarded<Input>(
  tool: string,
  run: (input: Readonly<Input>) => Promise<CallToolResult>,
): (input: Readonly<Input>) => Promise<CallToolResult> {
  return async (input) => {
    try {
      return await run(input);
    } catch (error) {
      logFailure("mcp-tool-failed", { tool: loggable(tool) }, error);

      return refused(INTERNAL_ERROR);
    }
  };
}
