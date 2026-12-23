import "../../design/system/system.css";
import "../entrypoints/pages.css";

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

export function button(label: string, onClick: () => void): HTMLButtonElement {
  const created = element("button", { type: "button", class: "btn" }, label);
  created.addEventListener("click", onClick);

  return created;
}

export function mainButton(label: string, onClick: () => void): HTMLButtonElement {
  const created = button(label, onClick);
  created.classList.add("btn-acc");

  return created;
}

export function helpButton(label: string, help: HTMLElement): HTMLButtonElement {
  help.popover = "auto";

  return element(
    "button",
    { type: "button", class: "ext-help", popovertarget: help.id, "aria-label": label },
    "?",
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
