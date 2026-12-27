import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { refusalAlone } from "../tools/extension-alone.ts";

const ALLOWED = {
  event: "workflow_dispatch",
  ref: "refs/heads/main",
  version: "0.9.1",
  carried: "0.9.1",
  stableTag: undefined,
};

const at = (version: string) => ({ ...ALLOWED, version, carried: version });

describe("the Extension goes to the stores alone only from main and only before the first stable release", () => {
  it("allows a manual run on main with the version the Extension carries", () => {
    assert.equal(refusalAlone(ALLOWED), undefined);
  });

  it.each([
    ["a pushed tag", { ...ALLOWED, event: "push" }, /manual run/u],
    ["another branch", { ...ALLOWED, ref: "refs/heads/topic" }, /manual run/u],
    ["no workflow run", { ...ALLOWED, event: undefined, ref: undefined }, /no workflow run/u],
    ["another version", { ...ALLOWED, version: "0.9.2" }, /carries 0\.9\.1/u],
    ["a release candidate", at("0.9.1-rc.1"), /not a stable version below 1\.0\.0/u],
    ["a candidate of the first stable release", at("1.0.0-rc.1"), /not a stable version/u],
    ["the first stable release", at("1.0.0"), /not a stable version below 1\.0\.0/u],
    ["a later release", at("1.4.0"), /not a stable version below 1\.0\.0/u],
    ["a stable tag that exists", { ...ALLOWED, stableTag: "v1.0.0" }, /v1\.0\.0 exists/u],
  ])("refuses %s", (_name, upload, reason) => {
    assert.match(refusalAlone(upload) ?? "", reason);
  });
});
