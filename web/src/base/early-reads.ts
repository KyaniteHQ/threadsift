interface EarlyRead {
  readonly database: string;
  readonly askedAt: number;
  readonly answer: Promise<Response | null>;
  readonly stop: () => void;
}

const FRESH_MS = 20_000;

const early = new Map<string, EarlyRead>();

export function keepEarly(
  database: string,
  path: string,
  ask: (signal: AbortSignal) => Promise<Response>,
): void {
  const controller = new AbortController();

  early.set(path, {
    database,
    askedAt: performance.now(),
    answer: ask(controller.signal).then(
      (response) => (response.ok ? response : null),
      () => null,
    ),
    stop: () => {
      controller.abort();
    },
  });
}

export function takeEarly(
  path: string,
  caller: AbortSignal | undefined,
): Promise<Response | null> | null {
  const taken = early.get(path);

  if (taken === undefined) return null;

  early.delete(path);

  if (caller?.aborted === true || performance.now() - taken.askedAt > FRESH_MS) {
    taken.stop();

    return null;
  }

  caller?.addEventListener("abort", taken.stop, { once: true });

  return taken.answer;
}

export function dropEarly(drops: (path: string, database: string) => boolean): void {
  for (const [path, { database, stop }] of early) {
    if (!drops(path, database)) continue;

    early.delete(path);
    stop();
  }
}
