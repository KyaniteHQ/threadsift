import type { InstanceConfig } from "../../core/contract/instance-config.ts";
import type { Ports } from "../../core/kernel/ports.ts";
import { sealedSecrets } from "../../core/kernel/sealed-secret.ts";
import { nodeCrypto } from "./crypto.ts";
import { botReleaseOriginOf, publicOriginOf, xApiOriginOf } from "./public-origin.ts";
import type { Settings } from "./settings.ts";

export interface TargetAdapters extends Omit<Ports, "config" | "secrets" | "crypto"> {
  readonly limits: Pick<
    InstanceConfig,
    "configHome" | "openingRequestLimit" | "restoreEntryLimit" | "restoreRowLimit" | "startedAt"
  >;
}

export async function portsOf(
  { secretKey, publicOrigin, xApiOrigin, botReleaseOrigin, ...plain }: Readonly<Settings>,
  { limits, ...adapters }: Readonly<TargetAdapters>,
): Promise<Ports> {
  return {
    ...adapters,
    secrets: await sealedSecrets(secretKey),
    crypto: nodeCrypto,
    config: {
      ...plain,
      ...limits,
      publicOrigin: publicOriginOf(publicOrigin),
      xApiOrigin: xApiOriginOf(xApiOrigin),
      botReleaseOrigin: botReleaseOriginOf(botReleaseOrigin),
    },
  };
}
