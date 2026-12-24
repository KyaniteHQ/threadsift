import assert from "node:assert/strict";

import { vi } from "vitest";

type StandIn = (path: string, init: RequestInit) => Promise<Response>;

export function fetchStandIn(answer: StandIn): void {
  vi.spyOn(globalThis, "fetch").mockImplementation((path, init = {}) => {
    assert.ok(typeof path === "string", "the web app asks for a path");

    return answer(path, init);
  });
}
