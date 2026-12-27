import { readFileSync } from "node:fs";
import { join, posix } from "node:path";

import { z } from "zod";

import { REPOSITORY_ROOT } from "./bindings.ts";

type MessageId =
  | "higher"
  | "sibling"
  | "routeList"
  | "door"
  | "browser"
  | "server"
  | "webInExtension"
  | "unplaced"
  | "computed"
  | "computedServer";

export interface Violation {
  messageId: MessageId;
  data: Record<string, string>;
}

type Kind = "base" | "coreModule" | "featureCore" | "sharedHttp" | "featureHttp" | "routeList";

export interface Place {
  readonly kind: Kind;
  readonly folder: string;
  readonly feature: string | null;
  readonly name: string;
  readonly rank: number;
}

const LOWEST_FOLDERS = ["contract", "schema", "kernel"];
const HIGHEST_FOLDER = "compose";
const OPEN_FOLDERS = new Set([...LOWEST_FOLDERS, HIGHEST_FOLDER]);

const CORE_ROOT = "src/core";
const SHARED_HTTP_ROOT = "src/http";
const FEATURES_ROOT = "src/features";
const BASE_FILE = /^src\/core\/([^/]+)\/([^/]+)$/u;
const FEATURE_FILE = /^src\/features\/([^/]+)\/(core|http)\/([^/]+)$/u;
const SHARED_HTTP_FILE = /^src\/http\/([^/]+)$/u;
const FEATURE_HTTP = /^src\/features\/[^/]+\/http\//u;
const ROUTE_LIST_FILES = new Set(["routes.ts", "app.ts"]);
const CONTRACT_FOLDER = "src/core/contract";
const BROWSER_ROOTS = ["web/", "extension/", "design/"];
export const SERVER_ROOTS = ["src/http/", "src/targets/"];
const TARGETS_ROOT = "src/targets/";
const EXTENSION_ROOT = "extension";
const EXTENSION_ALIAS = /^(?:@@?|~~?)\//u;

const LayoutSchema = z
  .object({
    tableOwners: z.record(z.string().min(1), z.array(z.string().min(1)).min(1)),
    tableReaders: z.record(z.string().min(1), z.array(z.string().min(1)).min(1)),
    triggerWrites: z.record(z.string().min(1), z.array(z.string().min(1)).min(1)),
    unnamedTableWrites: z.array(z.string().min(1)),
    doors: z.record(z.string().min(1), z.array(z.string().min(1)).min(1)),
    coreModules: z.array(z.string().min(1)),
    order: z.array(z.string()),
  })
  .superRefine((found, context) => {
    const { coreModules, order } = found;
    const lowest = [...LOWEST_FOLDERS, ...coreModules];
    const features = order.filter(
      (folder) => !lowest.includes(folder) && folder !== HIGHEST_FOLDER,
    );

    if ([...lowest, ...features, HIGHEST_FOLDER].join() !== order.join()) {
      context.addIssue({
        code: "custom",
        message: `order must be ${LOWEST_FOLDERS.join(", ")}, the coreModules, the features, then ${HIGHEST_FOLDER}`,
      });
    }
  });

export const layout = LayoutSchema.parse(
  JSON.parse(readFileSync(join(REPOSITORY_ROOT, "tools/core-layout.json"), "utf8")),
);

export const FEATURES = layout.order.filter(
  (folder) => !OPEN_FOLDERS.has(folder) && !layout.coreModules.includes(folder),
);

export function moduleFolder(module: string): string {
  return layout.coreModules.includes(module)
    ? `${CORE_ROOT}/${module}`
    : `${FEATURES_ROOT}/${module}/core`;
}

const SHARED_HTTP_RANK = layout.order.length;
const FEATURE_HTTP_RANK = SHARED_HTTP_RANK + 1;
const ROUTE_LIST_RANK = SHARED_HTTP_RANK + 2;

function rankOf(folder: string): number {
  return layout.order.indexOf(folder);
}

function sharedHttpPlace(name: string): Place {
  const isRouteList = ROUTE_LIST_FILES.has(name);

  return {
    kind: isRouteList ? "routeList" : "sharedHttp",
    folder: "src/http",
    feature: null,
    name,
    rank: isRouteList ? ROUTE_LIST_RANK : SHARED_HTTP_RANK,
  };
}

function featurePlace(feature: string, half: string, name: string): Place | null {
  const rank = rankOf(feature);

  if (!FEATURES.includes(feature)) return null;

  return half === "core"
    ? { kind: "featureCore", folder: moduleFolder(feature), feature, name, rank }
    : {
        kind: "featureHttp",
        folder: `${FEATURES_ROOT}/${feature}/http`,
        feature,
        name,
        rank: FEATURE_HTTP_RANK,
      };
}

