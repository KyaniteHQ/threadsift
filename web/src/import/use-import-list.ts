import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";

import { importNameOf, parseImportList, resumeOf } from "../../../src/core/contract/import-list.ts";
import type { Resume } from "../../../src/core/contract/import-list.ts";
import { readImportState } from "../data/import-api.ts";
import { skippedNotices } from "./import-skipped.ts";
import type { LinksBox } from "./use-import-input.ts";

export type Check =
  | { readonly status: "none" | "checking" | "failed" }
  | { readonly status: "ready"; readonly name: string; readonly resume: Resume };

interface Answer {
  readonly links: ReadonlyArray<string>;
  readonly attempt: number;
  readonly check: Check;
}

async function checkOf(links: ReadonlyArray<string>, signal: AbortSignal): Promise<Check> {
  const name = await importNameOf(links);

  try {
    const state = await readImportState(name, signal);

    return {
      status: "ready",
      name,
      resume: resumeOf(state === null ? null : state.cursor, links.length),
    };
  } catch {
    return { status: "failed" };
  }
}

export function useImportList(box: LinksBox) {
  const { text: deferred, draftLine } = useDeferredValue(box);
  const list = useMemo(() => parseImportList(deferred), [deferred]);
  const notices = useMemo(() => skippedNotices(list.skipped, draftLine), [list, draftLine]);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { links } = list;

  useEffect(() => {
    const controller = new AbortController();

    const read = async (): Promise<void> => {
      const check = await checkOf(links, controller.signal);

      if (!controller.signal.aborted) setAnswer({ links, attempt, check });
    };

    if (links.length > 0) void read();

    return () => {
      controller.abort();
    };
  }, [links, attempt]);

  const retry = useCallback(() => {
    setAttempt((count) => count + 1);
  }, []);

  const answered =
    box.text === deferred && answer?.links === links && answer.attempt === attempt
      ? answer.check
      : null;

  const check: Check =
    links.length === 0 ? { status: "none" } : (answered ?? { status: "checking" });

  return { list, notices, check, retry };
}
