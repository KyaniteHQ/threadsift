export async function settledInOrder<const Calls extends ReadonlyArray<unknown>>(
  calls: Calls,
): Promise<{ -readonly [Index in keyof Calls]: Awaited<Calls[Index]> }> {
  await Promise.allSettled(calls);

  return Promise.all(calls);
}

export function startedAhead<Value>(call: Readonly<Promise<Value>>): Readonly<Promise<Value>> {
  call.catch(() => {});

  return call;
}
