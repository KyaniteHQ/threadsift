import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CHANGELOG, REPOSITORY_FILES } from "./release-changelog.ts";
import { call, git, remoteBranch } from "./release-git.ts";
import { ReleaseError, format, tagOf } from "./release-versions.ts";
import type { Version } from "./release-versions.ts";
import { withFolder } from "./remove-folder.ts";

const PULL_REQUEST_BODY_MAX = 65_536;

interface Edit {
  readonly path: string;
  readonly after: string;
  readonly change: string;
}

export interface ReleasePlan {
  readonly version: Version;
  readonly lines: ReadonlyArray<string>;
  readonly edits: ReadonlyArray<Edit>;
  readonly notes: string;
}

function commitRelease(plan: ReleasePlan, base: string, title: string): string {
  const folder = mkdtempSync(join(tmpdir(), "threadsift-release-"));
  return withFolder(folder, () => {
    const env = { GIT_INDEX_FILE: join(folder, "index") };
    call("git", ["read-tree", base], { env });
    for (const edit of plan.edits) {
      const blob = call("git", ["hash-object", "-w", "--stdin"], { input: edit.after });
      const [mode] = git("ls-tree", base, "--", edit.path).split(" ");
      call("git", ["update-index", "--cacheinfo", `${mode ?? "100644"},${blob},${edit.path}`], {
        env,
      });
    }
    const tree = call("git", ["write-tree"], { env });
    const date = git("show", "--no-patch", "--format=%cI", base);
    return call("git", ["commit-tree", tree, "-p", base, "-m", title], {
      env: { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
    });
  });
}

function pullRequestBody(plan: ReleasePlan, commit: string): string {
  const tag = tagOf(plan.version);
  const steps = [
    `Set every version to \`${format(plan.version)}\`${plan.version.rc === undefined ? ` and turn the changelog's Unreleased section into the section of \`${tag}\`` : ""}.`,
    "",
    `After the merge, tag the squash commit on \`main\` with \`${tag}\` and push the tag; the release workflow starts from the tag.`,
  ].join("\n");
  const whole = plan.notes === "" ? steps : `${steps}\n\n## Notes\n\n${plan.notes}`;
  return whole.length <= PULL_REQUEST_BODY_MAX
    ? whole
    : `${steps}\n\nThe notes are longer than a pull request can hold: read them in [${CHANGELOG}](${REPOSITORY_FILES}/${commit}/${CHANGELOG}).`;
}

export function publish(plan: ReleasePlan, base: string): void {
  const tag = tagOf(plan.version);
  const branch = `release-${tag}`;
  const title = `chore(release): ${tag}`;
  const commit = commitRelease(plan, base, title);
  const pushed = remoteBranch(branch);
  if (pushed !== undefined && pushed !== commit) {
    throw new ReleaseError(
      `origin already has a branch ${branch} at ${pushed}, which is not this release's commit ${commit}; when no pull request needs it, delete it with git push origin --delete ${branch}, then run the command again`,
    );
  }
  if (pushed === undefined) {
    git("push", "--quiet", "origin", `${commit}:refs/heads/${branch}`);
  }
  const open = call("gh", [
    "pr",
    "list",
    "--head",
    branch,
    "--state",
    "open",
    "--json",
    "url",
    "--jq",
    ".[].url",
  ]);
  const url =
    open === ""
      ? call(
          "gh",
          [
            "pr",
            "create",
            "--base",
            "main",
            "--head",
            branch,
            "--title",
            title,
            "--body-file",
            "-",
          ],
          { input: pullRequestBody(plan, commit) },
        )
      : open;
  process.stdout.write(`${open === "" ? "opened" : "already open:"} ${url}\n`);
}
