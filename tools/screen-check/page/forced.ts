import { colorOf, groundOf, over } from "./color.ts";
import { app, drawn, holderOf, isChoice, isDrawn, placeOf } from "./elements.ts";
import type { Fault } from "./elements.ts";
import { clearDots } from "./marks.ts";
import type { Dot } from "./marks.ts";

interface State {
  readonly element: Element;
  readonly label: string;
  readonly holds: () => boolean;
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
const SEEN = 1.2;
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
  const ground = groundOf(element);

  return [element, ...element.querySelectorAll("*")]
    .slice(0, PARTS_WATCHED)
    .flatMap((each) => PSEUDO_BOXES.map((pseudo) => getComputedStyle(each, pseudo)))
    .map((style) =>
      style.content === "none"
        ? ""
        : PAINT.map((name) => {
            const value = style.getPropertyValue(name);

            if (name === "background-color") {
              return ground === null ? value : over(colorOf(value), ground).join(" ");
            }

            return /^(?:border|outline)/u.test(name) && edge.test(value) ? "" : value;
          }).join(";"),
    )
    .join("|");
}

function attributeStates(element: Element): Array<State> {
  return [...element.attributes].flatMap(({ name, value }) => {
    const isAria = ARIA_STATES.has(name);
    const known = isAria || name.startsWith("data-") ? OPPOSITE.get(value) : undefined;
    const other = known === undefined && isAria ? null : known;

    if (other === undefined || (value === "" && isAria)) return [];

    return [
      {
        element,
        label: `${name}="${value}"`,
        holds: () => element.getAttribute(name) === value,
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
        holds: () => element.classList.contains(name),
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
        holds: () => choice.isConnected,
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
let dots: ReadonlyArray<Dot> = [];

export function rememberStates(): void {
  dots = clearDots();

  const states = drawn()
    .filter((element) => !(element instanceof SVGElement))
    .flatMap((element) => attributeStates(element).concat(classStates(element)))
    .concat(checkedStates());

  shown = [...Map.groupBy(states, (state) => kindOf(state)).values()]
    .flatMap(([first]) => (first === undefined ? [] : [first]))
    .filter((state) => isShown(state));
}

export function lostStates(): Array<Fault> {
  const lost = dots.flatMap((dot) =>
    dot.element.isConnected && dot.ratio() < SEEN
      ? [
          {
            rule: "mark-lost",
            what: `the dot ${dot.name} has the colour of its ground in forced colours`,
          },
        ]
      : [],
  );
  const same = shown.flatMap((state) =>
    state.element.isConnected && state.holds() && !isShown(state)
      ? [
          {
            rule: "state-lost",
            what: `${state.label} of ${placeOf(state.element)} looks the same as without it in forced colours`,
          },
        ]
      : [],
  );

  return lost.concat(same);
}
