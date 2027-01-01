import { byteSize } from "../../../core/contract/format.ts";
import {
  MIN_ARTICLE_WORDS,
  THREAD_CONTENT_BYTES,
  X_QUOTES_MAX,
  X_REPLIES_MAX,
} from "../../../core/contract/limits.ts";
import { PAGE_BYTES } from "../../../core/contract/supplied-page.ts";

export const SAVE_ITEM_DESCRIPTION = `Save one link as an Item. A new link is opened first and saved when it opens; a link that the library holds is fetched again. When it holds the page under another way to write the address (\`http\`, a final slash, the order of the query), that Item is the answer with \`unchanged\`, and only an Item without content takes the \`page\`. \`digest\` is a Digest of your own, which is not kept when the link has to wait. \`page\` is the text of a web page that you read yourself: \`markdown\` of at least ${String(MIN_ARTICLE_WORDS)} words, \`title\`, and optionally \`author\` and \`published\` (an ISO 8601 date, or a date and time with a time zone; anything else is dropped). The text of a page with fewer words, with no title or with the look of a robot check or a sign-in page is not stored, and \`fetch\` of the Item says why. It takes no X, GitHub, Reddit or short link. \`content\` is the thread of an X link as one JSON text \`{post, replies}\`: \`post\` has \`id\`, \`author\`, \`text\`, \`postedAt\` and \`replies\` (their number), and each of at most ${String(X_REPLIES_MAX)} \`replies\` has \`id\`, \`parentId\`, \`author\`, \`text\`, \`postedAt\` and \`likes\`. \`post\` can also have \`quoted\`, its Quote chain of at most ${String(X_QUOTES_MAX)} posts, each with \`id\`, \`author\`, \`text\` and \`postedAt\`. Dates and numbers can be null. \`replaces\` works for the owner's session only.`;

export const SAVE_ITEM_REFUSED =
  "The Item is unchanged. `gone`: nothing answers at the address, or it answers 404 or 410. `refused-host`: the host, or an address that the link leads to, is not public. `unsupported-short`, `unsupported-github`, `unsupported-x` and `unsupported-reddit`: this kind of link takes no `page`. Without `code`: the body does not have the shape described, or `content` is not the thread of this link or has fewer replies than the saved one.";

export const SAVE_ITEM_TOO_LARGE = `\`content\` is longer than ${byteSize(THREAD_CONTENT_BYTES)}, \`page\` is longer than ${byteSize(PAGE_BYTES)}, or the whole body is too large (\`code\` is \`too-large\`). The Item is unchanged.`;
