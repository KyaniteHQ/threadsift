const HEADING_CLASS =
  "mt-4 font-display leading-row font-heading tracking-row text-balance outline-none";

const LIST_CLASS = "grid grid-cols-[minmax(0,1fr)] gap-2 ps-6 in-[li]:mt-2";

export const LEAD_PICTURE_CLASS = "lg:hidden";

export const LINK_CLASS =
  "wrap-anywhere underline decoration-1 underline-offset-4 hover:decoration-2";

export const PARAGRAPH_CLASS = "in-[li]:not-first:mt-2";

export const MARKDOWN_CLASS: Readonly<Partial<Record<string, string>>> = {
  a: LINK_CLASS,
  blockquote:
    "grid grid-cols-[minmax(0,1fr)] gap-4 border-y border-line py-4 text-points leading-ui",
  h1: `${HEADING_CLASS} text-h3`,
  h2: `${HEADING_CLASS} text-h3`,
  h3: `${HEADING_CLASS} text-points`,
  h4: `${HEADING_CLASS} text-read`,
  h5: `${HEADING_CLASS} text-read`,
  h6: `${HEADING_CLASS} text-read`,
  hr: "border-line has-[+h3]:hidden has-[+h4]:hidden",
  ol: `${LIST_CLASS} list-decimal`,
  p: PARAGRAPH_CLASS,
  td: "border-b border-line py-2 pe-4 text-start align-top",
  th: "border-b border-edge py-2 pe-4 text-start align-top font-ctl",
  ul: `${LIST_CLASS} list-disc`,
};
