import { colorOf, over } from "./color.ts";
import type { Rgba } from "./color.ts";
import { app, drawn, holderOf, isChoice, isDrawn, placeOf } from "./elements.ts";
import type { Fault } from "./elements.ts";

interface State {
  readonly element: Element;
  readonly label: string;
  readonly flip: () => () => void;
}

const ARIA_STATES = new Set(["aria-checked", "aria-current", "aria-pressed", "aria-selected"]);
const OPPOSITE = new Map<string, string | null>([
  ["false", "true"],
  ["true", "false"],
  ["", null],
]);
const STATE_CLASS =
  /(?:^|-)(?:active|busy|checked|current|folded|invalid|on|open|over|pressed|read|selected|unread)$/u;
const PSEUDO_BOXES = [undefined, "::before", "::after"];
const PARTS_WATCHED = 40;
const PAPER: Rgba = [255, 255, 255, 1];
const PAINT = [
  "background-color",
  "background-image",
  "border-top",
  "border-bottom",
  "border-left",
  "box-shadow",
  "content",
  "display",
  "font-weight",
  "height",
  "outline",
  "text-decoration-line",
  "transform",
  "visibility",
  "width",
];

const edge = /^0px\b|\bnone\b/u;

function groundOf(element: Element): Rgba {
  const parent = element.parentElement;

  if (parent === null) return PAPER;

  const fill = colorOf(getComputedStyle(parent).backgroundColor);

  return fill[3] === 1 ? fill : over(fill, groundOf(parent));
}

function paintOf(element: Element): string {
  const ground = groundOf(element);

  return [element, ...element.querySelectorAll("*")]
    .slice(0, PARTS_WATCHED)
    .flatMap((each) => PSEUDO_BOXES.map((pseudo) => getComputedStyle(each, pseudo)))
    .map((style) =>
      style.content === "none"
        ? ""
        : PAINT.map((name) => {
            const value = style.getPropertyValue(name);

            if (name === "background-color") return over(colorOf(value), ground).join(" ");

            return /^(?:border|outline)/u.test(name) && edge.test(value) ? "" : value;
          }).join(";"),
    )
    .join("|");
}

function attributeStates(element: Element): Array<State> {
  return [...element.attributes].flatMap(({ name, value }) => {
    const other =
      ARIA_STATES.has(name) || name.startsWith("data-") ? OPPOSITE.get(value) : undefined;

    if (other === undefined || (value === "" && ARIA_STATES.has(name))) return [];

    return [
      {
        element,
        label: `${name}="${value}"`,
        flip: () => {
          if (other === null) element.removeAttribute(name);
          else element.setAttribute(name, other);

          return () => {
            element.setAttribute(name, value);
          };
        },
      },
    ];
  });
}

function classStates(element: Element): Array<State> {
  return [...element.classList].slice(1).flatMap((name) => {
    if (!STATE_CLASS.test(name) || showsItself(element, name)) return [];

    return [
      {
        element,
        label: `.${name}`,
        flip: () => {
          const before = element.getAttribute("class") ?? "";

          element.classList.remove(name);

          return () => {
            element.setAttribute("class", before);
          };
        },
      },
    ];
  });
}

const groupOf = (choice: HTMLInputElement) =>
  choice.type === "radio" && choice.name !== ""
    ? [...document.querySelectorAll<HTMLInputElement>("input[type='radio']")].filter(
        ({ form, name }) => name === choice.name && form === choice.form,
      )
    : [choice];

const checkedStates = (): Array<State> =>
  [...app().querySelectorAll("input")].flatMap((choice) => {
    const element = holderOf(choice);

    if (!isChoice(choice) || !isDrawn(element)) return [];

    return [
      {
        element,
        label: "checked",
        flip: () => {
          const before = groupOf(choice).map((each) => [each, each.checked] as const);

          choice.checked = !choice.checked;

          return () => {
            for (const [each, was] of before) each.checked = was;
          };
        },
      },
    ];
  });

function isShown({ element, flip }: State): boolean {
  const before = paintOf(element);
  const back = flip();

  try {
    return before !== paintOf(element);
  } finally {
    back();
  }
}

const wordOf = (name: string) => name.split("-").at(-1) ?? name;

const showsItself = (element: Element, name: string) =>
  [...element.querySelectorAll("*")].some((part) =>
    [...part.attributes].some(
      (attribute) => attribute.name.startsWith("data-") && attribute.value === wordOf(name),
    ),
  );

const kindOf = ({ element, label }: State) =>
  `${label} ${[element.parentElement, element].map((each) => `${each?.tagName ?? ""}.${each?.classList[0] ?? ""}`).join(">")}`;

let shown: ReadonlyArray<State> = [];

export function rememberStates(): void {
  const states = drawn()
    .filter((element) => !(element instanceof SVGElement))
    .flatMap((element) => attributeStates(element).concat(classStates(element)))
    .concat(checkedStates());

  shown = [...Map.groupBy(states, (state) => kindOf(state)).values()]
    .flatMap(([first]) => (first === undefined ? [] : [first]))
    .filter((state) => isShown(state));
}

export function lostStates(): Array<Fault> {
  return shown.flatMap((state) =>
    state.element.isConnected && !isShown(state)
      ? [
          {
            rule: "state-lost",
            what: `${state.label} of ${placeOf(state.element)} looks the same as without it in forced colours`,
          },
        ]
      : [],
  );
}
