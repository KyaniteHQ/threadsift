import { homedir } from "node:os";

import { z } from "zod";

import { apiRefusal, refusedAi } from "../../core/contract/ai-contract.ts";
import type { AiExecution } from "../../core/contract/ai-contract.ts";
import { PROVIDERS } from "../../core/contract/provider-families.ts";
import { PROBE_MS } from "../../core/contract/request-waits.ts";
import type { RunnerTask } from "../../core/kernel/ai-runtime.ts";
import { readOrAssume, report } from "../../core/kernel/failure-log.ts";
import { parsedJson } from "../../core/kernel/parsed-json.ts";
import { findBinary, inEmptyFolder, runProcess } from "./cli-process.ts";
import { signInFrom } from "./cli-sign-in.ts";
import type { SignIn } from "./cli-sign-in.ts";
import type { Slots } from "./slots.ts";
import { STDOUT_CAP, SlottedCli, exitCode, outputSchema, promptOf } from "./slotted-cli.ts";
import type { Attempt } from "./slotted-cli.ts";

export interface ClaudeEnvironment {
  readonly path: string;
  readonly configDir: string | undefined;
  readonly token: string | undefined;
}

const BINARY = "claude";
const SONNET_5_5_VERSION = /^(\d+)\.(\d+)\.(\d+) \(Claude Code\)\s*$/u;
const RECOMMENDED = { model: "claude-sonnet-5-5", effort: "medium" } as const;
const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
const ALIASES = ["fable", "opus", "sonnet", "haiku"] as const;
const VERSION_UNKNOWN = "claude-version-unknown";
const HELP_UNREADABLE = "claude-help-unreadable";
const EFFORT_HELP = /--effort <level>[^(]*\(([^)]*)\)/u;

function effortsInHelp(stdout: string): ReadonlyArray<string> | undefined {
  const printed = EFFORT_HELP.exec(stdout)?.[1];

  if (printed === undefined) return undefined;

  const levels = printed
    .split(",")
    .map((level) => level.trim())
    .filter((level) => EFFORTS.some((known) => known === level));

  return levels.length === 0 ? undefined : levels;
}

function supportsSonnet55(stdout: string): boolean | null {
  const parts = SONNET_5_5_VERSION.exec(stdout);
  if (parts === null) return null;

  const major = Number(parts[1]);
  const minor = Number(parts[2]);
  const patch = Number(parts[3]);

  return major > 2 || (major === 2 && (minor > 1 || (minor === 1 && patch >= 284)));
}

const EnvelopeSchema = z.object({
  is_error: z.boolean(),
  api_error_status: z.number().int().nullable().default(null),
  structured_output: z.unknown().optional(),
});

const StatusSchema = z.object({ loggedIn: z.boolean() });

function present(name: string, value: string | undefined): Array<[string, string]> {
  return value === undefined ? [] : [[name, value]];
}

function taskArguments(
  schema: string,
  { model, effort }: Readonly<RunnerTask<unknown, "cli">["config"]>,
): Array<string> {
  return [
    "-p",
    "--output-format",
    "json",
    "--json-schema",
    schema,
    "--safe-mode",
    "--tools",
    "",
    "--disable-slash-commands",
    "--strict-mcp-config",
    "--setting-sources",
    "",
    "--permission-mode",
    "dontAsk",
    "--permission-prompts",
    "none",
    "--no-session-persistence",
    ...(effort === undefined ? [] : ["--effort", effort]),
    ...(model === null ? [] : [`--model=${model}`]),
  ];
}

class ClaudeCode extends SlottedCli {
  readonly provider = PROVIDERS["claude-code"].id;
  readonly recommendation;
  readonly models;
  readonly listSource = "fixed";
  readonly unset;
  private readonly binary: string;
  private readonly environment: Readonly<ClaudeEnvironment>;

  constructor(
    binary: string,
    environment: Readonly<ClaudeEnvironment>,
    slots: Slots,
    recommendation: typeof RECOMMENDED | undefined,
    efforts: ReadonlyArray<string> | undefined,
  ) {
    super(slots);
    this.binary = binary;
    this.environment = environment;
    this.recommendation = recommendation;

    this.models = ALIASES.map((id) => ({ id, efforts }));
    this.unset = { id: recommendation?.model, efforts };
  }

  protected modelChoice(slug: string | null) {
    return { slug, levels: EFFORTS } as const;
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
    task: RunnerTask<Result, "cli">,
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
    return spawnClaude(this.binary, args, this.childEnvironment(), stdin, signal);
  }

  private childEnvironment() {
    const { configDir, token } = this.environment;

    return Object.fromEntries([
      ["HOME", homedir()],
      ["CLAUDE_CODE_DISABLE_ATTACHMENTS", "1"],
      ["CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "1"],
      ...present("CLAUDE_CONFIG_DIR", configDir),
      ...present("CLAUDE_CODE_OAUTH_TOKEN", token),
    ]);
  }

  private answerOf<Result>(
    schema: z.ZodType<Result>,
    { stdout, code }: Readonly<{ stdout: string; code: number | null }>,
  ): AiExecution<Result> | null {
    const envelope = parsedJson(EnvelopeSchema, stdout);

    if (envelope === null) return code === 0 ? refusedAi("no-json") : null;

    if (!envelope.is_error) {
      const parsed = schema.safeParse(envelope.structured_output);

      return parsed.success ? { kind: "done", result: parsed.data } : refusedAi("no-json");
    }

    return envelope.api_error_status === null ? null : apiRefusal(envelope.api_error_status);
  }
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
    version.kind === "exited" && version.code === 0 ? supportsSonnet55(version.stdout) : null;
  if (supports === null) report(VERSION_UNKNOWN, { kind: version.kind, exit: exitCode(version) });

  return supports === true ? RECOMMENDED : undefined;
}

async function effortsOf(binary: string) {
  const help = await spawnClaude(binary, ["--help"], {}, "", AbortSignal.timeout(PROBE_MS));
  const levels = help.kind === "exited" && help.code === 0 ? effortsInHelp(help.stdout) : undefined;

  if (levels === undefined) report(HELP_UNREADABLE, { kind: help.kind, exit: exitCode(help) });

  return levels;
}

export async function claudeCode(environment: Readonly<ClaudeEnvironment>, slots: Slots) {
  const binary = await findBinary(environment.path, BINARY);

  if (binary === null) {
    return { provider: PROVIDERS["claude-code"].id, reason: "binary-missing" } as const;
  }

  const recommendation = await readOrAssume(undefined, { event: VERSION_UNKNOWN, fields: {} }, () =>
    recommendationOf(binary),
  );

  const efforts = await readOrAssume(undefined, { event: HELP_UNREADABLE, fields: {} }, () =>
    effortsOf(binary),
  );

  return new ClaudeCode(binary, environment, slots, recommendation, efforts);
}
