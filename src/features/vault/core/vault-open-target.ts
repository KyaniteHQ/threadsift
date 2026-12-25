import type { JobPorts } from "../../../core/kernel/job-outcome.ts";
import { SEALED_AS } from "../../../core/kernel/sealed-secret.ts";
import { vaultFailure } from "../../../core/kernel/vault-failure.ts";
import { vaultGithub } from "./vault-github.ts";
import type { VaultLease } from "./vault-state.ts";

export async function openVaultTarget(
  ports: JobPorts,
  { saved }: Readonly<VaultLease>,
  signal: AbortSignal,
) {
  if (saved.mode === "folder") {
    if (ports.vaultFolder === null) throw vaultFailure("folder-unavailable");
    return ports.vaultFolder(saved.folder, signal);
  }
  const token = await ports.secrets?.open(saved.sealedToken, SEALED_AS.vaultToken);
  if (token === null || token === undefined) throw vaultFailure("secret-missing");
  return vaultGithub(
    ports.network,
    { repository: saved.repository, branch: saved.branch, token },
    signal,
  );
}
