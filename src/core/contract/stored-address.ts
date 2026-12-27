declare const FROM_STORE: unique symbol;

type Marked<Mark> = string & { readonly length: number; readonly [FROM_STORE]?: Mark };

export type StoredAddress = Marked<true>;

export type FreshAddress = Marked<never>;
