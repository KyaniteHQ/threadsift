import assert from "node:assert/strict";

import { afterEach, describe, it, vi } from "vitest";

import cloudflareConfig from "../cloudflare.config.ts";

const workerOf = (mode?: string) => cloudflareConfig({ mode, isPreview: false }).worker;

const resourcesOf = (mode?: string) => {
  const { name, env, triggers } = workerOf(mode);
  const [consumed] = triggers.flatMap((trigger) => ("name" in trigger ? [trigger.name] : []));

  return [name, env.DB.name, env.FILES.name, env.JOBS.name, consumed];
};

const named = (worker: string) => [
  worker,
  worker,
  `${worker}-files`,
  `${worker}-jobs`,
  `${worker}-jobs`,
];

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

describe("each Worker has resources of its own, which a deploy finds again by name", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("names the resources of a checkout after its Worker", () => {
    assert.deepEqual(resourcesOf(), named("threadsift"));
  });

  it("names them after the Worker that Workers Builds deploys", () => {
    vi.stubEnv("CLOUDFLARE_CI_OVERRIDE_WORKER_NAME", "reading-room");

    assert.deepEqual(resourcesOf(), named("reading-room"));
  });

  it("keeps the database and bucket that an older Instance names", () => {
    vi.stubEnv("THREADSIFT_DATABASE", "old-library");
    vi.stubEnv("THREADSIFT_BUCKET", "old-files");

    assert.deepEqual(resourcesOf().slice(1, 3), ["old-library", "old-files"]);
  });

  it("gives the live demo its own, whatever the environment names", () => {
    vi.stubEnv("CLOUDFLARE_CI_OVERRIDE_WORKER_NAME", "reading-room");
    vi.stubEnv("THREADSIFT_DATABASE", "old-library");
    vi.stubEnv("THREADSIFT_BUCKET", "old-files");

    assert.deepEqual(resourcesOf("live"), named("threadsift-live"));
  });
});
