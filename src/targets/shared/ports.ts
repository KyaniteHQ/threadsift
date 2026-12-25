import { resealedOnce } from "../../core/compose/sealed-reseal.ts";
import type { InstallTarget } from "../../core/contract/access-contract.ts";
import type { AiRuntime } from "../../core/kernel/ai-runtime.ts";
import type { Ports } from "../../core/kernel/ports.ts";
import { sealedSecrets } from "../../core/kernel/sealed-secret.ts";
import { nodeCrypto } from "./crypto.ts";
import { botReleaseOriginOf, publicOriginOf, xApiOriginOf } from "./public-origin.ts";
import type { Settings } from "./settings.ts";

export interface TargetAdapters extends Omit<Ports, "config" | "secrets" | "crypto" | "ai"> {
  readonly ai: Omit<AiRuntime, "zeroOpenRouterPrice">;
  readonly installTarget: InstallTarget;
}

export async function portsOf(
  {
    secretKey,
    zeroOpenRouterPrice,
    publicOrigin,
    xApiOrigin,
    botReleaseOrigin,
    ...plain
  }: Readonly<Settings>,
  { installTarget, ...adapters }: Readonly<TargetAdapters>,
): Promise<Ports> {
  const ports: Ports = {
    ...adapters,
    ai: {
      ...adapters.ai,
      binding: plain.demoMode ? null : adapters.ai.binding,
      zeroOpenRouterPrice,
    },
    secrets: await sealedSecrets(secretKey),
    crypto: nodeCrypto,
    config: {
      ...plain,
      installTarget,
      publicOrigin: publicOriginOf(publicOrigin),
      xApiOrigin: xApiOriginOf(xApiOrigin),
      botReleaseOrigin: botReleaseOriginOf(botReleaseOrigin),
    },
  };

  if (!ports.config.demoMode) await resealedOnce(ports);

  return ports;
}
