import { z } from "zod";

import { COPY_SETTINGS } from "../../core/contract/daily-copy-contract.ts";
import type { CopyDestination } from "../../core/contract/daily-copy-contract.ts";
import { copyDestinationOf } from "./copy-destination.ts";

const SETTING_NAMES = [
  "THREADSIFT_DEMO_MODE",
  "SETUP_CODE",
  "OWNER_RESET_CODE",
  "THREADSIFT_SECRET_KEY",
  "THREADSIFT_PUBLIC_ORIGIN",
  "THREADSIFT_X_API_ORIGIN",
  "THREADSIFT_BOT_RELEASE_ORIGIN",
  "THREADSIFT_OPENROUTER_MAX_PRICE_ZERO",
  ...COPY_SETTINGS,
] as const;

export type SettingVariables = Readonly<
  Partial<Record<(typeof SETTING_NAMES)[number], string | undefined>>
>;

export function settingVariablesOf(source: Readonly<SettingVariables>): SettingVariables {
  return Object.fromEntries(SETTING_NAMES.map((name) => [name, unsetWhenEmpty(source[name])]));
}

export interface Settings {
  readonly demoMode: boolean;
  readonly setupCode: string | undefined;
  readonly resetCode: string | undefined;
  readonly publicOrigin: string | undefined;
  readonly xApiOrigin: string | undefined;
  readonly botReleaseOrigin: string | undefined;
  readonly secretKey: string | undefined;
  readonly zeroOpenRouterPrice: boolean;
  readonly dailyCopy: CopyDestination;
}

export const FlagSchema = z.enum(["true", "false"]);

function unsetWhenEmpty(value: string | undefined): string | undefined {
  return value === "" ? undefined : value;
}

function isOn(flag: string | undefined): boolean {
  return FlagSchema.default("false").parse(flag) === "true";
}

export function settingsOf(variables: SettingVariables): Settings {
  return {
    demoMode: isOn(variables.THREADSIFT_DEMO_MODE),
    setupCode: variables.SETUP_CODE,
    resetCode: variables.OWNER_RESET_CODE,
    publicOrigin: variables.THREADSIFT_PUBLIC_ORIGIN,
    xApiOrigin: variables.THREADSIFT_X_API_ORIGIN,
    botReleaseOrigin: variables.THREADSIFT_BOT_RELEASE_ORIGIN,
    secretKey: variables.THREADSIFT_SECRET_KEY,
    zeroOpenRouterPrice: isOn(variables.THREADSIFT_OPENROUTER_MAX_PRICE_ZERO),
    dailyCopy: copyDestinationOf(variables),
  };
}
