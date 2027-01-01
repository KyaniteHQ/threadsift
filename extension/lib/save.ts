import { browser } from "wxt/browser";
import { z } from "zod";

import { hostOf, isRedditLink, isTrackingParam } from "../../src/core/contract/links.ts";
import { markdownWords, pageLook } from "../../src/core/contract/page-look.ts";
import { SuppliedPageSchema } from "../../src/core/contract/supplied-page.ts";
import { holdsInstanceAccess, isSendableToken } from "./config.ts";
import type { Config } from "./config.ts";
import { loadConfig } from "./credentials.ts";
import { forgetSavesOf, whileNoted } from "./cut-off-saves.ts";
import { send } from "./save-request.ts";
import { opensItem } from "./save-state-facts.ts";
import { CAPTURE_DEADLINE_MS } from "./state.ts";
import type { SaveState } from "./state.ts";
import { resultInTab } from "./tab-result.ts";

const CapturedSchema = SuppliedPageSchema.extend({ url: z.string() });

const WEB_PAGE = /^https?:/u;

export type CapturedPage = Readonly<z.infer<typeof CapturedSchema>>;

interface WebTab {
  readonly id: number;
  readonly url: string;
  readonly isPrivate: boolean;
}

async function activeTab(): Promise<WebTab | null> {
  const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
  const url = tab?.url ?? "";

  return tab?.id !== undefined && WEB_PAGE.test(url)
    ? { id: tab.id, url, isPrivate: tab.incognito }
    : null;
}

function capturedPage(tabId: number): Promise<CapturedPage | null> {
  return resultInTab(
    () => browser.scripting.executeScript({ target: { tabId }, files: ["/capture.js"] }),
    CapturedSchema,
    "page-capture-failed",
    CAPTURE_DEADLINE_MS,
  );
}

function pageKey(address: string): string {
  const { origin, pathname, search } = new URL(address);
  const host = hostOf(address);
  const fields = search === "" ? [] : search.slice(1).split("&");
  const kept = fields.filter((field) => !isTrackingParam(field, host));
  const path = pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;

  return `${origin}${path}${kept.length > 0 ? `?${kept.join("&")}` : ""}`;
}

function isSamePage(started: string, captured: string): boolean {
  return URL.canParse(captured) && pageKey(captured) === pageKey(started);
}

async function saveTab(config: Readonly<Config>, tab: Readonly<WebTab>): Promise<SaveState> {
  if (isRedditLink(tab.url)) return send(config, { url: tab.url }, "saved-link");

  const captured = await capturedPage(tab.id);

  if (captured === null) return { kind: "page-blocked" };

  if (!isSamePage(tab.url, captured.url)) return { kind: "failed" };

  const { url, ...page } = captured;

  const { title, markdown } = page;
  const look = pageLook({ title, text: markdown, words: markdownWords(markdown) });

  if (look === "wall") return { kind: "not-the-page" };

  return send(config, { url, page }, look === "no-text" ? "saved-short" : "saved");
}

export async function savePage(): Promise<SaveState> {
  const [tab, config] = await Promise.all([activeTab(), loadConfig()]);

  if (config === null) return { kind: "not-configured" };

  if (!isSendableToken(config.token)) return { kind: "token-refused" };

  if (!(await holdsInstanceAccess(config.origin))) {
    return { kind: "access-missing" };
  }

  if (tab === null) return { kind: "non-web-tab" };

  if (tab.isPrivate) return saveTab(config, tab);

  const state = await whileNoted(tab.url, () => saveTab(config, tab));

  if (opensItem(state)) await forgetSavesOf(tab.url);

  return state;
}
