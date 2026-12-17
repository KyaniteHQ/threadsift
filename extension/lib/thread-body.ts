import { utf8Length } from "../../src/core/contract/encoding.ts";
import { ITEM_REQUEST_BYTES } from "../../src/core/contract/limits.ts";
import type { SaveItemInput } from "../../src/core/contract/save-wire.ts";
import type { ThreadAnswers } from "../../src/core/contract/thread-answers.ts";

export type ThreadBody = Readonly<Pick<SaveItemInput, "url" | "fill"> & { content: ThreadAnswers }>;

function bodyOf(url: string, content: ThreadAnswers, fill: boolean): ThreadBody {
  return fill ? { url, content, fill: true } : { url, content };
}

export function fitThreadBody(
  url: string,
  answers: ThreadAnswers,
  fill: boolean,
): ThreadBody | null {
  const [first, ...later] = answers;
  let size = utf8Length(JSON.stringify(bodyOf(url, answers, fill)));

  while (size > ITEM_REQUEST_BYTES) {
    const dropped = later.pop();

    if (dropped === undefined) return null;

    size -= utf8Length(JSON.stringify(dropped)) + 1;
  }

  return bodyOf(url, [first, ...later], fill);
}