export function placeOf(path: string): Place | null {
  const [, folder = "", name = ""] = BASE_FILE.exec(path) ?? [];

  if (OPEN_FOLDERS.has(folder)) {
    return {
      kind: "base",
      folder: `${CORE_ROOT}/${folder}`,
      feature: null,
      name,
      rank: rankOf(folder),
    };
  }

  if (layout.coreModules.includes(folder)) {
    return {
      kind: "coreModule",
      folder: moduleFolder(folder),
      feature: folder,
      name,
      rank: rankOf(folder),
    };
  }

  const [, feature = "", half = "", file = ""] = FEATURE_FILE.exec(path) ?? [];

  if (feature !== "") return featurePlace(feature, half, file);

  const [, shared = ""] = SHARED_HTTP_FILE.exec(path) ?? [];

  return shared === "" ? null : sharedHttpPlace(shared);
}

export function isMisplaced(path: string): boolean {
  const underTree = [CORE_ROOT, FEATURES_ROOT, SHARED_HTTP_ROOT].some((root) =>
    path.startsWith(`${root}/`),
  );

  return underTree && placeOf(path) === null;
}

export function ownsTable(owners: ReadonlyArray<string>, path: string): boolean {
  return owners.some((owner) => (owner.endsWith("/") ? path.startsWith(owner) : path === owner));
}

const SCHEMA_FOLDER = "schema";

export function moduleOf(path: string): string | null {
  if (path.startsWith(TARGETS_ROOT)) return "targets";

  const place = placeOf(path);

  if (place === null) return null;

  const module = place.feature ?? posix.basename(place.folder);

  return module === SCHEMA_FOLDER ? null : module;
}

export function isOwnedBy(module: string, owner: string): boolean {
  return moduleOf(owner.endsWith("/") ? `${owner}index.ts` : owner) === module;
}

export function readsTable(table: string, module: string): boolean {
  const owners = layout.tableOwners[table];

  return (
    owners === undefined ||
    owners.some((owner) => isOwnedBy(module, owner)) ||
    (layout.tableReaders[table] ?? []).includes(module)
  );
}

export function isCorePath(path: string): boolean {
  return (
    path === CORE_ROOT || path.startsWith(`${CORE_ROOT}/`) || path.startsWith(`${FEATURES_ROOT}/`)
  );
}

export function isInExtension(path: string): boolean {
  return path.startsWith(`${EXTENSION_ROOT}/`);
}

export function resolveSpecifier(importer: string, specifier: string): string | null {
  if (specifier.startsWith(".")) return posix.join(posix.dirname(importer), specifier);

  if (isInExtension(importer) && EXTENSION_ALIAS.test(specifier)) {
    return posix.join(EXTENSION_ROOT, specifier.replace(EXTENSION_ALIAS, ""));
  }

  return null;
}

export function isBrowserSide(importer: string): boolean {
  return BROWSER_ROOTS.some((root) => importer.startsWith(root));
}

function isHttp({ kind }: Place): boolean {
  return kind === "sharedHttp" || kind === "featureHttp" || kind === "routeList";
}

function violationOutside(importer: string, target: string, to: Place): Violation | null {
  const data = { importer, target, to: to.folder };

  if (isBrowserSide(importer)) {
    if (isHttp(to)) return { messageId: "server", data };

    return to.folder === CONTRACT_FOLDER ? null : { messageId: "browser", data };
  }

  if (to.kind === "featureHttp") return { messageId: "routeList", data };

  return importer.startsWith(TARGETS_ROOT) && !isDoor(null, to)
    ? { messageId: "door", data: { ...data, from: TARGETS_ROOT, ...doorsOf(to) } }
    : null;
}

function isDoor(importer: string | null, to: Place): boolean {
  return (
    (to.kind !== "featureCore" && to.kind !== "coreModule") ||
    to.feature === importer ||
    (layout.doors[to.feature ?? ""] ?? []).includes(to.name)
  );
}

function doorsOf({ feature }: Place) {
  return { doors: (layout.doors[feature ?? ""] ?? []).join(", ") || "none" };
}

function violationInside(
  importer: string,
  target: string,
  from: Place,
  to: Place,
): Violation | null {
  const data = { importer, target, from: from.folder, to: to.folder };

  if (from.kind === "featureHttp" && to.kind === "featureHttp" && from.feature !== to.feature) {
    return { messageId: "sibling", data };
  }

  if (to.rank > from.rank) return { messageId: "higher", data };

  return isDoor(from.feature, to) ? null : { messageId: "door", data: { ...data, ...doorsOf(to) } };
}

export function isServerPath(path: string): boolean {
  return SERVER_ROOTS.some((root) => `${path}/`.startsWith(root)) || FEATURE_HTTP.test(path);
}

function violationOutsideTree(importer: string, target: string): Violation | null {
  if (isInExtension(importer) && target.startsWith("web/")) {
    return { messageId: "webInExtension", data: { importer, target } };
  }

  return isServerPath(target) && isBrowserSide(importer)
    ? { messageId: "server", data: { importer, target } }
    : null;
}

export function violationOf(importer: string, target: string): Violation | null {
  const to = placeOf(target);

  if (to === null) return violationOutsideTree(importer, target);

  const from = placeOf(importer);

  return from === null
    ? violationOutside(importer, target, to)
    : violationInside(importer, target, from, to);
}
