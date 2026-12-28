import { itemIdOf, itemPath } from "../../../src/core/contract/item-path.ts";
import {
  ConnectNoticeSchema,
  NOTICE_PARAMETER,
  returnAddress as connectAddress,
} from "../../../src/core/contract/openrouter-contract.ts";
import type { ConnectNotice } from "../../../src/core/contract/openrouter-contract.ts";
import { arrivalOf, shareAddress } from "../../../src/core/contract/share-address.ts";
import type { ShareArrival } from "../../../src/core/contract/share-address.ts";
import { topicKeyOf, topicPath } from "../../../src/core/contract/topic-path.ts";
import { filtersOf, queryOf } from "./filters.ts";
import type { Filters } from "./filters.ts";
import { placeIn, placePath } from "./place.ts";
import type { Place } from "./place.ts";

export const LIBRARY_PATH = "/";
export const SETTINGS_PATH = "/settings";
export const HIGHLIGHTS_PATH = "/highlights";
export const IMPORT_PATH = "/import";
export const BOT_SETUP_PATH = "/bot-setup";
export const INDEX_PATH = "/topics";
export const LOG_PATH = "/log";
export const PROPOSALS_PATH = "/proposals";
export const RESET_PATH = "/reset";

export const SETTING_IDS = [
  "look",
  "ai",
  "grok-bot",
  "threadsift-bot",
  "x-posts",
  "reddit",
  "github",
  "obsidian",
  "backup",
  "owner-key",
  "tokens",
] as const;

export type SettingId = (typeof SETTING_IDS)[number];

const SETTING_PREFIX = `${SETTINGS_PATH}/`;
const OLD_REDDIT_ACCOUNT_ID = "reddit-account";

const PLAIN_PATHS = [
  INDEX_PATH,
  LOG_PATH,
  PROPOSALS_PATH,
  IMPORT_PATH,
  BOT_SETUP_PATH,
  RESET_PATH,
] as const;

export type PagePath =
  | (typeof PLAIN_PATHS)[number]
  | typeof LIBRARY_PATH
  | typeof HIGHLIGHTS_PATH
  | typeof SETTINGS_PATH;

export function settingPath(id: SettingId): string {
  return `${SETTING_PREFIX}${id}`;
}

const ORIGIN = "http://address.invalid";

function partsOf(address: string): URL {
  return new URL(`${ORIGIN}${address}`);
}

function withShare(address: string, share: ShareArrival | null): string {
  if (share === null) return address;

  const names = partsOf(shareAddress(share)).search.slice(1);

  if (names === "") return address;

  return `${address}${address.includes("?") ? "&" : "?"}${names}`;
}

function filtersFor(path: string, search: string): Filters {
  const filters = filtersOf(search);

  return path === HIGHLIGHTS_PATH ? { ...filters, view: null } : filters;
}

export function withFilters(path: string, filters: Readonly<Filters>): string {
  return `${path}${queryOf(filters)}`;
}

interface Form {
  readonly settled: string;
  readonly arrived: string;
}

function only(address: string): Form {
  return { settled: address, arrived: address };
}

function settingNamed(name: string): SettingId | null {
  const known = name === OLD_REDDIT_ACCOUNT_ID ? "reddit" : name;

  return SETTING_IDS.find((id) => id === known) ?? null;
}

function settingsForm(name: string, search: string, hash: string): Form {
  const notice = noticeIn(search);
  const noticed = name === "" && notice !== null ? "ai" : null;
  const setting = settingNamed(hash.slice(1)) ?? settingNamed(name) ?? noticed;

  if (setting === null) return only(SETTINGS_PATH);

  const address = settingPath(setting);

  return {
    settled: address,
    arrived: notice !== null && setting === "ai" ? connectAddress(notice) : address,
  };
}

function libraryForm(pathname: string, search: string): Form {
  const share = pathname === LIBRARY_PATH ? arrivalOf(search) : null;

  if (share?.kind === "saved" && share.refreshed) return only(itemPath(share.id));

  const page = withFilters(LIBRARY_PATH, filtersOf(search));

  return { settled: page, arrived: withShare(page, share) };
}

function formOf(address: string): Form {
  const { pathname: written, search, hash } = partsOf(address);
  const pathname = written.replace(/(?<!\/)\/+$/u, "") || LIBRARY_PATH;

  if (PLAIN_PATHS.some((path) => path === pathname)) return only(pathname);

  if (pathname === HIGHLIGHTS_PATH) {
    return only(withFilters(pathname, filtersFor(pathname, search)));
  }

  if (pathname === SETTINGS_PATH || pathname.startsWith(SETTING_PREFIX)) {
    return settingsForm(pathname.slice(SETTING_PREFIX.length), search, hash);
  }

  const item = itemIdOf(pathname);

  if (item !== null) {
    const place = placeIn(search);

    return only(place === null ? itemPath(item) : placePath(item, place));
  }

  const topic = topicKeyOf(pathname);

  return topic === null ? libraryForm(pathname, search) : only(topicPath(topic));
}

export function addressIn({ origin, href }: Readonly<Pick<Location, "origin" | "href">>): string {
  return href.slice(origin.length);
}

export function canonical(address: string): string {
  return formOf(address).arrived;
}

export function settled(address: string): string {
  return formOf(address).settled;
}

export function pathOf(address: string): string {
  return partsOf(canonical(address)).pathname;
}

export function settingAt(address: string): SettingId | null {
  const path = pathOf(address);

  return path.startsWith(SETTING_PREFIX) ? settingNamed(path.slice(SETTING_PREFIX.length)) : null;
}

export function isItem(address: string): boolean {
  return itemIdOf(pathOf(address)) !== null;
}

export function returnAddress(candidate: string): string | null {
  return candidate.startsWith("/") && settled(candidate) === candidate && !isItem(candidate)
    ? candidate
    : null;
}

export function arrivalAt(address: string): ShareArrival | null {
  return pathOf(address) === LIBRARY_PATH ? arrivalOf(partsOf(address).search) : null;
}

export function refined(address: string, to: string): string {
  return withShare(settled(to), arrivalAt(address));
}

export function libraryBack(back: string | null): string | null {
  return back !== null && pathOf(back) === LIBRARY_PATH ? back : null;
}

export function listAddress({
  address,
  back,
}: Readonly<{ address: string; back: string | null }>): string {
  if (!isItem(address)) return settled(address);

  return libraryBack(back) ?? LIBRARY_PATH;
}

export function filtersAt(address: string): Filters {
  return filtersFor(pathOf(address), partsOf(address).search);
}

export function placeAt(address: string): Place | null {
  return isItem(address) ? placeIn(partsOf(address).search) : null;
}

function noticeIn(search: string): ConnectNotice | null {
  const notice = ConnectNoticeSchema.safeParse(new URLSearchParams(search).get(NOTICE_PARAMETER));

  return notice.success ? notice.data : null;
}

export function noticeAt(address: string): ConnectNotice | null {
  return settingAt(address) === "ai" ? noticeIn(partsOf(address).search) : null;
}
