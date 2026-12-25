import { githubReader } from "../../github/core/github-reader.ts";
import type { Fetched } from "../../media/core/details.ts";
import type { ClaimingReader, DetailPorts, SourceReader } from "../../media/core/source-reader.ts";
import { redditReader } from "../../reddit/core/reddit-reader.ts";
import { xReader } from "../../x/core/x-source-reader.ts";
import { pageSourceReader } from "./page-source-reader.ts";

const READERS: ReadonlyArray<ClaimingReader> = [redditReader, xReader, githubReader];

export function readerOf(address: string): SourceReader {
  return READERS.find((reader) => reader.takes(address)) ?? pageSourceReader;
}

export function fetchLink(
  ports: DetailPorts,
  address: string,
  attempts: number,
  deadline: AbortSignal,
): Promise<Fetched> {
  return readerOf(address).details(ports, address, attempts, deadline);
}
