import { useMemo } from "react";

import { putReadingProgress } from "./api.ts";
import { useVisitor } from "./database-context.ts";
import { withReadingProgress } from "./list-state.ts";
import type { SetList } from "./list-state.ts";
import { NO_PROGRESS_SENDER, createProgressSender } from "./progress-sender.ts";
import type { ProgressSender } from "./progress-sender.ts";

export function useProgressSender(setList: SetList, reload: () => void): ProgressSender {
  const visitor = useVisitor();
  const sender = useMemo(
    () =>
      createProgressSender(putReadingProgress, {
        answered: ({ id, readingProgress }) => {
          setList((current) => withReadingProgress(current, id, readingProgress));
        },
        reconcile: reload,
      }),
    [reload, setList],
  );

  return visitor ? NO_PROGRESS_SENDER : sender;
}
