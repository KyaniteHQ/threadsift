import { githubReader } from "../../github/core/github-reader.ts";
import { redditReader } from "../../reddit/core/reddit-reader.ts";
import type { ClaimingReader, SourceReader } from "../../source/core/source-reader.ts";
import { xReader } from "../../x/core/x-source-reader.ts";
import { pageSourceReader } from "./page-source-reader.ts";

const READERS: ReadonlyArray<ClaimingReader> = [redditReader, xReader, githubReader];

export function readerOf(address: string): SourceReader {
  return READERS.find((reader) => reader.takes(address)) ?? pageSourceReader;
}
