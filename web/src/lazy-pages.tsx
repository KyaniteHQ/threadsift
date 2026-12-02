import { type ComponentType, lazy } from "react";

import { itemIdOf } from "../../src/core/contract/item-path.ts";
import { NOTHING } from "../../src/core/contract/nothing.ts";
import { topicKeyOf } from "../../src/core/contract/topic-path.ts";
import { unavailable } from "./module-unavailable.ts";
import {
  HIGHLIGHTS_PATH,
  IMPORT_PATH,
  INDEX_PATH,
  LOG_PATH,
  PROPOSALS_PATH,
  SETTINGS_PATH,
  pathOf,
} from "./routing.ts";

const LOADERS = {
  [SETTINGS_PATH]: () => import("./SettingsPage.tsx").then((m) => m.SettingsPage),
  [IMPORT_PATH]: () => import("./ImportPage.tsx").then((m) => m.ImportPage),
  [LOG_PATH]: () => import("./LogPage.tsx").then((m) => m.LogPage),
  [PROPOSALS_PATH]: () => import("./ProposalsPage.tsx").then((m) => m.ProposalsPage),
  [HIGHLIGHTS_PATH]: () => import("./HighlightsPage.tsx").then((m) => m.HighlightsPage),
  [INDEX_PATH]: () => import("./IndexPage.tsx").then((m) => m.IndexPage),
};

const loadTopicPage = () => import("./TopicPage.tsx").then((m) => m.TopicPage);

const loadReader = () => import("./Reader.tsx").then((m) => m.Reader);

type LazyPath = keyof typeof LOADERS;

function isLazyPath(path: string): path is LazyPath {
  return Object.hasOwn(LOADERS, path);
}

export function preloadReader(): void {
  loadReader().catch(NOTHING);
}

export function preloadPage(path: string): void {
  if (isLazyPath(path)) LOADERS[path]().catch(NOTHING);
  else if (topicKeyOf(path) !== null) loadTopicPage().catch(NOTHING);
  else if (itemIdOf(path) !== null) preloadReader();
}

export function preloadLinked({ target }: Readonly<Pick<Event, "target">>): void {
  if (!(target instanceof Element)) return;

  const link = target.closest("a[href]");

  if (link instanceof HTMLAnchorElement && link.origin === window.location.origin) {
    preloadPage(pathOf(link.href));
  }
}

function page<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  return lazy(() => load().then((component) => ({ default: component }), unavailable));
}

export const SettingsPage = page(LOADERS[SETTINGS_PATH]);

export const ImportPage = page(LOADERS[IMPORT_PATH]);

export const LogPage = page(LOADERS[LOG_PATH]);

export const ProposalsPage = page(LOADERS[PROPOSALS_PATH]);

export const HighlightsPage = page(LOADERS[HIGHLIGHTS_PATH]);

export const IndexPage = page(LOADERS[INDEX_PATH]);

export const TopicPage = page(loadTopicPage);

export const Reader = page(loadReader);
