import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { DatabaseSync } from "node:sqlite";

import { z } from "zod";

const RAN = "sqlite.db.query";

const RanSchema = z.object({ sql: z.string(), database: z.instanceof(DatabaseSync) });

type Ran = z.infer<typeof RanSchema>;

export function watchedStatements(onRan: (ran: Ran) => void): Disposable {
  const note = (message: unknown) => {
    onRan(RanSchema.parse(message));
  };

  subscribe(RAN, note);

  return {
    [Symbol.dispose]: () => {
      unsubscribe(RAN, note);
    },
  };
}
