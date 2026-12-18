import type { Expected } from "./extension-store-status.ts";
import { git, remoteTags } from "./release-git.ts";
import { ReleaseError, compare, format, newest, parseTag, tagOf } from "./release-versions.ts";
import type { Version } from "./release-versions.ts";

const DAY_MS = 86_400_000;

function stableOf(tag: string): Version {
  const parsed = parseTag(tag);
  if (parsed === undefined || parsed.rc !== undefined) {
    throw new ReleaseError(
      `${JSON.stringify(tag)} is not a stable release tag v<X.Y.Z>; a release candidate never reaches a store`,
    );
  }
  return parsed;
}

export function stableVersion(tag: string): string {
  return format(stableOf(tag));
}

function newestStable(): Version | undefined {
  return newest(
    remoteTags()
      .map((other) => other.version)
      .filter((version) => version.rc === undefined),
  );
}

export function newestStableTag(): string | undefined {
  const latest = newestStable();
  return latest === undefined ? undefined : tagOf(latest);
}

export function supersedingTag(tag: string): string | undefined {
  const version = stableOf(tag);
  const latest = newestStable();
  return latest !== undefined && compare(latest, version) > 0 ? tagOf(latest) : undefined;
}

export function tagged(tag: string): Expected {
  const version = stableVersion(tag);
  const created = git("for-each-ref", "--format=%(creatordate:unix)", `refs/tags/${tag}`);
  if (created === "") {
    throw new ReleaseError(`the clone holds no tag ${tag}; fetch the tags first`);
  }
  return {
    version,
    tag: { name: tag, days: Math.floor((Date.now() - Number(created) * 1000) / DAY_MS) },
  };
}
