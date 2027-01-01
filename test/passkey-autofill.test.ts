import assert from "node:assert/strict";

import { describe, it, onTestFinished, vi } from "vitest";

import { PasskeySignIn } from "../web/src/access/PasskeySignIn.tsx";
import { PASSKEY } from "../web/src/base/access-text.ts";
import { fetchStandIn } from "./fetch-stand-in.ts";
import { Instance } from "./instance.ts";
import { drawn, openOn, reactPage } from "./react-page.ts";
import { until } from "./until.ts";

const { createElement } = await import("react");

function browserWithAutofill(): void {
  const credentials = {
    parseCreationOptionsFromJSON: null,
    parseRequestOptionsFromJSON: null,
    getClientCapabilities: () => Promise.resolve({ conditionalGet: true }),
  };

  vi.stubGlobal("PublicKeyCredential", credentials);
  Object.defineProperty(window, "PublicKeyCredential", { configurable: true, value: credentials });
  onTestFinished(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(window, "PublicKeyCredential");
  });
}

describe("the passkey question of an open sign-in page", () => {
  const page = reactPage();

  it.each([
    { refusal: "no-owner", options: { fresh: true } },
    { refusal: "passkey-elsewhere", options: { publicOrigin: "https://library.example" } },
  ])("is asked once when the Instance refuses it with $refusal", async ({ refusal, options }) => {
    const instance = await Instance.start(options);
    onTestFinished(() => instance.close());
    const asked: Array<string> = [];
    let refused = "";

    browserWithAutofill();
    fetchStandIn(async (path, init) => {
      asked.push(path);
      if (asked.length > 1) throw new TypeError("no answer, so that the page stops asking");

      const headers = new Headers(init.headers);

      headers.set("sec-fetch-site", "same-origin");

      const answer = await instance.request(path, { ...init, headers });

      refused = await answer.clone().text();

      return answer;
    });

    const { close } = await openOn(page, createElement(PasskeySignIn, { signedIn: () => {} }));
    onTestFinished(close);

    await until(() => page.textContent.includes(PASSKEY.refused));
    await drawn();
    assert.partialDeepStrictEqual(JSON.parse(refused), { code: refusal });
    assert.deepEqual(asked, ["/api/login/passkey/challenge"]);
  });
});
