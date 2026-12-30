import assert from "node:assert/strict";

import { vi } from "vitest";

type StandIn = (path: string, init: RequestInit) => Promise<Response>;

const reach = globalThis.fetch;

export function fetchStandIn(answer: StandIn): void {
  vi.spyOn(globalThis, "fetch").mockImplementation((path, init = {}) => {
    assert.ok(typeof path === "string", "the web app asks for a path");

    return path.startsWith("/") ? answer(path, init) : reach(path, init);
  });
}
