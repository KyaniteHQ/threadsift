import { ReleaseError, tagOf } from "./release-versions.ts";
import type { Version } from "./release-versions.ts";
import { escapeRegExp } from "./repository.ts";

export const CHANGELOG = "CHANGELOG.md";
export const REPOSITORY_FILES = "https://github.com/KyaniteHQ/threadsift/blob";
const UNRELEASED = "## Unreleased";

interface ReleaseSection {
  readonly heading: string;
  readonly headline: string | undefined;
  readonly notes: string;
}

interface ChangelogCut {
  readonly after: string;
  readonly heading: string;
  readonly notes: string;
}

function headingLines(changelog: string, pattern: Readonly<RegExp>): ReadonlyArray<number> {
  return changelog.split("\n").flatMap((line, index) => (pattern.test(line) ? [index] : []));
}

function sectionPattern(tag: string): RegExp {
  return new RegExp(`^## ${escapeRegExp(tag)}(?:: (.+))?$`, "u");
}

function notesBelow(changelog: string, heading: number): string {
  const lines = changelog.split("\n").slice(heading + 1);
  const end = lines.findIndex((line) => line.startsWith("## "));
  return (end === -1 ? lines : lines.slice(0, end)).join("\n").trim();
}

export function unreleasedNotes(changelog: string): string {
  const found = headingLines(changelog, /^## Unreleased$/u);
  const [start] = found;
  if (found.length !== 1 || start === undefined) {
    throw new ReleaseError(
      `${CHANGELOG} must hold exactly one "${UNRELEASED}" heading, and it holds ${found.length}`,
    );
  }
  return notesBelow(changelog, start);
}

export function releaseSection(changelog: string, version: Version): ReleaseSection {
  if (version.rc !== undefined) {
    return { heading: UNRELEASED, headline: undefined, notes: unreleasedNotes(changelog) };
  }
  const tag = tagOf(version);
  const heading = `## ${tag}`;
  const pattern = sectionPattern(tag);
  const found = changelog.split("\n").flatMap((line, index) => {
    const match = pattern.exec(line);
    return match === null ? [] : [{ index, headline: match[1] }];
  });
  const [only] = found;
  if (found.length !== 1 || only === undefined) {
    throw new ReleaseError(
      `${CHANGELOG} must hold exactly one section headed "${heading}", and it holds ${found.length}`,
    );
  }
  const notes = notesBelow(changelog, only.index);
  if (notes === "") {
    throw new ReleaseError(`the section "${heading}" of ${CHANGELOG} is empty`);
  }
  return { heading, headline: only.headline, notes };
}

export function checkHeadline(version: Version, headline: string | undefined): void {
  if (headline === undefined) {
    return;
  }
  if (version.rc !== undefined || version.patch !== 0) {
    throw new ReleaseError(
      `only a stable release with patch 0 takes a headline, and ${tagOf(version)} is not one`,
    );
  }
  if (headline.trim() === "" || headline.includes("\n")) {
    throw new ReleaseError("the headline must be one line of text");
  }
}

export function cutChangelog(
  changelog: string,
  version: Version,
  headline: string | undefined,
): ChangelogCut {
  const notes = unreleasedNotes(changelog);
  const tag = tagOf(version);
  if (headingLines(changelog, sectionPattern(tag)).length > 0) {
    throw new ReleaseError(`${CHANGELOG} already has a section for ${tag}`);
  }
  if (notes === "") {
    throw new ReleaseError(
      `${CHANGELOG} has nothing under "${UNRELEASED}"; write the notes of ${tag} there first`,
    );
  }
  const heading = headline === undefined ? `## ${tag}` : `## ${tag}: ${headline.trim()}`;
  return {
    after: changelog.replace(/^## Unreleased$/mu, () => `${UNRELEASED}\n\n${heading}`),
    heading,
    notes,
  };
}
