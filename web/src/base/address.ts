import { itemIdOf, itemPath } from "../../../src/core/contract/item-path.ts";
import { arrivalOf, shareAddress } from "../../../src/core/contract/share-address.ts";
import type { ShareArrival } from "../../../src/core/contract/share-address.ts";
import { NO_FILTERS, filtersOf, queryOf } from "./filters.ts";
import type { Filters } from "./filters.ts";
import { placeIn, placePath } from "./place.ts";
import type { Place } from "./place.ts";

export const LIBRARY_PATH = "/";
export const SETTINGS_PATH = "/settings";
export const HIGHLIGHTS_PATH = "/highlights";
export const RESET_PATH = "/reset";

export const SETTING_IDS = [
  "look",
  "ai",
  "grok-bot",
  "x-posts",
  "github",
  "backup",
  "owner-key",
  "tokens",
] as const;

export type SettingId = (typeof SETTING_IDS)[number];

const SETTING_PREFIX = `${SETTINGS_PATH}/`;

const PLAIN_PATHS = [HIGHLIGHTS_PATH, RESET_PATH] as const;

export type PagePath = (typeof PLAIN_PATHS)[number] | typeof LIBRARY_PATH | typeof SETTINGS_PATH;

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

export function libraryPath(filters: Partial<Filters>): string {
  return `${LIBRARY_PATH}${queryOf({ ...NO_FILTERS, ...filters })}`;
}

interface Form {
  readonly settled: string;
  readonly arrived: string;
}

function only(address: string): Form {
  return { settled: address, arrived: address };
}

function settingNamed(name: string): SettingId | null {
  return SETTING_IDS.find((id) => id === name) ?? null;
}

function settingsForm(name: string): Form {
  const setting = settingNamed(name);

  return only(setting === null ? SETTINGS_PATH : settingPath(setting));
}

function libraryForm(pathname: string, search: string): Form {
  const share = pathname === LIBRARY_PATH ? arrivalOf(search) : null;

  if (share?.kind === "saved") return only(share.refreshed ? itemPath(share.id) : LIBRARY_PATH);

  const page = libraryPath(filtersOf(search));

  return { settled: page, arrived: withShare(page, share) };
}

function formOf(address: string): Form {
  const { pathname: written, search } = partsOf(address);
  const pathname = written.replace(/(?<!\/)\/+$/u, "") || LIBRARY_PATH;

  if (PLAIN_PATHS.some((path) => path === pathname)) return only(pathname);

  if (pathname === SETTINGS_PATH || pathname.startsWith(SETTING_PREFIX)) {
    return settingsForm(pathname.slice(SETTING_PREFIX.length));
  }

  const item = itemIdOf(pathname);

  if (item !== null) {
    const place = placeIn(search);

    return only(place === null ? itemPath(item) : placePath(item, place));
  }

  return libraryForm(pathname, search);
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

export type Prefill = Extract<ShareArrival, { readonly kind: "prefill" }>;

export function arrivalAt(address: string): Prefill | null {
  const arrival = pathOf(address) === LIBRARY_PATH ? arrivalOf(partsOf(address).search) : null;

  return arrival?.kind === "prefill" ? arrival : null;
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
  return filtersOf(partsOf(address).search);
}

export function placeAt(address: string): Place | null {
  return isItem(address) ? placeIn(partsOf(address).search) : null;
}
