import { homedir } from "node:os";

import { z } from "zod";

import { refusedAi } from "../../core/contract/ai-contract.ts";
import type {
  AiExecution,
  AiTaskRequest,
  ResolvedCliConnection,
} from "../../core/contract/ai-contract.ts";
import { CLAUDE_CODE_PROVIDER } from "../../core/contract/provider-families.ts";
import { PROBE_MS } from "../../core/contract/request-waits.ts";
import { readOrAssume, report } from "../../core/kernel/failure-log.ts";
import { parsedJson } from "../../core/kernel/parsed-json.ts";
import {
  CLAUDE_EFFORTS,
  DOCUMENTED_MODELS,
  MODELS_REQUEST,
  claudeModelsOf,
} from "./claude-models.ts";
import type { ClaudeModels } from "./claude-models.ts";
import { findBinary, inEmptyFolder, runProcess } from "./cli-process.ts";
import type { Slots } from "./slots.ts";
import {
  STDOUT_CAP,
  SlottedCli,
  exitCode,
  outputSchema,
  promptOf,
  signInFrom,
  apiRefusal,
} from "./slotted-cli.ts";
import type { Attempt, ExitedEnd, SignIn } from "./slotted-cli.ts";

export interface ClaudeEnvironment {
  readonly path: string;
  readonly configDir: string | undefined;
  readonly token: string | undefined;
  readonly apiKey: string | undefined;
}

const BINARY = "claude";
const VERSION_OUTPUT = /^(\d+)\.(\d+)\.(\d+) \(Claude Code\)\s*$/u;
const RECOMMENDED = { model: "claude-sonnet-5-6", effort: "medium" } as const;
const VERSION_UNKNOWN = "claude-version-unknown";
const MODELS_UNKNOWN = "claude-models-unknown";

function supportsSonnet56(stdout: string): boolean | null {
  const parts = VERSION_OUTPUT.exec(stdout);
  if (parts === null) return null;

  const major = Number(parts[1]);
  const minor = Number(parts[2]);
  const patch = Number(parts[3]);

  return major > 2 || (major === 2 && (minor > 1 || (minor === 1 && patch >= 354)));
}

const EnvelopeSchema = z.object({
  is_error: z.boolean(),
  api_error_status: z.number().int().nullable().default(null),
  stop_reason: z.string().nullable().catch(null).default(null),
  result: z.string().catch("").default(""),
  structured_output: z.unknown().optional(),
  modelUsage: z.record(z.string(), z.unknown()).catch({}).default({}),
});

const FILTERED = /^API Error: (?:400 )?Output blocked by content filtering policy\.?(?:\n|$)/u;
const NOTHING_LEFT = /credit balance|reached your [\w ]*api usage limits/iu;

const StatusSchema = z.object({ loggedIn: z.boolean() });

function present(name: string, value: string | undefined): Array<[string, string]> {
  return value === undefined ? [] : [[name, value]];
}

const ISOLATED = [
  "--safe-mode",
  "--tools",
  "",
  "--disable-slash-commands",
  "--strict-mcp-config",
  "--setting-sources",
  "",
  "--no-session-persistence",
] as const;

const MODELS_ARGUMENTS = [
  "-p",
  "--input-format",
  "stream-json",
  "--output-format",
  "stream-json",
  "--verbose",
  ...ISOLATED,
] as const;

function taskArguments(
  schema: string,
  { model, effort }: Readonly<ResolvedCliConnection>,
): Array<string> {
  return [
    "-p",
    "--output-format",
    "json",
    "--json-schema",
    schema,
    ...ISOLATED,
    "--permission-mode",
    "dontAsk",
    "--permission-prompts",
    "none",
    ...(effort === undefined ? [] : ["--effort", effort]),
    ...(model === null ? [] : [`--model=${model}`]),
  ];
}

class ClaudeCode extends SlottedCli {
  readonly provider = CLAUDE_CODE_PROVIDER;
  readonly recommendation;
  readonly modelList;
  private readonly binary: string;
  private readonly environment: Readonly<ClaudeEnvironment>;

  constructor(
    binary: string,
    environment: Readonly<ClaudeEnvironment>,
    slots: Slots,
    recommendation: typeof RECOMMENDED | undefined,
    models: ClaudeModels,
  ) {
    super(slots);
    this.binary = binary;
    this.environment = environment;
    this.recommendation = recommendation;
    this.modelList = {
      ...models,
      unset: { id: recommendation?.model, efforts: CLAUDE_EFFORTS },
      typedEfforts: CLAUDE_EFFORTS,
    };
  }

  protected modelChoice(slug: string | null) {
    return { slug, levels: CLAUDE_EFFORTS } as const;
  }

