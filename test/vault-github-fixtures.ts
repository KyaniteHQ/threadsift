import { createHash } from "node:crypto";

import { vi } from "vitest";
import { z } from "zod";

import { networkResponseOf, wireResponseOf } from "../src/core/kernel/network.ts";
import type { Instance } from "./instance.ts";

const API = "https://api.github.com";

export const REPOSITORY = "owner/vault";
export const BRANCH = "main";
export const TOKEN = "github_pat_test";

const REPOSITORY_API = `${API}/repos/${REPOSITORY}`;

const WRITE_GAP_MS = 1000;

const CommitSchema = z.object({
  variables: z.object({
    input: z.object({
      branch: z.object({ repositoryNameWithOwner: z.string(), branchName: z.string() }),
      expectedHeadOid: z.string(),
      fileChanges: z.object({
        additions: z.array(z.object({ path: z.string(), contents: z.string() })),
        deletions: z.array(z.object({ path: z.string() })),
      }),
    }),
  }),
});

export interface Commit {
  readonly put: ReadonlyArray<string>;
  readonly deleted: ReadonlyArray<string>;
}

export type Answer = () => Response;

type Answering = (method: "GET" | "POST", commits: number) => Answer | null;

const NOT_FOUND = () => Response.json({ message: "Not Found" }, { status: 404 });

const sha = (kind: string, content: Buffer | string) =>
  createHash("sha1")
    .update(`${kind} ${String(Buffer.byteLength(content))}\0`)
    .update(content)
    .digest("hex");

interface Entry {
  readonly path: string;
  readonly type: "blob" | "tree";
  readonly sha: string;
}

export class GithubRepository {
  readonly files = new Map<string, Buffer>();
  readonly commits: Array<Commit> = [];
  requests = 0;
  stale = 0;
  now = Date.now();

  before: Answering = () => null;
  after: Answering = () => null;

  private readonly trees = new Map<string, ReadonlyArray<Entry>>();

  serve(instance: Instance): void {
    vi.spyOn(Date, "now").mockImplementation(() => this.now);
    vi.spyOn(instance.core.network, "get").mockImplementation((url, _signal, headers) =>
      this.answered("GET", headers, () => this.read(url)),
    );
    vi.spyOn(instance.core.network, "post").mockImplementation((url, body, _signal, headers) =>
      this.answered("POST", headers, () =>
        url === `${API}/graphql` ? this.commit(body) : NOT_FOUND(),
      ),
    );
  }

  text(): Record<string, string> {
    return Object.fromEntries(
      [...this.files].map(([path, bytes]) => [path, bytes.toString("utf8")] as const),
    );
  }

  private answered(method: "GET" | "POST", headers: HeadersInit | undefined, answer: Answer) {
    this.requests += 1;

    const refused = this.before(method, this.commits.length);
    const known = new Headers(headers).get("authorization") === `Bearer ${TOKEN}`;
    const given = refused === null ? (known ? answer() : NOT_FOUND()) : refused();
    const lost = this.after(method, this.commits.length);

    return Promise.resolve(networkResponseOf(wireResponseOf(lost === null ? given : lost())));
  }

  private head(): string {
    return sha("commit", `${String(this.commits.length)} ${this.tree("")}`);
  }

  private tree(folder: string): string {
    const entries = new Map<string, Entry>();

    for (const [path, bytes] of this.files) {
      if (!path.startsWith(folder)) continue;

      const [name = "", ...rest] = path.slice(folder.length).split("/");

      if (rest.length === 0) {
        entries.set(name, { path: name, type: "blob", sha: sha("blob", bytes) });
      } else if (!entries.has(name)) {
        entries.set(name, { path: name, type: "tree", sha: this.tree(`${folder}${name}/`) });
      }
    }

    const listed = [...entries.values()];
    const id = sha("tree", JSON.stringify(listed));

    this.trees.set(id, listed);

    return id;
  }

  private read(url: string): Response {
    if (url === `${REPOSITORY_API}/git/ref/heads/${BRANCH}`) {
      return Response.json({ object: { sha: this.head() } });
    }

    if (url === `${REPOSITORY_API}/git/commits/${this.head()}`) {
      return Response.json({ tree: { sha: this.tree("") } });
    }

    const tree = this.trees.get(url.slice(`${REPOSITORY_API}/git/trees/`.length));

    return tree === undefined ? NOT_FOUND() : Response.json({ truncated: false, tree });
  }

  private commit(body: string): Response {
    const { input } = CommitSchema.parse(JSON.parse(body)).variables;
    const { additions, deletions } = input.fileChanges;

    if (
      input.branch.repositoryNameWithOwner !== REPOSITORY ||
      input.branch.branchName !== BRANCH ||
      deletions.some(({ path }) => !this.files.has(path))
    ) {
      return Response.json({ errors: [{ type: "NOT_FOUND", message: "No such file" }] });
    }

    if (input.expectedHeadOid !== this.head()) {
      this.stale += 1;

      return Response.json({ errors: [{ type: "STALE_DATA", message: "Expected another head" }] });
    }

    this.now += WRITE_GAP_MS;

    for (const { path } of deletions) this.files.delete(path);

    for (const { path, contents } of additions) {
      this.files.set(path, Buffer.from(contents, "base64"));
    }

    this.commits.push({
      put: additions.map(({ path }) => path),
      deleted: deletions.map(({ path }) => path),
    });

    return Response.json({ data: { createCommitOnBranch: { commit: { oid: this.head() } } } });
  }
}
