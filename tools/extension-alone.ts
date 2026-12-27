import { FIRST_STABLE, beforeFirstStable, parseVersion } from "./release-versions.ts";

const MAIN_REF = "refs/heads/main";

interface AloneUpload {
  readonly event: string | undefined;
  readonly ref: string | undefined;
  readonly version: string;
  readonly carried: string;
  readonly stableTag: string | undefined;
}

export function refusalAlone(upload: Readonly<AloneUpload>): string | undefined {
  const { event, ref, version, carried, stableTag } = upload;
  if (event !== "workflow_dispatch" || ref !== MAIN_REF) {
    return `an upload of the Extension alone runs only in a manual run of the release workflow on main, and this run is ${event ?? "no workflow run"} on ${ref ?? "no ref"}`;
  }
  if (carried !== version) {
    return `extension/package.json carries ${carried}, but the run asks for ${version}`;
  }
  const parsed = parseVersion(version);
  if (parsed === undefined || parsed.rc !== undefined || !beforeFirstStable(parsed)) {
    return `${version} is not a stable version below ${FIRST_STABLE}, and from ${FIRST_STABLE} on the Extension reaches the stores only with the release of its tag`;
  }
  if (stableTag !== undefined) {
    return `the Extension goes to the stores alone only before the first stable release, and ${stableTag} exists; release a new version of everything instead`;
  }
  return undefined;
}
