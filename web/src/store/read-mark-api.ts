import { NoItemSchema } from "../../../src/core/contract/item-route-wire.ts";
import type { ReadMarkRequest } from "../../../src/core/contract/reading-progress.ts";
import { call, put, unexpected } from "../base/calls.ts";
import { DATABASE_WRITE_DEADLINE } from "../base/write-deadlines.ts";
import { writeAnswerOf } from "./api.ts";
import type { MarkAnswer } from "./marks.ts";

const REFUSED = new Set([400, 401, 403, 503]);

export async function putReadMark(
  database: string,
  id: number,
  request: Readonly<ReadMarkRequest>,
): Promise<MarkAnswer> {
  const method = put(DATABASE_WRITE_DEADLINE);
  const path = `/api/items/${id}/read`;
  const response = await call(method, path, { json: request, keepalive: true, database });

  switch (response.status) {
    case 200:
    case 409:
      return writeAnswerOf(response);
    case 404: {
      const body: unknown = await response.json().catch(() => null);

      return { kind: NoItemSchema.safeParse(body).success ? "no-item" : "no-route" };
    }
    case 412:
      return { kind: "library-changed" };
    default:
      if (REFUSED.has(response.status)) return { kind: "refused" };

      throw unexpected(method, path, response.status);
  }
}
