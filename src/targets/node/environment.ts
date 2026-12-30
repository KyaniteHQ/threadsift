import { join, resolve } from "node:path";

import { z } from "zod";

import { shortOperatorCodes } from "../../core/contract/setup-code.ts";
import { FlagSchema, settingVariablesOf } from "../shared/settings.ts";
import type { SettingVariables } from "../shared/settings.ts";
import type { OperatorCodeOptions } from "./operator-code.ts";

export const REPOSITORY_ROOT = resolve(import.meta.dirname, "../../..");

const ProcessSchema = z.object({
  PORT: z
    .string()
    .regex(/^\d{1,5}$/u)
    .transform(Number)
    .pipe(z.int().max(65_535))
    .default(8080),
  HOST: z.union([z.ipv4(), z.ipv6()]).optional(),
  DATA_DIR: z.string().default(join(REPOSITORY_ROOT, ".data")),
  PATH: z.string().default(""),
  THREADSIFT_RESET_CODE_IN_LOG: FlagSchema.default("false"),
});

export interface NodeEnvironment {
  readonly port: number;
  readonly host: string | undefined;
  readonly dataDir: string;
  readonly variables: SettingVariables;
  readonly resetCodeInLog: boolean;
  readonly operator: OperatorCodeOptions;
}

function withoutEmpty(source: Readonly<NodeJS.ProcessEnv>): Readonly<NodeJS.ProcessEnv> {
  return Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ""));
}

export function nodeEnvironment(
  environment: Readonly<NodeJS.ProcessEnv> = process.env,
): NodeEnvironment {
  const source = withoutEmpty(environment);
  const {
    PORT: port,
    HOST: host,
    DATA_DIR: dataDir,
    PATH: path,
    THREADSIFT_RESET_CODE_IN_LOG: resetCodeInLog,
  } = ProcessSchema.parse(source);

  const variables = settingVariablesOf(environment);
  const [problem] = shortOperatorCodes(variables);
  if (problem !== undefined) throw new Error(problem);

  return {
    port,
    host,
    dataDir,
    variables,
    resetCodeInLog: resetCodeInLog === "true",
    operator: {
      fetchers: source["THREADSIFT_FETCHERS"],
      claude: {
        path,
        configDir: source["CLAUDE_CONFIG_DIR"],
        token: source["CLAUDE_CODE_OAUTH_TOKEN"],
        apiKey: source["ANTHROPIC_API_KEY"],
      },
      codex: { path, home: source["CODEX_HOME"], dataDir },
    },
  };
}
