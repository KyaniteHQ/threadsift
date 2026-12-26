import type { XPostRole } from "../../../core/contract/x-post-contract.ts";
import type { ParsedThread, ThreadParse } from "./thread-parse.ts";

export interface AuthorSource {
  readonly handle: string;
  readonly displayName: string | null;
  readonly pictureSource: string | null;
}

export interface PlacedXPost {
  readonly id: string;
  readonly role: XPostRole;
  readonly author: string;
  readonly postedAt: number | null;
  readonly start: number;
  readonly end: number;
}

export interface RedditThread extends ParsedThread {
  readonly source: "reddit";
  readonly linkedUrl: string | null;
  readonly postLink: string | null;
  readonly archivedAt: number | null;
}

export interface XThread extends ParsedThread {
  readonly source: "x";
  readonly authors?: ReadonlyArray<AuthorSource>;
  readonly posts: ReadonlyArray<PlacedXPost>;
  readonly xApiRead: boolean;
}

export type StoredThread = RedditThread | XThread;

export type StoredParse = ThreadParse<StoredThread>;
