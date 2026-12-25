import { useMemo } from "react";

import { useVisitor } from "../data/database-context.ts";
import { putReadingProgress } from "./api.ts";
import type { Copies } from "./copies.ts";
import type { ItemWrites } from "./item-writes.ts";
import { NO_PROGRESS_SENDER, createProgressSender } from "./progress-sender.ts";
import type { ProgressSender } from "./progress-sender.ts";

export function useProgressSender(
  writes: ItemWrites,
  { take, confirm }: Copies,
  reload: () => void,
): ProgressSender {
  const visitor = useVisitor();
  const sender = useMemo(
    () =>
      createProgressSender(putReadingProgress, writes, {
        answered: take,
        lost: reload,
        confirm,
      }),
    [confirm, reload, take, writes],
  );

  return visitor ? NO_PROGRESS_SENDER : sender;
}
