import type { SuppliedDigest } from "../../src/core/contract/digest-schema.ts";
import type { SuppliedPage } from "../../src/core/contract/supplied-page.ts";
import type { PictureName } from "./pictures.ts";

export type Ids = Readonly<Record<string, number>>;

export interface SeedItem {
  readonly key: string;
  readonly url: string;
  readonly content?: string;
  readonly page?: Readonly<Pick<SuppliedPage, "markdown" | "title">> & { readonly author: string };
  readonly digest: Readonly<SuppliedDigest>;
  readonly picture?: PictureName;
}

export interface SeedHighlight {
  readonly key: string;
  readonly exact: string;
}

export interface Comment {
  readonly id: string;
  readonly author: string;
  readonly body: string;
  readonly score: number;
  readonly replies?: ReadonlyArray<Comment>;
}

export interface RedditPost {
  readonly id: string;
  readonly subreddit: string;
  readonly title: string;
  readonly author: string;
  readonly text: string;
  readonly comments: ReadonlyArray<Comment>;
  readonly total: number;
}

export interface XPost {
  readonly id: string;
  readonly author: string;
  readonly text: string;
}

interface XReply extends XPost {
  readonly parentId: string;
  readonly likes: number;
}

export interface XThread extends XPost {
  readonly quoted?: ReadonlyArray<XPost>;
  readonly replies: ReadonlyArray<XReply>;
}
