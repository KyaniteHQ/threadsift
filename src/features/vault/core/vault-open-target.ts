import type { JobPorts } from "../../../core/kernel/job-outcome.ts";
import { SEALED_AS } from "../../../core/kernel/sealed-secret.ts";
import { vaultFailure } from "./vault-failure.ts";
import { vaultGithub } from "./vault-github.ts";
import type { VaultLease } from "./vault-state.ts";

export async function openVaultTarget(
  ports: JobPorts,
  lease: Readonly<VaultLease>,
  signal: AbortSignal,
) {
  const { target } = lease;
  if (target.mode === "folder") {
    if (ports.vaultFolder === null) throw vaultFailure("folder-unavailable");
    return ports.vaultFolder(target.folder, signal);
  }
  const token = await ports.secrets?.open(target.sealedToken, SEALED_AS.vaultToken);
  if (token === null || token === undefined) throw vaultFailure("secret-missing");
  return vaultGithub(
    ports.network,
    { repository: target.repository, branch: target.branch, token },
    signal,
  );
}
