export type Look = Readonly<Record<string, string>>;

const FROZEN_MS = 1000;

const frame = () =>
  new Promise<void>((done) => {
    const timer = setTimeout(done, FROZEN_MS);

    requestAnimationFrame(() => {
      clearTimeout(timer);
      done();
    });
  });

const LATEST_PART_MS = 320;

export const latestPart = () =>
  new Promise<void>((done) => {
    setTimeout(done, LATEST_PART_MS);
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
  await Promise.allSettled(
    document.getAnimations().flatMap((animation) => (ends(animation) ? [animation.finished] : [])),
  );
  await frame();
  await frame();
}

const TAKEOVER_MS = 5000;

const missingFrom = (look: Look) =>
  Object.entries(look).filter(
    ([name, id]) => document.querySelector(`[data-${name}="${id}"]`) === null,
  );

async function takeover(look: Look, end = performance.now() + TAKEOVER_MS): Promise<void> {
  await frame();

  const missing = missingFrom(look);

  if (missing.length === 0) return;

  if (performance.now() > end) {
    throw new Error(`The app did not take over the Look ${JSON.stringify(missing)}.`);
  }

  await takeover(look, end);
}

export async function showLook(key: string, look: Look): Promise<void> {
  localStorage.setItem(key, JSON.stringify(look));
  window.dispatchEvent(new StorageEvent("storage", { key }));
  await takeover(look);
}
