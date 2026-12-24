import type { PictureName } from "./pictures.ts";

export type Ids = Readonly<Record<string, number>>;

type Digest = {
  readonly title: string;
  readonly topic: string;
  readonly tags: ReadonlyArray<string>;
  readonly summary: string;
  readonly keyPoints: ReadonlyArray<string>;
  readonly keptComments?: ReadonlyArray<string>;
};

export interface SeedItem {
  readonly key: string;
  readonly url: string;
  readonly content?: string;
  readonly page?: {
    readonly markdown: string;
    readonly title: string;
    readonly author: string;
  };
  readonly digest: Digest;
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
