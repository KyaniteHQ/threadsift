import { z } from "zod";

import { hex, joinedBytes } from "../../../core/contract/encoding.ts";
import { vaultFailure } from "./vault-failure.ts";
import type { VaultEntry, VaultListing } from "./vault-paths.ts";
import type { vaultRequest } from "./vault-request.ts";

const VaultShaSchema = z.object({ sha: z.string().regex(/^[\da-f]{40}$/u) });
export const VaultRefSchema = z.object({ object: VaultShaSchema });
const CommitSchema = z.object({ tree: VaultShaSchema });
const TreeSchema = z.object({
  truncated: z.boolean(),
  tree: z.array(z.object({ path: z.string(), type: z.string(), sha: z.string() })),
});

type Tree = z.infer<typeof TreeSchema>;

type Request = Readonly<ReturnType<typeof vaultRequest>>;

const TEXT = new TextEncoder();

export async function gitBlobSha(bytes: Uint8Array): Promise<string> {
  const header = TEXT.encode(`blob ${String(bytes.length)}\0`);
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-1", joinedBytes([header, bytes]))));
}

export type VaultTree = VaultListing & Readonly<{ parent: string }>;

export async function vaultTree(request: Request, branch: string): Promise<VaultTree> {
  const parent = (
    await request.read(`/git/ref/heads/${encodeURIComponent(branch)}`, VaultRefSchema)
  ).object.sha;
  const root = (await request.read(`/git/commits/${parent}`, CommitSchema)).tree.sha;
  const trees = new Map<string, Promise<Tree>>();
  const read = (sha: string) => {
    const held = trees.get(sha);
    if (held !== undefined) return held;
    const pending = request.read(`/git/trees/${sha}`, TreeSchema);
    trees.set(sha, pending);
    pending.catch(() => {
      trees.delete(sha);
    });
    return pending;
  };
  async function at(sha: string, parts: ReadonlyArray<string>): Promise<Tree["tree"]> {
    const tree = await read(sha);
    if (tree.truncated) throw vaultFailure("invalid-response");
    const [next, ...rest] = parts;
    if (next === undefined) return tree.tree;
    const entry = tree.tree.find(({ path, type }) => path === next && type === "tree");
    return entry === undefined ? [] : at(entry.sha, rest);
  }
  return {
    parent,
    entries: async (folder) =>
      (await at(root, folder)).flatMap(({ path: name, type }): ReadonlyArray<VaultEntry> => {
        if (type === "tree") return [{ kind: "folder", name }];

        return type === "blob" ? [{ kind: "file", name, ours: true }] : [];
      }),
    held: async (folder, named) =>
      (await at(root, folder)).flatMap(({ path: name, type, sha }) =>
        type === "blob" && named(name)
          ? [{ name, held: { kind: "ours" as const, version: sha } }]
          : [],
      ),
  };
}
