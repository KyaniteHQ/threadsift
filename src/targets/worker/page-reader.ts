import { pageReaderOver } from "../../core/kernel/page-reader.ts";
import type { PageReader } from "../../core/kernel/page-reader.ts";
import { answerPage } from "../../features/fetch/core/page-answer.ts";

const HTML_LIMITS = {
  bytes: 900 * 1024,
  tags: 60_000,
  structure: { totalDepth: 150_000, images: 512 },
} as const;

export const workerPageReader: PageReader = pageReaderOver(HTML_LIMITS, { ask: answerPage });
