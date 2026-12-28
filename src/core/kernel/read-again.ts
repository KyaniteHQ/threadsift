export async function readAgainOnce<Result>(
  read: () => Promise<Result>,
  missed: (result: Result) => boolean,
  signal: AbortSignal | null,
): Promise<Result> {
  const first = await read();

  if (!missed(first)) return first;

  signal?.throwIfAborted();

  return read();
}
