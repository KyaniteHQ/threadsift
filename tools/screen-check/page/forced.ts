import { drawn, placeOf } from "./elements.ts";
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

function paintOf(element: Element): string {
  return [element, ...element.querySelectorAll("*")]
    .slice(0, PARTS_WATCHED)
    .flatMap((each) => PSEUDO_BOXES.map((pseudo) => getComputedStyle(each, pseudo)))
    .map((style) =>
      style.content === "none"
        ? ""
        : PAINT.map((name) => {
            const value = style.getPropertyValue(name);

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

function checkedStates(element: Element): Array<State> {
  if (!(element instanceof HTMLInputElement) || !["checkbox", "radio"].includes(element.type)) {
    return [];
  }

  return [
    {
      element: element.closest("label") ?? element,
      label: "checked",
      flip: () => {
        const before = element.checked;

        element.checked = !before;

        return () => {
          element.checked = before;
        };
      },
    },
  ];
}

function isShown({ element, flip }: State): boolean {
  const before = paintOf(element);
  const back = flip();
  const after = paintOf(element);

  back();

  return before !== after;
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
    .flatMap((element) =>
      attributeStates(element).concat(classStates(element), checkedStates(element)),
    );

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
