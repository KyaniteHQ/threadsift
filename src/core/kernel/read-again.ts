export async function readAgainOnce<Result>(
  read: () => Promise<Result>,
  missed: (result: Result) => boolean,
): Promise<Result> {
  const first = await read();

  return missed(first) ? read() : first;
}
