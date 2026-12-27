import { watchedStatements } from "./database-connection.ts";

const HELD_BY_THE_OTHER = "database is locked";

export function landingWrite(write: () => void) {
  const faults = new Set<string>();
  let isWriting = false;
  let ran = 0;
  let landAt = 0;
  let landed = 0;

  const isDone = (): boolean => {
    isWriting = true;

    try {
      write();
      landed += 1;

      return true;
    } catch (error) {
      if (String(error).includes(HELD_BY_THE_OTHER)) return false;

      faults.add(String(error));

      return true;
    } finally {
      isWriting = false;
    }
  };

  const watch = watchedStatements(() => {
    if (isWriting) return;

    ran += 1;

    if (ran !== landAt || isDone()) return;

    queueMicrotask(() => {
      isDone();
    });
  });

  const during = async <Result>(at: number, run: () => Promise<Result>): Promise<Result> => {
    ran = 0;
    landAt = at;

    try {
      return await run();
    } finally {
      landAt = 0;
    }
  };

  return {
    faults,
    landed: () => landed,
    during,
    statementsOf: async <Result>(run: () => Promise<Result>): Promise<number> => {
      await during(0, run);

      return ran;
    },
    [Symbol.dispose]: () => {
      watch[Symbol.dispose]();
    },
  };
}
