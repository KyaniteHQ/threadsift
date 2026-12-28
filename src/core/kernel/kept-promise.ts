export interface KeptPromise<Value> {
  readonly get: () => Promise<Value>;
  readonly forget: () => void;
}

export function keptUntilRejected<Value>(start: () => Promise<Value>): KeptPromise<Value> {
  let kept: Promise<Value> | undefined;

  const forget = (): void => {
    kept = undefined;
  };

  return {
    get: () => {
      if (kept !== undefined) return kept;

      const started = start();

      kept = started;
      started.catch(() => {
        if (kept === started) forget();
      });

      return started;
    },
    forget,
  };
}
