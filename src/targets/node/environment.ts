import { join, resolve } from "node:path";

import { z } from "zod";

import {
  RESET_CODE_MIN,
  SETUP_CODE_MIN,
  checkConfiguredCode,
} from "../../core/contract/setup-code.ts";
import { FlagSchema, type SettingVariables, settingVariablesOf } from "../shared/settings.ts";
import type { OperatorCodeOptions } from "./operator-code.ts";

export const REPOSITORY_ROOT = resolve(import.meta.dirname, "../../..");

const ProcessSchema = z.object({
  PORT: z.coerce.number().int().min(0).max(65_535).default(8080),
  HOST: z.union([z.ipv4(), z.ipv6()]).optional(),
  DATA_DIR: z.string().default(join(REPOSITORY_ROOT, ".data")),
  PATH: z.string().default(""),
  THREADSIFT_GROK_AUTO_UPDATE: FlagSchema.default("false"),
});

export interface NodeEnvironment {
  readonly port: number;
  readonly host: string | undefined;
  readonly dataDir: string;
  readonly variables: SettingVariables;
  readonly operator: OperatorCodeOptions;
}

function withoutEmpty(source: Readonly<NodeJS.ProcessEnv>): Readonly<NodeJS.ProcessEnv> {
  return Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ""));
}

export function nodeEnvironment(environment: Readonly<NodeJS.ProcessEnv>): NodeEnvironment {
  const source = withoutEmpty(environment);
  const {
    PORT: port,
    HOST: host,
    DATA_DIR: dataDir,
    PATH: path,
    THREADSIFT_GROK_AUTO_UPDATE: autoUpdate,
  } = ProcessSchema.parse(source);

  const variables = settingVariablesOf(environment);
  for (const [name, minimum] of [
    ["SETUP_CODE", SETUP_CODE_MIN],
    ["OWNER_RESET_CODE", RESET_CODE_MIN],
  ] as const) {
    if (checkConfiguredCode(variables[name], minimum).status === "short") {
      throw new Error(`${name} must be at least ${minimum} characters`);
    }
  }

  return {
    port,
    host,
    dataDir,
    variables,
    operator: {
      fetchers: source["THREADSIFT_FETCHERS"],
      claude: {
        path,
        configDir: source["CLAUDE_CONFIG_DIR"],
        token: source["CLAUDE_CODE_OAUTH_TOKEN"],
      },
      codex: { path, home: source["CODEX_HOME"], dataDir },
      grok: { path, home: source["GROK_HOME"], dataDir, autoUpdate: autoUpdate === "true" },
    },
  };
}
