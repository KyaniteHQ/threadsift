import type { Page } from "@playwright/test";
import type { z } from "zod";

import { OWNER_KEY_BYTES, OWNER_KEY_PREFIX } from "../../src/core/contract/access-contract.ts";
import type {
  SessionState,
  CreatedTokenResponseSchema,
  TokenListResponseSchema,
} from "../../src/core/contract/access-wire.ts";
import type { PasskeyList } from "../../src/core/contract/passkey-wire.ts";
import { HOUR_MS } from "../../src/core/contract/time-units.ts";
import {
  LOGIN,
  OWNER_KEY,
  PASSKEY,
  RESET,
  SETTINGS,
  SETUP,
} from "../../web/src/base/access-text.ts";
import { RESET_PATH, SETTING_IDS, SETTINGS_PATH, settingPath } from "../../web/src/base/address.ts";
import { answer, press, refuse, steps } from "./acts.ts";
import type { Act, Screen } from "./acts.ts";

const SAMPLE_SECRET = Buffer.alloc(OWNER_KEY_BYTES, "sample").toString("base64url");
const SAMPLE_KEY = `${OWNER_KEY_PREFIX}${SAMPLE_SECRET}`;
const NO_CONTENT = 204;
const WRONG = 401;

const session = (state: SessionState) => answer("**/api/session", state);

const signedOut = (state: Partial<Extract<SessionState, { state: "signed-out" }>>) =>
  session({ state: "signed-out", resetWay: "log", passkey: false, ...state });

const write =
  (label: string, text: string): Act =>
  async (page: Page) => {
    await page.getByLabel(label, { exact: true }).last().fill(text);
  };

const seen =
  (text: string): Act =>
  async (page: Page) => {
    await page.getByText(text).last().waitFor();
  };

const issued = (url: string) => answer(url, { ownerKey: SAMPLE_KEY });

const PASSKEYS: PasskeyList = {
  usable: true,
  passkeys: [
    { id: 1, name: "Laptop", origin: "https://library.example", createdAt: Date.now() - HOUR_MS },
    { id: 2, name: "Phone", origin: "https://library.example", createdAt: Date.now() },
  ],
};

const twoPasskeys = answer("**/api/passkeys", PASSKEYS);

const MADE: z.infer<typeof CreatedTokenResponseSchema> = {
  token: {
    id: 99,
    name: "Script",
    scopes: ["read", "add"],
    lastUsedAt: null,
    budget: { kind: "unlimited", added: 0 },
  },
  value: `tsa_${SAMPLE_SECRET}`,
};

const TOKENS: z.infer<typeof TokenListResponseSchema> = {
  tokens: [
    {
      id: 1,
      name: "Claude Code on the laptop",
      scopes: ["read", "add", "change"],
      lastUsedAt: Date.now() - HOUR_MS,
      budget: { kind: "within", added: 12, limit: 100 },
    },
    {
      id: 2,
      name: "Extension",
      scopes: ["add"],
      lastUsedAt: null,
      budget: { kind: "spent", added: 100, limit: 100 },
    },
  ],
};

const tokens: Act = async (page) => {
  await page.route("**/api/tokens", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 201, json: MADE })
      : route.fulfill({ json: TOKENS }),
  );
};

const setUp = steps(
  session({ state: "setup", code: "set" }),
  issued("**/api/setup"),
  answer("**/api/owner-key/activate", {}, NO_CONTENT),
);

const keyShown = steps(write(SETUP.codeLabel, "sample"), press(SETUP.create), seen(SETUP.keyTitle));

const codeWritten = answer("**/api/owner-key/reset-code", {
  written: true,
  issuedAt: Date.now(),
  nextAt: Date.now() + HOUR_MS,
  useWithinMs: HOUR_MS / 4,
});

export const OWNER_SCREENS: ReadonlyArray<Screen> = [
  { name: "settings", path: SETTINGS_PATH },
  ...SETTING_IDS.map((id) => ({ name: `settings-${id}`, path: settingPath(id) })),
  {
    name: "settings-loading",
    path: settingPath("ai"),
    before: refuse("**/api/settings/**", null),
    held: true,
  },
  { name: "settings-failed", path: settingPath("ai"), before: refuse("**/api/settings/**", 500) },
  {
    name: "settings-sign-out-all",
    path: settingPath("owner-key"),
    open: press(SETTINGS.signOutAll),
  },
  { name: "settings-passkeys", path: settingPath("owner-key"), before: twoPasskeys },
  {
    name: "settings-passkey-remove",
    path: settingPath("owner-key"),
    before: twoPasskeys,
    open: press(`${PASSKEY.remove} Laptop`),
  },
  {
    name: "settings-new-key",
    path: settingPath("owner-key"),
    before: issued("**/api/owner-key"),
    open: steps(write(OWNER_KEY.current, "sample"), press(OWNER_KEY.change), seen(OWNER_KEY.save)),
  },
  { name: "settings-token-list", path: settingPath("tokens"), before: tokens },
  {
    name: "settings-token-revoke",
    path: settingPath("tokens"),
    before: tokens,
    open: press(/^Revoke (?!all)/u),
  },
  {
    name: "settings-token-budget",
    path: settingPath("tokens"),
    before: tokens,
    open: press(/^Change budget/u),
  },
  {
    name: "settings-token-new",
    path: settingPath("tokens"),
    before: tokens,
    open: steps(
      write(SETTINGS.tokenName, "Script"),
      press(SETTINGS.createToken),
      seen(SETTINGS.revealPaste),
    ),
  },
  { name: "sign-in", path: "/", from: "signed-out" },
  {
    name: "sign-in-passkey",
    path: "/",
    from: "signed-out",
    before: signedOut({ passkey: true }),
  },
  {
    name: "sign-in-wrong",
    path: "/",
    from: "signed-out",
    before: answer("**/api/login", { error: "wrong", code: "wrong-owner-key" }, WRONG),
    open: steps(write(OWNER_KEY.title, "sample"), press(LOGIN.signIn), seen(LOGIN.wrong)),
  },
  {
    name: "sign-in-unreachable",
    path: "/",
    from: "signed-out",
    before: refuse("**/api/session", 500),
  },
  { name: "setup-code", path: "/", from: "signed-out", before: setUp },
  {
    name: "setup-code-missing",
    path: "/",
    from: "signed-out",
    before: session({ state: "setup", code: "missing" }),
  },
  { name: "setup-key", path: "/", from: "signed-out", before: setUp, open: keyShown },
  {
    name: "setup-start",
    path: "/",
    from: "signed-out",
    before: setUp,
    open: steps(
      keyShown,
      async (page) => {
        await page.getByLabel(OWNER_KEY.keySaved, { exact: true }).check();
      },
      press(SETUP.continue),
      seen(SETUP.startTitle),
    ),
  },
  { name: "reset", path: RESET_PATH, from: "signed-out" },
  {
    name: "reset-log-written",
    path: RESET_PATH,
    from: "signed-out",
    before: steps(signedOut({ resetWay: "log" }), codeWritten),
    open: steps(press(RESET.writeLog), seen(RESET.resetRevoke)),
  },
  {
    name: "reset-environment",
    path: RESET_PATH,
    from: "signed-out",
    before: signedOut({ resetWay: "environment" }),
  },
  {
    name: "reset-secret",
    path: RESET_PATH,
    from: "signed-out",
    before: signedOut({ resetWay: "secret" }),
  },
  {
    name: "reset-own-code",
    path: RESET_PATH,
    from: "signed-out",
    before: signedOut({ resetWay: "secret" }),
    open: press(RESET.enterOwn),
  },
];
