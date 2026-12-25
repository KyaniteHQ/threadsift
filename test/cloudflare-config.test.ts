import assert from "node:assert/strict";

import { bindings } from "cf/config";
import { afterEach, describe, it, vi } from "vitest";

import cloudflareConfig from "../cloudflare.config.ts";

const workerOf = (mode?: string) => cloudflareConfig({ mode, isPreview: false }).worker;

const namesOf = (mode?: string) => {
  const { name, env } = workerOf(mode);

  return [name, env.DB, env.FILES, env.JOBS].map((part) => JSON.stringify(part));
};

describe("a deploy keeps what an owner set on the Worker outside the configuration", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  for (const mode of [undefined, "live"]) {
    it(`asks Cloudflare to keep outside variables and secrets with the mode ${mode ?? "unset"}`, () => {
      assert.deepEqual(workerOf(mode).unsafe.metadata, {
        keep_bindings: ["plain_text", "json", "secret_text", "secret_key"],
      });
    });
  }

  it("declares each secret that the deploy tool supplies, because cf drops the others", () => {
    vi.stubEnv("THREADSIFT_SUPPLIED_SECRETS", "SETUP_CODE OWNER_RESET_CODE");

    assert.deepEqual(
      Object.entries(workerOf().env).find(([name]) => name === "OWNER_RESET_CODE"),
      ["OWNER_RESET_CODE", bindings.secret()],
    );
  });
});

describe("only the newest version of a Worker is reachable", () => {
  for (const mode of [undefined, "live"]) {
    it(`turns Version URLs off with the mode ${mode ?? "unset"}, because Access does not guard them`, () => {
      assert.equal(workerOf(mode).previewUrls, false);
    });
  }
});

describe("the live demo and an owner's Worker never share a resource", () => {
  it("names other resources in the mode live", () => {
    const own = new Set(namesOf());

    assert.deepEqual(
      namesOf("live").filter((name) => own.has(name)),
      [],
    );
  });
});
