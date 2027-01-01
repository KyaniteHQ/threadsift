import type {
  AiExecution,
  AiTaskRequest,
  CliAiConnection,
  CliRecommendation,
  CliSelection,
} from "../contract/ai-contract.ts";
import type { CliUnavailable, ModelList } from "../contract/ai-settings-contract.ts";
import type { CliProvider } from "../contract/provider-families.ts";

export interface CliRunner {
  readonly provider: CliProvider;
  readonly recommendation: CliRecommendation | undefined;
  readonly modelList: ModelList;
  readonly inPlace: <Result>(
    signal: AbortSignal,
    work: () => Promise<Result>,
  ) => Promise<Result | null>;
  readonly run: <Result>(
    task: AiTaskRequest<Result>,
    signal: AbortSignal,
  ) => Promise<AiExecution<Result>>;
  readonly resolve: (config: Readonly<CliAiConnection>) => CliSelection;
  readonly signedIn: () => Promise<boolean>;
  readonly stop: () => void;
}

export function isUnavailable(
  adapter: Readonly<CliRunner | CliUnavailable>,
): adapter is CliUnavailable {
  return "reason" in adapter;
}

export type PictureRun =
  | { readonly kind: "made"; readonly webp: Uint8Array }
  | { readonly kind: "no-picture" }
  | { readonly kind: "failed" }
  | { readonly kind: "not-tried" };

export type PictureMaker = (request: string) => Promise<PictureRun>;

export interface AiRuntime {
  readonly cli: ReadonlyArray<CliRunner>;
  readonly unavailable: ReadonlyArray<CliUnavailable>;
  readonly pictures: PictureMaker | null;
}
