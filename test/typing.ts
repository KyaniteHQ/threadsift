export function typeInto(input: HTMLInputElement, text: string): void {
  Object.assign(input, {
    attachEvent: () => {},
    detachEvent: () => {},
    matches: () => false,
  });
  input.dispatchEvent(new window.Event("focusin", { bubbles: true }));
  input.setAttribute("value", text);
  input.dispatchEvent(new window.Event("keyup", { bubbles: true }));
}
