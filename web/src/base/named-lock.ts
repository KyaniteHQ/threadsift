export async function underLock<Result>(
  name: string,
  step: () => Result,
): Promise<Awaited<Result>> {
  let begun = false;

  const run = (): Result => {
    begun = true;

    return step();
  };

  if (!("locks" in navigator)) return await run();

  try {
    return await navigator.locks.request(name, run);
  } catch (error) {
    if (begun) throw error;

    return await run();
  }
}
