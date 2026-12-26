export interface Resources {
  readonly own: <Held>(held: Held, label: string, release: (held: Held) => Promise<void>) => Held;
  readonly releaseAll: () => Promise<void>;
}

interface Owned {
  readonly label: string;
  readonly release: () => Promise<void>;
}

async function releaseInOrder(owned: ReadonlyArray<Owned>): Promise<void> {
  const [next, ...rest] = owned;

  if (next === undefined) return;
  try {
    await next.release();
  } catch (error) {
    process.stderr.write(`Cleanup of ${next.label} failed: ${String(error).slice(0, 300)}\n`);
  }
  await releaseInOrder(rest);
}

export function resources(): Resources {
  const owned: Array<Owned> = [];
  let released = Promise.resolve();

  return {
    own: (held, label, release) => {
      owned.push({ label, release: () => release(held) });

      return held;
    },
    releaseAll: () => {
      const batch = owned.splice(0).toReversed();

      released = released.then(() => releaseInOrder(batch));

      return released;
    },
  };
}
