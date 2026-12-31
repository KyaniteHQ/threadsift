const BUTTON_CLASS =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-ctl border px-4 py-2 text-center text-meta font-ctl text-balance no-underline aria-disabled:border-line aria-disabled:bg-tint aria-disabled:text-muted";

export const MAIN_BUTTON_CLASS = `${BUTTON_CLASS} border-acc bg-acc text-on-acc hover:border-acc-hover hover:bg-acc-hover`;

export const PLAIN_BUTTON_CLASS = `${BUTTON_CLASS} border-edge text-text hover:bg-tint active:bg-press`;

export const DANGER_BUTTON_CLASS = `${BUTTON_CLASS} border-warn text-warn hover:bg-tint active:bg-press`;

export const TEXT_BUTTON_CLASS =
  "inline-flex min-h-11 min-w-11 items-center gap-2 text-start text-meta font-ctl underline decoration-1 underline-offset-4 hover:decoration-2 aria-disabled:text-muted aria-disabled:no-underline";

export const FORM_LINK_CLASS = `${TEXT_BUTTON_CLASS} justify-self-start`;

export const ICON_BUTTON_CLASS =
  "grid size-11 shrink-0 place-items-center text-muted hover:text-text aria-disabled:opacity-50";

export const HELP_BUTTON_CLASS = `${ICON_BUTTON_CLASS} relative z-1 -my-3`;

export const BUTTONS_CLASS = "flex flex-wrap items-center gap-2";

export const ACTIONS_CLASS = "flex flex-wrap items-center gap-x-5";

export const OPENER_CLASS =
  "inline-flex min-h-11 items-center gap-1.5 text-meta font-ctl whitespace-nowrap underline-offset-4 hover:underline data-popup-open:underline";
