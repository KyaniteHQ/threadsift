import { z } from "zod";

import { readRepository } from "./doc-lines.ts";
import {
  OPEN_FOLDERS,
  isMisplaced,
  layout,
  placeOf,
} from "./oxlint/threadsift/shared/core-layout.ts";
import type { Place } from "./oxlint/threadsift/shared/core-layout.ts";

const repository = readRepository();
const failures: Array<string> = [];
const features = layout.order.filter((folder) => !OPEN_FOLDERS.includes(folder));
const places = new Map<string, Place>();

for (const path of repository.files) {
  const place = placeOf(path);

  if (place !== null) places.set(path, place);
}

function pathsOfSide(sideKinds: ReadonlyArray<Place["kind"]>): Map<string, Array<string>> {
  const byName = new Map<string, Array<string>>();

  for (const [path, place] of places) {
    if (sideKinds.includes(place.kind)) {
      byName.set(place.name, [...(byName.get(place.name) ?? []), path]);
    }
  }

  return byName;
}

function checkPlaces(): void {
  for (const path of repository.files) {
    if (isMisplaced(path)) {
      failures.push(
        `${path} sits where the layout has no place for it; move it into src/core/contract, src/core/kernel, src/core/compose, directly into src/http, or into the core or http folder of a feature that order in tools/core-layout.json lists, under src/features`,
      );
    }
  }

  const withCore = new Set<string | null>();

  for (const { kind, feature } of places.values()) {
    if (kind === "featureCore") withCore.add(feature);
  }

  for (const feature of features) {
    if (!withCore.has(feature)) {
      failures.push(`order lists ${feature}, and src/features/${feature}/core holds no module`);
    }
  }

  for (const [side, kinds] of [
    ["core", ["base", "featureCore"]],
    ["http", ["sharedHttp", "routeList", "featureHttp"]],
  ] as const) {
    for (const [name, paths] of pathsOfSide(kinds)) {
      if (paths.length > 1) {
        failures.push(
          `${name} is on the ${side} side more than once (${paths.join(", ")}); a basename is unique within each side`,
        );
      }
    }
  }
}

const ModuleExports = z.record(z.string(), z.unknown());

async function checkStateOwners(): Promise<void> {
  const schema = ModuleExports.parse(await import("../src/core/kernel/schema.ts"));
  await Promise.all(
    Object.entries(layout.stateOwners).map(async ([table, { declaration, owner }]) => {
      if (places.get(declaration)?.folder === "src/core/kernel") {
        const tables = ModuleExports.parse(await import(`../${declaration}`));
        if (tables[table] === undefined || tables[table] !== schema[table]) {
          failures.push(
            `stateOwners expects ${table} from ${declaration} to be exported by the shared schema`,
          );
        }
      } else {
        failures.push(`stateOwners lists ${declaration} for ${table}, expected a kernel module`);
      }
      if (places.get(owner)?.kind !== "featureCore") {
        failures.push(`stateOwners lists ${table} under ${owner}, expected a feature core module`);
      }
    }),
  );
}

checkPlaces();
await checkStateOwners();

if (failures.length > 0) {
  process.stderr.write(
    `${failures.join("\n")}\n${failures.length} layout problems (tools/core-layout.json, docs/architecture/repository-layout.md)\n`,
  );
  process.exit(1);
}
