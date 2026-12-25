import type {
  AiExecution,
  AiTaskRequest,
  CliAiConnection,
  CliRecommendation,
  CliSelection,
} from "../contract/ai-contract.ts";
import type { CliUnavailable, ModelOption, UnsetModel } from "../contract/ai-settings-contract.ts";
import type { CliProvider } from "../contract/provider-families.ts";
import type { Fetch } from "./network.ts";

export type RunnerTask<Result, Kind extends AiTaskRequest<Result>["config"]["kind"]> = Omit<
  AiTaskRequest<Result>,
  "config"
> & {
  readonly config: Extract<AiTaskRequest<Result>["config"], { readonly kind: Kind }>;
};

type TaskRunner<Kind extends AiTaskRequest<never>["config"]["kind"]> = <Result>(
  task: RunnerTask<Result, Kind>,
  signal: AbortSignal,
) => Promise<AiExecution<Result>>;

export interface CliRunner {
  readonly provider: CliProvider;
  readonly recommendation: CliRecommendation | undefined;
  readonly models: ReadonlyArray<ModelOption>;
  readonly listSource: "cli" | "fixed";
  readonly unset: UnsetModel;
  readonly typedEfforts?: ReadonlyArray<string>;
  readonly run: TaskRunner<"cli">;
  readonly resolve: (config: Readonly<CliAiConnection>) => CliSelection;
  readonly signedIn: () => Promise<boolean>;
  readonly stop: () => void;
}

export function isUnavailable(
  adapter: Readonly<CliRunner | CliUnavailable>,
): adapter is CliUnavailable {
  return "reason" in adapter;
}

export interface AiRuntime {
  readonly publicOnly: boolean;
  readonly zeroOpenRouterPrice: boolean;
  readonly request: Fetch;
  readonly binding: TaskRunner<"binding"> | null;
  readonly cli: ReadonlyArray<CliRunner>;
  readonly unavailable: ReadonlyArray<CliUnavailable>;
}
