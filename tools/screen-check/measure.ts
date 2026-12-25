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
}

export function measure({ target, text, nearEdge }: Floors): Measured {
  const root = document.querySelector(".app") ?? document.body;
  const width = document.documentElement.clientWidth;

  const labelLength = 32;
  const unseen = ".vh, .skip, [inert], [aria-hidden='true']";
  const controls = "a[href], button, select, summary, [role='button'], [role='tab']";
  const savedText = ".prose, .cm-text, p, li p, blockquote";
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

  const scrollsSideways = (element: Element | null): boolean =>
    element !== null &&
    element !== root &&
    (getComputedStyle(element).overflowX !== "visible" || scrollsSideways(element.parentElement));

  const all = [...root.querySelectorAll("*")].filter((element) => drawn(element));

  const sideways = all.flatMap((element) => {
    const box = element.getBoundingClientRect();
    const outside = box.width > 1 && (box.right > width + 1 || box.left < -1);

    return outside && !scrollsSideways(element.parentElement) ? [nameOf(element)] : [];
  });

  const reachOf = (element: Element, x: number, y: number, across: boolean) => {
    const steps = [-1, 1].map((direction) => {
      let far = 0;

      while (far < target) {
        const offset = direction * (far + 1);
        const hit = document.elementFromPoint(across ? x + offset : x, across ? y : y + offset);

        if (!element.contains(hit)) break;
        far += 1;
      }

      return far;
    });

    return steps.reduce((sum, far) => sum + far, 1);
  };

  const smallTargets = all.flatMap((element) => {
    if (!element.matches(controls) || element.closest(savedText) !== null) return [];

    const [box] = element.getClientRects();

    if (box === undefined || box.top < 0 || box.bottom > window.innerHeight) return [];

    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;

    if (!element.contains(document.elementFromPoint(x, y))) return [];

    const whole = element.getBoundingClientRect();
    const wide = Math.max(whole.width, reachOf(element, x, y, true));
    const high = Math.max(whole.height, reachOf(element, x, y, false));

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

  const cutText = texts.flatMap((element) => {
    const style = getComputedStyle(element);
    const clips =
      (style.overflowX === "hidden" || style.overflowX === "clip") &&
      style.textOverflow !== "ellipsis" &&
      style.webkitLineClamp === "none" &&
      element.clientWidth > 1;
    const over =
      element.scrollWidth > element.clientWidth + 1 ||
      element.scrollHeight > element.clientHeight + 2;

    return clips && over ? [nameOf(element)] : [];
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

  const nearEdges = [...root.querySelectorAll(groups)].flatMap((group) => {
    const placed = texts.flatMap((element) =>
      element.closest(groups) === group && element.closest(filled) === null
        ? [{ element, starts: startsOf(element) }]
        : [],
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
