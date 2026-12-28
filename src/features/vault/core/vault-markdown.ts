import { collapsed } from "../../../core/contract/format.ts";
import type { Related } from "../../../core/contract/related-contract.ts";
import { citationId, overviewTokens } from "../../../core/contract/topic-overview-contract.ts";
import type { Overview } from "../../../core/contract/topic-overview-contract.ts";
import { VAULT_TEXT } from "../../../core/contract/vault-text.ts";
import { joinNoteParts, plainMarkdown, yamlScalar } from "../../../core/kernel/markdown-escape.ts";
import type { VaultSubject } from "../../../core/schema/vault-subject.ts";
import { vaultNotePath } from "./vault-paths.ts";

export function wikiLink(subject: VaultSubject, label: string | null): string {
  const path = vaultNotePath(subject).slice(0, -".md".length);
  const text =
    label
      ?.replaceAll(/\p{Cc}/gu, " ")
      .replaceAll(/<|!(?=\[)|%(?=%)|\[(?=\[)|\](?=[\](]|$)/gu, "$&\u2060") ?? "";

  return text === "" ? `[[${path}]]` : `[[${path}|${text}]]`;
}

export function itemWikiLink({ id, title }: Readonly<{ id: number; title: string | null }>) {
  return wikiLink({ kind: "item", item: id }, title);
}

interface ItemLinks {
  readonly topicId: number | null;
  readonly digestTopic: string | null;
  readonly related: ReadonlyArray<Readonly<Pick<Related[number], "id" | "title" | "reason">>>;
}

export function itemWikiSections({ topicId, digestTopic, related: linked }: Readonly<ItemLinks>) {
  const topic =
    topicId === null
      ? []
      : [
          `## ${VAULT_TEXT.topicHeading}`,
          "",
          wikiLink({ kind: "topic", topic: topicId }, digestTopic),
        ];
  const related =
    linked.length === 0
      ? []
      : [
          `## ${VAULT_TEXT.relatedHeading}`,
          "",
          ...linked.map((other) => `- ${itemWikiLink(other)} · ${plainMarkdown(other.reason)}`),
        ];

  return [topic, related].flatMap((lines) => (lines.length === 0 ? [] : lines.concat("")));
}

export function topicWikiHeader(
  { name, overview }: Readonly<{ name: string; overview: string | null }>,
  cited: Overview["cited"],
) {
  const heading = `---\naliases: [${yamlScalar(name)}]\n---\n\n# ${plainMarkdown(collapsed(name))}\n`;

  if (overview === null) return heading;
  const links = new Map(cited.map((item) => [item.id, itemWikiLink(item)]));
  const parts = overviewTokens(overview).map((token) => {
    const id = citationId(token);
    return id === null ? plainMarkdown(token) : (links.get(id) ?? "");
  });
  return `${heading}\n${joinNoteParts(parts)}\n`;
}

export const WIKI_PAGE_ROWS = 500;

export async function* linesOf<Row, Cursor>(
  read: (cursor: Cursor | null) => PromiseLike<ReadonlyArray<Row>>,
  line: (row: Row) => string,
  after: (row: Row) => Cursor,
  heading?: string,
): AsyncGenerator<string> {
  let cursor: Cursor | null = null;
  for (;;) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Each page starts at the cursor the previous page returned.
    const rows = await read(cursor);
    if (cursor === null && heading !== undefined && rows.length > 0) yield heading;
    yield* rows.map((row) => line(row));

    const last = rows.at(-1);
    if (rows.length < WIKI_PAGE_ROWS || last === undefined) return;

    cursor = after(last);
  }
}
