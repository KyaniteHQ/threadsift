import { NOTHING } from "../../../src/core/contract/nothing.ts";

export function whenOnPage(
  root: Element,
  find: () => HTMLElement | null,
  then: (found: HTMLElement) => void,
): () => void {
  const here = find();

  if (here !== null) {
    then(here);

    return NOTHING;
  }

  const changes = new MutationObserver(() => {
    const found = find();

    if (found === null) return;

    changes.disconnect();
    then(found);
  });

  changes.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class"],
  });

  return () => {
    changes.disconnect();
  };
}
