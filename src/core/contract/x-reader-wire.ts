import { XAttributionSchema } from "./x-attribution.ts";
import { QuoteChainSchema } from "./x-post-contract.ts";

export const X_READER_FIELDS = {
  xAttribution: XAttributionSchema.nullable(),
  quoteChain: QuoteChainSchema,
};
