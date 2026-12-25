import assert from "node:assert/strict";

import { afterEach, describe, it, vi } from "vitest";

import cloudflareConfig from "../cloudflare.config.ts";

const workerOf = (mode?: string) => cloudflareConfig({ mode, isPreview: false }).worker;

const namesOf = (mode?: string) => {
  const { name, env } = workerOf(mode);

  return [name, env.DB, env.FILES, env.JOBS].map((part) => JSON.stringify(part));
};

describe("a deploy keeps what an owner set on the Worker outside the configuration", () => {
  for (const mode of [undefined, "live"]) {
    it(`asks Cloudflare to keep outside variables and secrets with the mode ${mode ?? "unset"}`, () => {
      assert.deepEqual(workerOf(mode).unsafe.metadata, {
        keep_bindings: ["plain_text", "json", "secret_text", "secret_key"],
      });
    });
  }

  it("requires no secret of an owner's Worker, because the Deploy to Cloudflare button asks for none", () => {
    assert.deepEqual(
      Object.values(workerOf().env).filter(({ type }) => type === "secret"),
      [],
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
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("names other resources in the mode live", () => {
    const own = new Set(namesOf());

    assert.deepEqual(
      namesOf("live").filter((name) => own.has(name)),
      [],
    );
  });

  it("names the Queue after the Worker that Workers Builds deploys, so two Instances never share one", () => {
    vi.stubEnv("CLOUDFLARE_CI_OVERRIDE_WORKER_NAME", "reading-room");

    const { env, triggers } = workerOf();

    assert.equal(env.JOBS.name, "reading-room-jobs");
    assert.ok(
      triggers.some((trigger) => "name" in trigger && trigger.name === "reading-room-jobs"),
    );
  });
});
