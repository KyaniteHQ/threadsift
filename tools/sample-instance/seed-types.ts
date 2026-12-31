import type { ModelDigest, SuppliedDigest } from "../../src/core/contract/digest-schema.ts";
import type { SuppliedPage } from "../../src/core/contract/supplied-page.ts";
import type { PictureName } from "./pictures.ts";

export type Ids = Readonly<Record<string, number>>;

export type SeedAnswer = Readonly<Omit<ModelDigest, "language">>;

type SeedDigest =
  | { readonly digest: Readonly<SuppliedDigest>; readonly answer?: never }
  | { readonly digest?: never; readonly answer: SeedAnswer };

export type SeedItem = SeedDigest & {
  readonly key: string;
  readonly url: string;
  readonly content?: string;
  readonly page?: Readonly<Pick<SuppliedPage, "markdown" | "title">> & { readonly author: string };
  readonly picture?: PictureName;
};

export interface SeedHighlight {
  readonly key: string;
  readonly exact: string;
  readonly note?: string;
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
