export interface Measured {
  readonly sideways: ReadonlyArray<string>;
  readonly smallTargets: ReadonlyArray<string>;
  readonly smallText: ReadonlyArray<string>;
  readonly cutText: ReadonlyArray<string>;
  readonly nearEdges: ReadonlyArray<string>;
}

export interface Floors {
  readonly target: number;
  readonly text: number;
  readonly nearEdge: number;
  readonly within?: string;
}

export const hiddenHeight = (): number =>
  Math.max(
    0,
    ...[...document.querySelectorAll("*")].map((element) =>
      ["auto", "scroll"].includes(getComputedStyle(element).overflowY) &&
      element.clientWidth > window.innerWidth / 2
        ? element.scrollHeight - element.clientHeight
        : 0,
    ),
  );

export function stretchApp([visible, full]: readonly [visible: number, full: number]): void {
  const app = document.querySelector<HTMLElement>(".app");

  app?.style.setProperty("--vh", `${String(visible)}px`);
  app?.style.setProperty("height", `${String(full)}px`);
}

export function measure({ target, text, nearEdge, within = "*" }: Floors): Measured {
  const root = document.querySelector(".app") ?? document.body;
  const width = document.documentElement.clientWidth;

  const labelLength = 32;
  const unseen = ".vh, .skip, [inert], [aria-hidden='true']";
  const controls =
    "a[href], button, select, summary, textarea, input, [role='button'], [role='tab'], [role='switch'], [role='radio']";
  const inText = "a[href], mark, mark *";
  const savedText = ".prose, .cm-text, blockquote";
  const sentences = "p, h1, h2, h3, h4";
  const ownScroll = "pre, pre *, :has(> table), :has(> table) *";
  const groups = "main, header, section, article, li, form, nav, aside";
  const filled = ".btn:not(.btn-quiet)";
  const clear = "rgba(0, 0, 0, 0)";
  const range = document.createRange();

  const nameOf = (element: Element) => {
    const classes = [...element.classList].slice(0, 2).map((name) => `.${name}`);
    const words = (element.getAttribute("aria-label") ?? element.textContent).trim();

    return `${element.tagName.toLowerCase()}${classes.join("")} "${words.replaceAll(/\s+/gu, " ").slice(0, labelLength)}"`;
  };

  const drawn = (element: Element) =>
    element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
    element.closest(unseen) === null;

  const clips = new Set(["hidden", "clip"]);

  const hides = (element: Element) =>
    clips.has(getComputedStyle(element).overflowX) && element.clientWidth > 1;

  const isHeld = (element: Element | null): boolean =>
    element !== null &&
    element !== root &&
    (hides(element) || element.matches(ownScroll) || isHeld(element.parentElement));

  const all = [...root.querySelectorAll("*")].filter((element) => drawn(element));

  const sideways = all.flatMap((element) => {
    const box = element.getBoundingClientRect();
    const outside = box.width > 1 && (box.right > width + 1 || box.left < -1);
    const slides =
      ["auto", "scroll"].includes(getComputedStyle(element).overflowX) &&
      element.scrollWidth > element.clientWidth + 1 &&
      !element.matches(ownScroll);

    return slides || (outside && !isHeld(element.parentElement)) ? [nameOf(element)] : [];
  });

  const labels = [...root.querySelectorAll("label")];

  const answers = (element: Element, hit: Element | null) =>
    element.contains(hit) ||
    labels.some((label) => label.control === element && label.contains(hit));

  const reachOf = (element: Element, x: number, y: number, across: boolean) => {
    const steps = [-1, 1].map((direction) => {
      let far = 0;

      while (far < target) {
        const offset = direction * (far + 1);
        const hit = document.elementFromPoint(across ? x + offset : x, across ? y : y + offset);

        if (!answers(element, hit)) break;
        far += 1;
      }

      return far;
    });

    return steps.reduce((sum, far) => sum + far, 1);
  };

  const smallTargets = (target > 0 ? all : []).flatMap((element) => {
    const sentence = element.closest(sentences)?.textContent.trim() ?? "";
    const isWord =
      element.matches(inText) &&
      (element.closest(savedText) !== null ||
        sentence.length > element.textContent.trim().length) &&
      getComputedStyle(element).display === "inline";

    if (!element.matches(controls) || isWord || element.closest(within) === null) return [];

    const [box] = element.getClientRects();

    if (box === undefined || box.top < 0 || box.bottom > window.innerHeight) return [];

    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;

    if (!answers(element, document.elementFromPoint(x, y))) return [];

    const wide = reachOf(element, x, y, true);
    const high = reachOf(element, x, y, false);

    return wide < target - 1 || high < target - 1
      ? [`${nameOf(element)} ${wide.toFixed(0)}x${high.toFixed(0)}`]
      : [];
  });

  const texts = all.filter((element) =>
    [...element.childNodes].some(
      (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "",
    ),
  );

  const smallText = texts.flatMap((element) => {
    const { fontSize } = getComputedStyle(element);

    return Number(fontSize.replace("px", "")) < text ? [`${nameOf(element)} ${fontSize}`] : [];
  });

  const clipperOf = (element: Element | null): Element | null => {
    if (element === null || element === root) return null;

    const { textOverflow, webkitLineClamp } = getComputedStyle(element);

    if (textOverflow === "ellipsis" || webkitLineClamp !== "none") return null;

    return hides(element) ? element : clipperOf(element.parentElement);
  };

  const cutText = texts.flatMap((element) => {
    const clipper = clipperOf(element);

    if (clipper === null) return [];

    range.selectNodeContents(element);

    const written = range.getBoundingClientRect();
    const box = clipper.getBoundingClientRect();

    return written.right > box.right + 1 ||
      written.left < box.left - 1 ||
      written.bottom > box.bottom + 2 ||
      written.top < box.top - 2
      ? [nameOf(element)]
      : [];
  });

  const boxed = (element: Element) => {
    const { backgroundColor, backgroundImage, borderInlineStartWidth, borderInlineStartColor } =
      getComputedStyle(element);

    return (
      backgroundColor !== clear ||
      backgroundImage !== "none" ||
      (borderInlineStartWidth !== "0px" && borderInlineStartColor !== clear)
    );
  };

  const startsOf = (element: Element) => {
    range.selectNodeContents(element);

    const written = Math.round(range.getBoundingClientRect().left);

    return boxed(element) ? [written, Math.round(element.getBoundingClientRect().left)] : [written];
  };

  const grouped = Map.groupBy(nearEdge > 0 ? texts : [], (element) => element.closest(groups));

  const nearEdges = [...root.querySelectorAll(groups)].flatMap((group) => {
    const placed = (grouped.get(group) ?? []).flatMap((element) =>
      element.closest(filled) === null ? [{ element, starts: startsOf(element) }] : [],
    );

    return placed.flatMap(({ element, starts }, index) => {
      const near = placed.slice(index + 1).find((other) => {
        const apart = Math.min(
          ...starts.flatMap((start) => other.starts.map((far) => Math.abs(start - far))),
        );

        return apart > 1 && apart <= nearEdge;
      });

      return near === undefined
        ? []
        : [
            `${String(starts[0])} ${nameOf(element)} / ${String(near.starts[0])} ${nameOf(near.element)}`,
          ];
    });
  });

  return { sideways, smallTargets, smallText, cutText, nearEdges };
}
