export const STATEMENT_JSON_BYTES = 1_500_000;

export const JSON_ARRAY_BRACKET_BYTES = 2;

export const MAX_ROW_BYTES = STATEMENT_JSON_BYTES - JSON_ARRAY_BRACKET_BYTES;

export const BODY_LIMIT_BYTES = 64 * 1024;

export const ERROR_BODY_BYTES = 8 * 1024;

export const ITEM_REQUEST_BYTES = 8 * 1024 * 1024;

export const RESTORE_PART_BYTES = 32 * 1024 * 1024;

export const IMAGE_MAX_BYTES = 2 * 1024 * 1024;

export const RESULT_BODY_BYTES = 256 * 1024;

export const THREAD_CONTENT_BYTES = 4 * 1024 * 1024;

export const REDDIT_WINDOW_REQUESTS = 100;

export const MAX_THREAD_ANSWERS = 101;

export const INLINE_TEXT_BYTES = 1_000_000;

export const MIN_ARTICLE_WORDS = 100;
export const MAX_ARTICLE_TITLE = 1024;
export const MAX_ARTICLE_DEPTH = 128;
export const MAX_ARTICLE_TOTAL_DEPTH = 150_000;
export const MAX_ARTICLE_IMAGES = 512;

export const X_REPLIES_MAX = 500;

export const X_QUOTES_MAX = 5;

export const X_REPLIES_MIN = 20;

export const X_REPLIES_KEPT_MAX = 40;

export const X_REPLIES_LIKES_PERCENT = 80;
