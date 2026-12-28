import { setTimeout as delay } from "node:timers/promises";

import type { Page, Worker } from "@playwright/test";

import { TEXT } from "../extension/lib/text.ts";
import { within } from "./extension-chrome-check.ts";
import type { SaveTarget } from "./extension-save-target.ts";

const OTHER_ADDRESS = "http://127.0.0.1:9";
const TYPED_ADDRESS = "https://typed.example";
const TYPED_TOKEN = "typed-token";
const FOLLOW_MS = 10_000;
const LOOK_AGAIN_MS = 50;

class SettingsCheckFailed extends Error {}

type Tab = Readonly<Pick<Page, "evaluate" | "getByLabel" | "getByRole">>;

type Connection = Readonly<Record<"instance" | "token", string>>;

interface Shown {
  readonly address: string;
  readonly token: "empty" | "typed" | "other";
  readonly tokenKept: boolean;
}

const SHOWN = `(() => {
  const { value, placeholder } = document.getElementById("token");
  const token = value === "" ? "empty" : value === "${TYPED_TOKEN}" ? "typed" : "other";
  const address = document.getElementById("address").value;

  return JSON.stringify({ address, token, tokenKept: placeholder !== "" });
})()`;

function storing(connection: Connection): string {
  return `chrome.storage.local.set(${JSON.stringify(connection)})`;
}

function onNextChange(work: string): string {
  return `chrome.storage.onChanged.addListener(function once() {
    chrome.storage.onChanged.removeListener(once);
    ${work}
  })`;
}

function typing(id: string, text: string): string {
  return `document.getElementById("${id}").value = "${text}";
    document.getElementById("${id}").dispatchEvent(new Event("input", { bubbles: true }));`;
}

async function expectForm(tab: Tab, step: string, shown: Shown): Promise<void> {
  const expected = JSON.stringify(shown);
  const endsAt = Date.now() + FOLLOW_MS;
  let found = String(await tab.evaluate<unknown>(SHOWN));

  while (found !== expected && Date.now() < endsAt) {
    await delay(LOOK_AGAIN_MS);
    found = String(await tab.evaluate<unknown>(SHOWN));
  }

  if (found !== expected) {
    throw new SettingsCheckFailed(`${step}: the form held ${found}, not ${expected}`);
  }

  process.stdout.write(`${step}: the form is right\n`);
}

export async function followOtherPages(
  tab: Tab,
  worker: Readonly<Pick<Worker, "evaluate">>,
  target: Readonly<Pick<SaveTarget, "base" | "token">>,
): Promise<void> {
  const own: Connection = { instance: target.base, token: target.token };
  const other: Connection = { instance: OTHER_ADDRESS, token: "other" };
  const store = async (connection: Connection): Promise<void> => {
    await within("Changing the stored connection", () => worker.evaluate(storing(connection)));
  };

  await store(other);
  await expectForm(tab, "Another page saves after this page saved", {
    address: OTHER_ADDRESS,
    token: "empty",
    tokenKept: true,
  });

  await tab.evaluate(
    onNextChange(`${typing("address", TYPED_ADDRESS)} ${typing("token", TYPED_TOKEN)}`),
  );
  await store({ instance: target.base, token: "" });
  await expectForm(tab, "Typing while the page reads the change", {
    address: TYPED_ADDRESS,
    token: "typed",
    tokenKept: false,
  });

  await tab.getByLabel(TEXT.addressLabel, { exact: true }).fill(own.instance);
  await tab.getByLabel(TEXT.tokenLabel, { exact: true }).fill(own.token);
  await tab.evaluate(onNextChange(`void ${storing(other)};`));
  await tab.getByRole("button", { name: TEXT.saveSettings, exact: true }).click();
  await expectForm(tab, "Another page saves during a Save", {
    address: OTHER_ADDRESS,
    token: "empty",
    tokenKept: true,
  });

  await store(own);
  await expectForm(tab, "Another page restores the address", {
    address: own.instance,
    token: "empty",
    tokenKept: true,
  });
}
