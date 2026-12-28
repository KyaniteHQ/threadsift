import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";

import { afterEach, beforeEach, describe, it, vi } from "vitest";

import { THREAD_CONTENT_BYTES } from "../src/core/contract/limits.ts";
import { REDDIT_THREAD } from "./library-fixtures.ts";

interface Injection {
  readonly func: () => void;
  readonly args: ReadonlyArray<string | number>;
}

const TAB = { id: 1, url: "https://www.reddit.com/r/science/comments/q1/a_thread/" };

const THREAD = JSON.stringify(REDDIT_THREAD);

function tabThatGets(answer: () => Response) {
  const page = {
    AbortController,
    AbortSignal,
    DOMException,
    Error,
    TextDecoder,
    fetch: () => Promise.resolve(answer()),
    window: new EventTarget(),
  };

  return async ({ func, args }: Injection) => {
    const alone = `(${String(func)})(...${JSON.stringify(args)})`;
    const result: unknown = await runInNewContext(alone, page);

    return [{ result }];
  };
}

describe("the function that reads a Reddit thread in its tab", () => {
  const executeScript = vi.fn<(injection: Injection) => Promise<ReadonlyArray<object>>>();

  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal("chrome", { scripting: { executeScript } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  const read = async (answer: () => Response) => {
    executeScript.mockImplementation(tabThatGets(answer));

    const { fetchThread } = await import("../extension/lib/reddit-thread.ts");
    const fetched = await fetchThread(TAB);

    assert.ok(executeScript.mock.calls.length > 0);

    return fetched?.body.content ?? null;
  };

  it.each([
    ["that names no length", {}],
    ["that names its length", { "content-length": String(THREAD.length) }],
    ["with a length that is no number", { "content-length": "0x10" }],
  ])("needs nothing of its module to read an answer %s", async (_name, headers) => {
    assert.deepEqual(await read(() => new Response(THREAD, { headers })), [THREAD]);
  });

  it("reads nothing of an answer that names a length over the limit", async () => {
    const headers = { "content-length": String(THREAD_CONTENT_BYTES + 1) };

    assert.equal(await read(() => new Response(THREAD, { headers })), null);
  });
});
