import { z } from "zod";

import { GITHUB_FILE_BYTES } from "../../../core/contract/vault-contract.ts";
import type { GithubVaultInput } from "../../../core/contract/vault-contract.ts";
import type { Network } from "../../../core/kernel/network.ts";
import { vaultHeldFiles, vaultLogMonths, vaultSubjects } from "../../../core/kernel/vault-paths.ts";
import type { VaultChange, VaultTarget } from "../../../core/kernel/vault-target.ts";
import { vaultRequest } from "./vault-request.ts";
import { VaultRefSchema, gitBlobSha, vaultTree } from "./vault-tree.ts";
import type { VaultTree } from "./vault-tree.ts";

const CommitSchema = z.object({
  data: z.object({ createCommitOnBranch: z.object({ commit: z.object({ oid: z.string() }) }) }),
});
const COMMIT =
  "mutation($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid } } }";

function commitBody(
  input: Readonly<GithubVaultInput>,
  parent: string,
  files: ReadonlyArray<VaultChange>,
): string {
  return JSON.stringify({
    query: COMMIT,
    variables: {
      input: {
        branch: { repositoryNameWithOwner: input.repository, branchName: input.branch },
        expectedHeadOid: parent,
        message: { headline: "Update Threadsift vault notes" },
        fileChanges: {
          additions: files.flatMap((file) =>
            file.kind === "put" ? [{ path: file.path, contents: file.bytes.toBase64() }] : [],
          ),
          deletions: files.flatMap((file) => (file.kind === "delete" ? [{ path: file.path }] : [])),
        },
      },
    },
  });
}

export function vaultGithub(
  network: Network,
  input: Readonly<GithubVaultInput>,
  signal: AbortSignal,
): VaultTarget {
  const request = vaultRequest(network, input, signal);
  let snapshot: Promise<VaultTree> | null = null;
  const treeOf = () => {
    snapshot ??= vaultTree(request, input.branch);
    return snapshot;
  };
  return {
    skipAbove: GITHUB_FILE_BYTES,
    verify: async () => {
      await request.read(`/git/ref/heads/${encodeURIComponent(input.branch)}`, VaultRefSchema);
    },
    prepare: () => Promise.resolve(),
    subjects: async () => vaultSubjects(await treeOf()),
    logMonths: async () => vaultLogMonths(await treeOf()),
    files: async (subject) => vaultHeldFiles(await treeOf(), subject),
    versionOf: gitBlobSha,
    write: async (operation) => {
      if (operation.files.length === 0) return;
      const base = await treeOf();
      await request.mutate({
        schema: CommitSchema,
        current: operation.current,
        body: commitBody(input, base.parent, operation.files),
      });
      snapshot = null;
    },
  };
}
