export type Look = Readonly<Record<string, string>>;

const frame = () =>
  new Promise<void>((done) => {
    requestAnimationFrame(() => {
      done();
    });
  });

export function calm(frames: number, limit: number): Promise<void> {
  const end = performance.now() + limit;
  let left = frames;
  const watch = new MutationObserver(() => {
    left = frames;
  });

  watch.observe(document, { subtree: true, childList: true, characterData: true });

  const step = async (): Promise<void> => {
    await frame();
    left -= 1;

    if (left > 0 && performance.now() < end) await step();
  };

  return step().finally(() => {
    watch.disconnect();
  });
}

const ends = (animation: Animation) =>
  animation.timeline === document.timeline &&
  animation.effect?.getComputedTiming().endTime !== Infinity;

export async function still(): Promise<void> {
  await frame();
  await document.fonts.ready;
  await Promise.all(
    document
      .getAnimations()
      .flatMap((animation) => (ends(animation) ? [animation.finished.catch(() => null)] : [])),
  );
  await frame();
  await frame();
}

export async function showLook(key: string, look: Look): Promise<void> {
  localStorage.setItem(key, JSON.stringify(look));
  window.dispatchEvent(new StorageEvent("storage", { key }));
  await frame();
  await frame();

  const missing = Object.entries(look).filter(
    ([name, id]) => document.querySelector(`[data-${name}="${id}"]`) === null,
  );

  if (missing.length > 0) {
    throw new Error(`The app did not take over the Look ${JSON.stringify(missing)}.`);
  }

  await still();
}
