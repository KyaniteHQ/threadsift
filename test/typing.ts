export function typeInto(field: HTMLInputElement | HTMLTextAreaElement, text: string): void {
  Object.assign(field, {
    attachEvent: () => {},
    detachEvent: () => {},
    matches: () => false,
  });
  field.dispatchEvent(new window.Event("focusin", { bubbles: true }));

  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")?.set?.call(field, text);

  field.dispatchEvent(new window.Event("keyup", { bubbles: true }));
}