  protected async probe(signal: AbortSignal): Promise<SignIn> {
    const end = await this.spawn(["auth", "status", "--json"], "", signal);

    return signInFrom(end, ({ stdout }) => {
      const status = parsedJson(StatusSchema, stdout);

      if (status === null) return "unknown";

      return status.loggedIn ? "signed-in" : "signed-out";
    });
  }

  protected async attempt<Result>(
    task: AiTaskRequest<Result>,
    signal: AbortSignal,
  ): Promise<Attempt<Result>> {
    const end = await this.spawn(
      taskArguments(outputSchema(task.schema), task.config),
      promptOf(task),
      signal,
    );

    const result = this.outcome(end, (exited) => this.answerOf(task.schema, exited));

    return { result, code: exitCode(end) };
  }

  private spawn(args: ReadonlyArray<string>, stdin: string, signal: AbortSignal) {
    return spawnClaude(this.binary, args, childEnvironment(this.environment), stdin, signal);
  }

  private answerOf<Result>(
    schema: z.ZodType<Result>,
    { stdout, code }: Readonly<Pick<ExitedEnd, "stdout" | "code">>,
  ): AiExecution<Result> | null {
    const envelope = parsedJson(EnvelopeSchema, stdout);

    if (envelope === null) return code === 0 ? refusedAi("no-json") : null;

    if (!envelope.is_error) {
      const parsed = schema.safeParse(envelope.structured_output);

      return parsed.success
        ? { kind: "done", result: parsed.data, answeredBy: Object.keys(envelope.modelUsage) }
        : refusedAi("no-json");
    }

    const { api_error_status: status, stop_reason: stopped, result } = envelope;
    if (stopped === "refusal" || FILTERED.test(result)) return refusedAi("declined", status);
    if (status === null) return null;

    return NOTHING_LEFT.test(result) ? refusedAi("wrong-key", status) : apiRefusal(status);
  }
}

function childEnvironment({ configDir, token, apiKey }: Readonly<ClaudeEnvironment>) {
  return Object.fromEntries([
    ["HOME", homedir()],
    ["CLAUDE_CODE_DISABLE_ATTACHMENTS", "1"],
    ["CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "1"],
    ["CLAUDE_CODE_MAX_RETRIES", "3"],
    ...present("CLAUDE_CONFIG_DIR", configDir),
    ...present("CLAUDE_CODE_OAUTH_TOKEN", token),
    ...present("ANTHROPIC_API_KEY", apiKey),
  ]);
}

function spawnClaude(
  binary: string,
  args: ReadonlyArray<string>,
  extraEnv: Readonly<Record<string, string>>,
  stdin: string,
  signal: AbortSignal,
) {
  return inEmptyFolder((cwd) =>
    runProcess(
      { binary, args, extraEnv, cwd, stdin, stdoutCap: STDOUT_CAP, keepStdout: true },
      signal,
    ),
  );
}

async function recommendationOf(binary: string) {
  const version = await spawnClaude(binary, ["--version"], {}, "", AbortSignal.timeout(PROBE_MS));
  const supports =
    version.kind === "exited" && version.code === 0 ? supportsSonnet56(version.stdout) : null;
  if (supports === null) report(VERSION_UNKNOWN, { kind: version.kind, exit: exitCode(version) });

  return supports === true ? RECOMMENDED : undefined;
}

async function modelsOf(
  binary: string,
  environment: Readonly<ClaudeEnvironment>,
): Promise<ClaudeModels> {
  const end = await spawnClaude(
    binary,
    MODELS_ARGUMENTS,
    childEnvironment(environment),
    MODELS_REQUEST,
    AbortSignal.timeout(PROBE_MS),
  );
  const listed = end.kind === "exited" ? claudeModelsOf(end.stdout) : null;
  if (listed === null) report(MODELS_UNKNOWN, { kind: end.kind, exit: exitCode(end) });

  return listed ?? DOCUMENTED_MODELS;
}

export async function claudeCode(environment: Readonly<ClaudeEnvironment>, slots: Slots) {
  const binary = await findBinary(environment.path, BINARY);

  if (binary === null) {
    return { provider: CLAUDE_CODE_PROVIDER, reason: "binary-missing" } as const;
  }

  const [recommendation, models] = await Promise.all([
    readOrAssume(undefined, { event: VERSION_UNKNOWN, fields: {} }, () => recommendationOf(binary)),
    readOrAssume(DOCUMENTED_MODELS, { event: MODELS_UNKNOWN, fields: {} }, () =>
      modelsOf(binary, environment),
    ),
  ]);

  return new ClaudeCode(binary, environment, slots, recommendation, models);
}
