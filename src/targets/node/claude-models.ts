import { z } from "zod";

import { AI_MODEL_MAX, ANTHROPIC_EFFORTS } from "../../core/contract/provider-families.ts";
import type { CliRunner } from "../../core/kernel/ai-runtime.ts";
import { parsedJson } from "../../core/kernel/parsed-json.ts";

const ALIASES = ["fable", "opus", "sonnet", "haiku"] as const;
const CLI_DEFAULT = "default";
const RELEASE_ID = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?:-\d{8})?$/u;

const Name = z.string().min(1).max(AI_MODEL_MAX);

const ModelSchema = z.object({
  value: Name,
  resolvedModel: Name.optional(),
  displayName: Name.optional(),
  supportedEffortLevels: z.array(z.string()).readonly().optional(),
});

const AnswerSchema = z.object({
  type: z.literal("control_response"),
  response: z.object({
    subtype: z.literal("success"),
    response: z.object({ models: z.array(ModelSchema).readonly() }),
  }),
});

type ListedModel = Readonly<z.infer<typeof ModelSchema>>;

export type ClaudeModels = Pick<CliRunner, "models" | "listSource">;

export const DOCUMENTED_MODELS: ClaudeModels = {
  listSource: "fixed",
  models: ALIASES.map((id) => ({ id, efforts: ANTHROPIC_EFFORTS })),
};

export const MODELS_REQUEST = `${JSON.stringify({
  type: "control_request",
  request_id: "models",
  request: { subtype: "initialize" },
})}\n`;

function releaseName(id: string): string | undefined {
  const [, family, major, minor] = RELEASE_ID.exec(id) ?? [];

  if (family === undefined || major === undefined) return undefined;

  const version = minor === undefined ? major : `${major}.${minor}`;

  return `${family.charAt(0).toUpperCase()}${family.slice(1)} ${version}`;
}

function optionOf({ value, resolvedModel, displayName, supportedEffortLevels }: ListedModel) {
  const label = releaseName(resolvedModel ?? value) ?? displayName;

  return {
    id: value,
    ...(label === undefined ? null : { label }),
    ...(resolvedModel === undefined ? null : { runs: resolvedModel }),
    efforts:
      supportedEffortLevels === undefined
        ? ANTHROPIC_EFFORTS
        : ANTHROPIC_EFFORTS.filter((level) => supportedEffortLevels.includes(level)),
  };
}

export function claudeModelsOf(stdout: string): ClaudeModels | null {
  const answer = stdout
    .split("\n")
    .map((line) => parsedJson(AnswerSchema, line))
    .find((line) => line !== null);

  const models = (answer?.response.response.models ?? [])
    .filter(({ value }) => value !== CLI_DEFAULT)
    .map((model) => optionOf(model));

  return models.length === 0 ? null : { listSource: "cli", models };
}
