import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempDisposableSync, readFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { basename, join } from "node:path";

import { beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { reachOfHost } from "../tools/checks/host-reach.ts";

const CASES = join(import.meta.dirname, "network-guard-cases", "vitest.config.ts");
const VITEST = join(import.meta.dirname, "..", "node_modules", "vitest", "vitest.mjs");

const ReportSchema = z.object({
  testResults: z.array(
    z.object({
      name: z.string(),
      status: z.string(),
      message: z.string(),
      assertionResults: z.array(z.object({ failureMessages: z.array(z.string()).nullable() })),
    }),
  ),
});

function run(report: string): Promise<void> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [VITEST, "run", "--config", CASES, "--outputFile", report],
      { env: { PATH: process.env["PATH"], HOME: process.env["HOME"] } },
      () => {
        resolve();
      },
    );
  });
}

describe("a test file that asks a host outside this machine", () => {
  const files = new Map<string, { status: string; said: string }>();

  beforeAll(async () => {
    using folder = mkdtempDisposableSync(join(tmpdir(), "threadsift-guard-"));
    const report = join(folder.path, "report.json");

    await run(report);

    const { testResults } = ReportSchema.parse(JSON.parse(readFileSync(report, "utf8")));

    for (const { name, status, message, assertionResults } of testResults) {
      const said = [message, ...assertionResults.flatMap((each) => each.failureMessages ?? [])];

      files.set(basename(name, ".case.ts"), { status, said: said.join("\n") });
    }
  });

  const failsFor = (file: string, host: string) => {
    const result = files.get(file);

    assert.equal(result?.status, "failed");
    assert.ok(result.said.includes(`asked ${host}, which is outside this machine`), result.said);
  };

  it("fails, although the code under test handles the refusal", () => {
    failsFor("caught-refusal", "198.51.100.7");
  });

  it("fails when a local name leads to another machine", () => {
    failsFor("resolved-elsewhere", "198.51.100.9");
  });

  it("fails when only its last cleanup asks", () => {
    failsFor("last-cleanup", "198.51.100.8");
  });

  it("cannot do it through curl or Node in a child process", () => {
    assert.deepEqual(files.get("child-process"), { status: "passed", said: "" });
  });

  it("passes when it asks a server of this machine and a reserved name", () => {
    assert.deepEqual(files.get("local-answers"), { status: "passed", said: "" });
  });
});

describe("the reach of a host", () => {
  const OWN = ["192.168.1.10", "fe80::1"];

  it("is local for loopback and an address of this machine only", () => {
    for (const host of ["127.0.0.1", "127.8.8.8", "::1", "localhost", hostname(), ...OWN]) {
      assert.equal(reachOfHost(host, OWN), "local", host);
    }

    for (const host of ["192.168.1.20", "10.0.0.1", "fe80::2", "93.184.215.14", "example.com"]) {
      assert.equal(reachOfHost(host, OWN), "outside", host);
    }
  });

  it("is reserved for a name that no public server can have", () => {
    assert.equal(reachOfHost("page.test", OWN), "reserved");
    assert.equal(reachOfHost("bot-release.invalid", OWN), "reserved");
  });
});
