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

export interface StoredThread extends ParsedThread {
  readonly authors?: ReadonlyArray<AuthorSource>;
  readonly posts: ReadonlyArray<PlacedXPost>;
}

export type StoredParse = ThreadParse<StoredThread>;
