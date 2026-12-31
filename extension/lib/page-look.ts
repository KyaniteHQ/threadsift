import { HELP_BUTTON_CLASS, MAIN_BUTTON_CLASS } from "../../web/src/kit/button-class.ts";
import { LABEL_CLASS } from "../../web/src/kit/field-class.ts";

import "./pages.css";

const BRAND_CLASS = "flex items-center gap-2 text-h3 font-ctl outline-none";

export const STATUS_CLASS = "text-body data-[tone=ok]:font-ctl data-[tone=warn]:text-warn";

export function element<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  attributes: Readonly<Record<string, string>>,
  ...children: ReadonlyArray<Element | string>
): HTMLElementTagNameMap[Tag] {
  const created = document.createElement(tag);

  for (const [name, value] of Object.entries(attributes)) created.setAttribute(name, value);

  created.append(...children);

  return created;
}

export function mainButton(label: string, onClick: () => void): HTMLButtonElement {
  const created = element("button", { type: "button", class: MAIN_BUTTON_CLASS }, label);
  created.addEventListener("click", onClick);

  return created;
}

export function helpButton(label: string, help: HTMLElement): HTMLButtonElement {
  help.popover = "auto";

  return element(
    "button",
    {
      type: "button",
      class: `${HELP_BUTTON_CLASS} ${LABEL_CLASS}`,
      popovertarget: help.id,
      "aria-label": label,
    },
    "?",
  );
}

export function brand(
  name: string,
  attributes: Readonly<Record<string, string>> = {},
): HTMLElement {
  return element(
    "h1",
    { class: BRAND_CLASS, ...attributes },
    element("img", { src: "/icon/48.png", alt: "", class: "size-6" }),
    name,
  );
}

export type Tone = "ok" | "warn" | "plain";

export function say(target: HTMLElement, text: string, tone: Tone): void {
  target.textContent = text;
  target.dataset["tone"] = tone;
}

export function replaceControls(
  container: HTMLElement,
  heading: HTMLElement,
  controls: ReadonlyArray<HTMLElement>,
): void {
  const lostFocus = container.contains(document.activeElement);

  container.replaceChildren(...controls);

  if (lostFocus) heading.focus();
}
