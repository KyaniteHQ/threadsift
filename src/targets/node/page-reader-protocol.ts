import type { ArticleReading } from "../../core/kernel/article.ts";

export type Reply =
  | { readonly ok: true; readonly value: string | ArticleReading }
  | { readonly ok: false; readonly unreadable: boolean; readonly message: string };
