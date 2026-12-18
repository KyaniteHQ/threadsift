import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { extensionRelease, zipName } from "./extension-files.ts";
import { CHANGELOG, checkHeadline, releaseSection } from "./release-changelog.ts";
import { localTags } from "./release-git.ts";
import {
  MAX_DIGITS,
  ROOT,
  ReleaseError,
  compare,
  format,
  newest,
  parseTag,
  tagOf,
} from "./release-versions.ts";
import type { Version } from "./release-versions.ts";

const USAGE = "usage: node tools/release-plan.ts <tag> [--outputs <file>] [--notes <file>]";
const IMAGE_TAG_MAX = 128;
const STORES = "the Chrome Web Store and Firefox Add-ons";

interface Plan {
  readonly lines: ReadonlyArray<string>;
  readonly outputs: ReadonlyArray<readonly [string, string]>;
  readonly notes: (image: string) => string;
}

function versionOfTag(tag: string): Version {
  const version = parseTag(tag);
  if (version === undefined) {
    throw new ReleaseError(
      `${tag} is not a version tag: write v<major>.<minor>.<patch>, each number at most ${MAX_DIGITS} digits, add -rc.<N> for a release candidate, and leave out +<build>`,
    );
  }
  const name = format(version);
  if (name.length > IMAGE_TAG_MAX) {
    throw new ReleaseError(
      `${tag} is too long: an image tag holds at most ${IMAGE_TAG_MAX} characters, and ${name} has ${name.length}`,
    );
  }
  return version;
}

interface Moves {
  readonly decisions: ReadonlyArray<string>;
  readonly moved: ReadonlyArray<string>;
  readonly newestStable: boolean;
  readonly previous: Version | undefined;
}

function branchDecision(tag: string, version: Version, newerAny: Version | undefined): string {
  if (version.rc !== undefined) {
    return "stay     branch release: a release candidate never moves it";
  }
  return newerAny === undefined
    ? `move     branch release to the commit of ${tag}`
    : `stay     branch release: ${tagOf(newerAny)} is newer`;
}

function storesDecision(version: Version, newerAny: Version | undefined): string {
  if (version.rc !== undefined) {
    return "stay     Extension stores: a release candidate never reaches a store";
  }
  return newerAny === undefined
    ? `submit   the Extension ${format(version)} to ${STORES}`
    : `stay     Extension stores: ${tagOf(newerAny)} is newer, and a store refuses a version below the one it holds`;
}

function movesOf(tag: string, version: Version, tags: ReadonlyArray<Version>): Moves {
  const stable = tags.filter((other) => other.rc === undefined && compare(other, version) !== 0);
  const newer = (within: (other: Version) => boolean): Version | undefined =>
    newest(stable.filter((other) => compare(other, version) > 0 && within(other)));
  const newerAny = newer(() => true);
  const moved: Array<string> = [];
  const moving = (label: string, ahead: Version | undefined): string => {
    if (version.rc !== undefined) {
      return `stay     image tag ${label}: a release candidate moves no moving tag`;
    }
    if (ahead !== undefined) {
      return `stay     image tag ${label}: ${tagOf(ahead)} is newer`;
    }
    moved.push(label);
    return `move     image tag ${label} to ${format(version)}`;
  };
  const kind =
    version.rc === undefined
      ? `${tag} is a stable release.`
      : `${tag} is a release candidate of ${version.major}.${version.minor}.${version.patch}.`;
  const { major, minor } = version;
  const decisions = [
    kind,
    `publish  image tag ${format(version)}`,
    moving(
      `${major}.${minor}`,
      newer((other) => other.major === major && other.minor === minor),
    ),
    moving(
      String(major),
      newer((other) => other.major === major),
    ),
    moving("latest", newerAny),
    branchDecision(tag, version, newerAny),
    storesDecision(version, newerAny),
  ];
  return {
    decisions,
    moved,
    newestStable: version.rc === undefined && newerAny === undefined,
    previous: newest(stable.filter((other) => compare(other, version) < 0)),
  };
}

function planOf(
  tag: string,
  changelog: string,
  tags: ReadonlyArray<Version>,
  extension: string,
): Plan {
  const version = versionOfTag(tag);
  const name = format(version);
  const candidate = version.rc !== undefined;
  const { decisions, moved, newestStable, previous } = movesOf(tag, version, tags);
  const section = releaseSection(changelog, version);
  checkHeadline(version, section.headline);
  const title =
    candidate || version.patch !== 0
      ? `Threadsift ${name}`
      : `Threadsift ${version.major}.${version.minor}${section.headline === undefined ? "" : `: ${section.headline.trim()}`}`;
  const files = (["chrome", "firefox", "sources"] as const).map((kind) =>
    zipName({ name: extension, version: name }, kind),
  );
  const since = candidate ? undefined : previous;
  return {
    lines: [
      ...decisions,
      `create   ${candidate ? "GitHub prerelease" : "GitHub Release"} "${title}"${newestStable ? ", marked latest" : ""}, with the notes of "${section.heading}" in ${CHANGELOG}${since === undefined ? "" : `, and the pull requests since ${tagOf(since)}`}`,
      `attach   ${files.join(" ")}`,
    ],
    outputs: [
      ["version", name],
      ["image_tags", [name, ...moved].join(" ")],
      ["move_release", String(newestStable)],
      ["submit_stores", String(newestStable)],
      ["prerelease", String(candidate)],
      ["release_files", files.join(" ")],
      ["title", title],
      ["notes_start_tag", since === undefined ? "" : tagOf(since)],
    ],
    notes: (image) => {
      const also =
        moved.length === 0
          ? ""
          : `, also tagged ${moved.map((label) => `\`${label}\``).join(", ")}`;
      return `${section.notes === "" ? "" : `${section.notes}\n\n`}Image: \`${image}:${name}\`${also}, for \`linux/amd64\` and \`linux/arm64\`.\n`;
    },
  };
}

function parsedArguments() {
  try {
    return parseArgs({
      options: {
        outputs: { type: "string" },
        notes: { type: "string" },
      },
      allowPositionals: true,
    });
  } catch (error) {
    throw new ReleaseError(USAGE, { cause: error });
  }
}

try {
  const { values, positionals } = parsedArguments();
  const [tag] = positionals;
  if (positionals.length !== 1 || tag === undefined) {
    throw new ReleaseError(USAGE);
  }
  const image = process.env["IMAGE"];
  if (values.notes !== undefined && (image === undefined || image === "")) {
    throw new ReleaseError(
      "set IMAGE to the image name, as the release workflow does, to write the notes",
    );
  }
  const plan = planOf(
    tag,
    readFileSync(join(ROOT, CHANGELOG), "utf8"),
    localTags(),
    extensionRelease().name,
  );
  process.stdout.write(`${plan.lines.join("\n")}\n`);
  if (values.outputs !== undefined) {
    appendFileSync(
      values.outputs,
      plan.outputs.map(([key, value]) => `${key}=${value}\n`).join(""),
    );
  }
  if (values.notes !== undefined && image !== undefined) {
    writeFileSync(values.notes, plan.notes(image));
  }
} catch (error) {
  if (!(error instanceof ReleaseError)) {
    throw error;
  }
  process.stderr.write(`release-plan: ${error.message}\n`);
  process.exitCode = 1;
}
