import { NOTICE_CLASS, PAGE_CLASS } from "../frame/layout-class.ts";
import { AREA_CLASS } from "../kit/field-class.ts";
import { SMALL_TITLE_CLASS } from "../kit/title-class.ts";

export const READER_CLASS =
  "fixed inset-0 z-30 scroll-pt-20 scroll-pb-5 overflow-y-auto overscroll-contain bg-bg [scrollbar-gutter:stable]";

export const BAR_LINK_CLASS =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 text-meta font-ctl no-underline underline-offset-4 hover:underline";

export const READER_BODY_CLASS = `${PAGE_CLASS} pt-8 pb-20 md:pt-12`;

export const READER_NOTICE_CLASS = `${NOTICE_CLASS} mb-8 max-w-(--measure)`;

export const READER_GRID_CLASS =
  "lg:grid lg:grid-cols-[minmax(0,1fr)_var(--container-aside)] lg:gap-x-20";

export const TEXT_CLASS = "min-w-0 font-read text-read leading-read wrap-anywhere";

export const HEADING_CLASS =
  "mb-4 bg-(image:--stroke) bg-size-[2.6em_0.24em] bg-bottom-left bg-no-repeat pb-1.5 font-display text-h2 leading-row font-heading tracking-display outline-none";

export const SIDE_HEADING_CLASS = `${SMALL_TITLE_CLASS} mb-2 outline-none`;

export const SECTION_CLASS = "mt-12 first:mt-0";

export const NOTE_FIELD_CLASS = `${AREA_CLASS} font-note`;

export const NOTE_CLASS = "text-body text-muted";

export const PROBLEM_CLASS = "text-meta text-warn empty:hidden";
