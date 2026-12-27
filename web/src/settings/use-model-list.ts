import { useCallback, useEffect, useState } from "react";

import { ModelListRequestSchema } from "../../../src/core/contract/ai-settings-contract.ts";
import type {
  ModelList,
  ModelListRequest,
  ModelOption,
  ModelUnlistedReason,
  UnsetModel,
} from "../../../src/core/contract/ai-settings-contract.ts";
import { PROVIDERS, withoutTrailingSlashes } from "../../../src/core/contract/provider-families.ts";
import type { Provider } from "../../../src/core/contract/provider-families.ts";
import { listAiModels } from "../data/ai-api.ts";

type ModelAnswer = ModelList | { readonly kind: "failed" };

export interface LiveRequest {
  readonly provider: Provider;
  readonly baseUrl: string;
  readonly key: string;
}

interface Snapshot {
  readonly request: ModelListRequest | null;
  readonly list: string;
  readonly provider: Provider;
  readonly revision: number;
  readonly seq: number;
}

interface Settled {
  readonly list: string;
  readonly seq: number;
  readonly answer: ModelAnswer;
}

export type ListView =
  | { readonly kind: "idle" }
  | { readonly kind: "loading" }
  | {
      readonly kind: "listed";
      readonly models: ReadonlyArray<ModelOption>;
      readonly source: "provider" | "cli" | "fixed";
      readonly unset: UnsetModel | undefined;
      readonly typedEfforts: ReadonlyArray<string> | undefined;
    }
  | { readonly kind: "unlisted"; readonly reason: ModelUnlistedReason | "failed" };

export type Listed = Extract<ListView, { readonly kind: "listed" }>;

function hasBaseUrl(provider: Provider): boolean {
  return "baseUrl" in PROVIDERS[provider].fields;
}

export function listIdOf(provider: Provider, baseUrl: string): string {
  return hasBaseUrl(provider) ? `${provider} ${withoutTrailingSlashes(baseUrl.trim())}` : provider;
}

function requestOf({ provider, baseUrl, key }: Readonly<LiveRequest>): ModelListRequest | null {
  const target = hasBaseUrl(provider) ? { provider, baseUrl } : { provider };
  const parsed = ModelListRequestSchema.safeParse(key === "" ? target : { ...target, key });

  return parsed.success ? parsed.data : null;
}

function snapshotOf(live: Readonly<LiveRequest>, revision: number, seq: number): Snapshot {
  return {
    request: requestOf(live),
    list: listIdOf(live.provider, live.baseUrl),
    provider: live.provider,
    revision,
    seq,
  };
}

async function answerOf(request: Readonly<ModelListRequest>): Promise<ModelAnswer> {
  try {
    return await listAiModels(request);
  } catch {
    return { kind: "failed" };
  }
}

function useSettled(snapshot: Readonly<Snapshot>): ModelAnswer | undefined {
  const [settled, setSettled] = useState<Settled | null>(null);

  if (settled !== null && settled.list !== snapshot.list) setSettled(null);

  useEffect(() => {
    const { request, seq } = snapshot;
    let current = true;

    const settle = async () => {
      if (request === null) return;

      const answer = await answerOf(request);

      if (current) setSettled({ seq, list: snapshot.list, answer });
    };

    void settle();

    return () => {
      current = false;
    };
  }, [snapshot]);

  return settled?.list === snapshot.list &&
    (settled.seq === snapshot.seq || settled.answer.kind === "listed")
    ? settled.answer
    : undefined;
}

function viewOf(
  { request, list }: Readonly<Snapshot>,
  live: Readonly<LiveRequest>,
  answer: ModelAnswer | undefined,
): ListView {
  if (list !== listIdOf(live.provider, live.baseUrl)) return { kind: "idle" };

  if (request === null) {
    return hasBaseUrl(live.provider) && live.baseUrl.trim() !== ""
      ? { kind: "unlisted", reason: "refused" }
      : { kind: "idle" };
  }

  if (answer === undefined) return { kind: "loading" };

  if (answer.kind === "failed") return { kind: "unlisted", reason: "failed" };

  if (answer.kind === "unlisted") return { kind: "unlisted", reason: answer.reason };

  const { models, source, unset, typedEfforts } = answer;

  return { kind: "listed", models, source, unset, typedEfforts };
}

function sameSnapshot(first: Readonly<Snapshot>, second: Readonly<Snapshot>): boolean {
  return (
    first.list === second.list && JSON.stringify(first.request) === JSON.stringify(second.request)
  );
}

export function useModelList(live: Readonly<LiveRequest>, revision: number) {
  const [snapshot, setSnapshot] = useState(() => snapshotOf(live, revision, 0));
  const answer = useSettled(snapshot);

  if (snapshot.provider !== live.provider || snapshot.revision !== revision) {
    setSnapshot(snapshotOf(live, revision, snapshot.seq + 1));
  }

  const leave = useCallback(() => {
    setSnapshot((last) => {
      const next = snapshotOf(live, revision, last.seq + 1);

      return sameSnapshot(last, next) ? last : next;
    });
  }, [live, revision]);

  const retry = useCallback(() => {
    setSnapshot((last) => ({ ...last, seq: last.seq + 1 }));
  }, []);

  return { view: viewOf(snapshot, live, answer), leave, retry } as const;
}
