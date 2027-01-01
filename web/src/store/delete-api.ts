import {
  ITEM_CHANGED_CODE,
  SIGNED_IN_AGAIN_CODE,
  TOO_EARLY_CODE,
  TOO_LATE_CODE,
} from "../../../src/core/contract/access-contract.ts";
import {
  DeleteRefusedSchema,
  GuardedDeleteResponseSchema,
} from "../../../src/core/contract/guarded-delete-contract.ts";
import type { GuardedDeleteRequest } from "../../../src/core/contract/guarded-delete-contract.ts";
import { WriteDeadline, call, parsedBody, post, unexpected } from "../base/calls.ts";
import { DELETE_ANSWER_MS } from "./deletion.ts";
import type { DeleteAnswer } from "./deletion.ts";

const REPEATED_DELETE = new WriteDeadline(DELETE_ANSWER_MS, 0);

async function refusalOf(response: Response): Promise<DeleteAnswer> {
  const refused = await parsedBody(response, DeleteRefusedSchema);

  switch (refused.code) {
    case ITEM_CHANGED_CODE:
      return { kind: "changed", item: refused.item };
    case TOO_LATE_CODE:
      return { kind: "too-late", item: refused.item };
    case TOO_EARLY_CODE:
      return { kind: "refused" };
    case SIGNED_IN_AGAIN_CODE:
      return { kind: "signed-in-again" };
    default:
      return refused satisfies never;
  }
}

export async function deleteItem(
  database: string,
  id: number,
  request: Readonly<GuardedDeleteRequest>,
): Promise<DeleteAnswer> {
  const method = post(REPEATED_DELETE);
  const path = `/api/items/${id}/delete`;
  const response = await call(method, path, {
    json: request,
    database,
    signsOut: false,
    keepalive: true,
  });

  switch (response.status) {
    case 200: {
      const answer = await parsedBody(response, GuardedDeleteResponseSchema);

      return { kind: "gone", raised: answer.outcome === "deleted" ? answer.raised : [] };
    }
    case 401:
      return { kind: "signed-out" };
    case 404:
      return { kind: "no-route" };
    case 409:
      return refusalOf(response);
    case 412:
      return { kind: "library-changed" };
    default:
      if (response.status >= 500) throw unexpected(method, path, response.status);

      return { kind: "refused" };
  }
}
