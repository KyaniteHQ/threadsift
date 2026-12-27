import { refusedAi } from "../../../core/contract/ai-contract.ts";
import type { AiRefused, CliAiConnection } from "../../../core/contract/ai-contract.ts";
import type { AiSettingsInput } from "../../../core/contract/ai-settings-contract.ts";
import {
  keyOptional,
  PROVIDERS,
  hasKind,
  withoutTrailingSlashes,
} from "../../../core/contract/provider-families.ts";
import type { ProviderOf } from "../../../core/contract/provider-families.ts";
import type { AiPorts } from "../../../core/kernel/ports.ts";
import { SEALED_AS } from "../../../core/kernel/sealed-secret.ts";
import type { Sealer } from "../../../core/kernel/sealed-secret.ts";
import type { settings } from "../../../core/schema/ai-settings-tables.ts";
import { sealedKeyFor } from "./ai-load.ts";
import type { LoadedAi } from "./ai-load.ts";
import { allowsUrl, recommendationsOf, resolveCli, signedIn } from "./ai-run.ts";
import type { Stored } from "./provider-row.ts";

export type ModelSettingsInput = Exclude<AiSettingsInput, { readonly provider: ProviderOf<"bot"> }>;
type SettingsRow = Readonly<Omit<typeof settings.$inferSelect, "id">>;
type SettingsRefusal = AiRefused | { readonly kind: "recommendation-unavailable" };

async function nextCliSettings(
  ports: AiPorts,
  config: Readonly<CliAiConnection>,
  saved: Readonly<Stored> | undefined,
): Promise<SettingsRow | SettingsRefusal> {
  const { provider, choice } = config;
  if (
    choice === "recommended" &&
    recommendationsOf(ports.ai)[provider] === undefined &&
    !(saved?.provider === provider && saved.preference.choice === "recommended")
  ) {
    return { kind: "recommendation-unavailable" } as const;
  }

  const selection = resolveCli(ports.ai, config);
  if (selection.kind === "refused") return selection;
  if (!(await signedIn(ports.ai)).includes(provider)) return refusedAi("not-configured");

  return {
    provider,
    model: config.model ?? null,
    effort: config.effort ?? null,
    cliChoice: choice,
    baseUrl: null,
    sealedKey: null,
  } as const;
}

async function nextSealedKey(
  sealer: Sealer | null,
  input: Readonly<Extract<ModelSettingsInput, { provider: ProviderOf<"http"> }>>,
  scope: Readonly<{ sealed: string | null; baseUrl: string }>,
): Promise<{ sealedKey: string | null } | AiRefused> {
  const { sealed, baseUrl } = scope;

  if (keyOptional(input.provider) && input.key === undefined && sealed === null) {
    return { sealedKey: null };
  }

  if (sealer === null) return refusedAi("secret-missing");

  if (input.key === undefined && sealed === null) return refusedAi("key-needed");

  const key =
    input.key ??
    (sealed === null ? null : await sealer.open(sealed, SEALED_AS.providerKey, baseUrl));

  return key === null
    ? refusedAi("secret-missing")
    : { sealedKey: await sealer.seal(key, SEALED_AS.providerKey, baseUrl) };
}

export async function nextSettings(
  ports: AiPorts,
  { sealer, saved }: Readonly<Pick<LoadedAi, "sealer" | "saved">>,
  input: Readonly<ModelSettingsInput>,
): Promise<SettingsRow | SettingsRefusal> {
  if (hasKind("binding", input)) {
    return { ...input, effort: null, cliChoice: null, baseUrl: null, sealedKey: null } as const;
  }

  if (hasKind("cli", input)) return nextCliSettings(ports, { ...input, kind: "cli" }, saved);

  const baseUrl =
    "baseUrl" in input ? withoutTrailingSlashes(input.baseUrl) : PROVIDERS[input.provider].url;

  if (!allowsUrl(ports.ai, baseUrl)) return refusedAi("refused");

  const sealed = sealedKeyFor(saved, { provider: input.provider, baseUrl });

  const credential = await nextSealedKey(sealer, input, { sealed, baseUrl });

  if ("kind" in credential) return credential;

  return {
    provider: input.provider,
    model: input.model,
    baseUrl,
    ...credential,
    effort: "effort" in input ? (input.effort ?? null) : null,
    cliChoice: null,
  } as const;
}
