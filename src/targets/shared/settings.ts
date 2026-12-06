import { z } from "zod";

const SETTING_NAMES = [
  "THREADSIFT_DEMO_MODE",
  "SETUP_CODE",
  "PASSWORD_RESET_CODE",
  "THREADSIFT_SECRET_KEY",
  "THREADSIFT_PUBLIC_ORIGIN",
  "THREADSIFT_X_API_ORIGIN",
  "THREADSIFT_BOT_RELEASE_ORIGIN",
  "THREADSIFT_OPENROUTER_MAX_PRICE_ZERO",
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
}

export const FlagSchema = z.enum(["true", "false"]);

export function unsetWhenEmpty(value: string | undefined): string | undefined {
  return value === "" ? undefined : value;
}

export function settingsOf(variables: SettingVariables): Settings {
  const zeroOpenRouterPrice =
    FlagSchema.default("false").parse(variables.THREADSIFT_OPENROUTER_MAX_PRICE_ZERO) === "true";

  return {
    demoMode: FlagSchema.default("false").parse(variables.THREADSIFT_DEMO_MODE) === "true",
    setupCode: variables.SETUP_CODE,
    resetCode: variables.PASSWORD_RESET_CODE,
    publicOrigin: variables.THREADSIFT_PUBLIC_ORIGIN,
    xApiOrigin: variables.THREADSIFT_X_API_ORIGIN,
    botReleaseOrigin: variables.THREADSIFT_BOT_RELEASE_ORIGIN,
    secretKey: variables.THREADSIFT_SECRET_KEY,
    zeroOpenRouterPrice,
  };
}
