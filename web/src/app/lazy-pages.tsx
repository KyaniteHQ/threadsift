import { lazy, use } from "react";
import type { ComponentType } from "react";

import { itemIdOf } from "../../../src/core/contract/item-path.ts";
import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { pathOf } from "../base/address.ts";
import { once } from "../base/module-unavailable.ts";
import { pageAt } from "../base/pages.ts";
import type { PageName } from "../base/pages.ts";
import type { ReaderComponent } from "../reader/Reader.tsx";

const LOAD = {
  library: null,
  index: once(() => import("../topics/IndexPage.tsx").then((m) => m.IndexPage)),
  highlights: once(() => import("../highlights/HighlightsPage.tsx").then((m) => m.HighlightsPage)),
  proposals: once(() => import("../proposals/ProposalsPage.tsx").then((m) => m.ProposalsPage)),
  log: once(() => import("../log/LogPage.tsx").then((m) => m.LogPage)),
  import: once(() => import("../import/ImportPage.tsx").then((m) => m.ImportPage)),
  "bot-setup": once(() => import("../bot-setup/BotSetupPage.tsx").then((m) => m.BotSetupPage)),
  settings: once(() => import("../settings/SettingsPage.tsx").then((m) => m.SettingsPage)),
  topic: once(() => import("../topics/TopicPage.tsx").then((m) => m.TopicPage)),
} as const satisfies Readonly<Record<PageName, (() => Promise<object>) | null>>;

const loadReader = () => import("../reader/Reader.tsx").then((m) => m.Reader);

let loadedReader: ReaderComponent | null = null;

const readerChunk = once(() => {
  import("../reader/PostText.tsx").catch(NOTHING);

  return loadReader().then((reader) => {
    loadedReader = reader;

    return reader;
  });
});

export function preloadPage(path: string): void {
  const load = itemIdOf(path) === null ? LOAD[pageAt(path).name] : readerChunk;

  load?.().catch(NOTHING);
}

export function preloadLinked({ target }: Readonly<Pick<Event, "target">>): void {
  if (!(target instanceof Element)) return;

  const link = target.closest("a[href]");

  if (link instanceof HTMLAnchorElement && link.origin === window.location.origin) {
    preloadPage(pathOf(link.pathname));
  }
}

export function useReaderChunk(openId: number | null): ReaderComponent | null {
  if (openId === null) return null;

  return loadedReader ?? use(readerChunk());
}

function page<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  return lazy(() => load().then((component) => ({ default: component })));
}

export const SettingsPage = page(LOAD.settings);

export const ImportPage = page(LOAD.import);

export const BotSetupPage = page(LOAD["bot-setup"]);

export const LogPage = page(LOAD.log);

export const ProposalsPage = page(LOAD.proposals);

export const HighlightsPage = page(LOAD.highlights);

export const IndexPage = page(LOAD.index);

export const TopicPage = page(LOAD.topic);
