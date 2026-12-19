const BASE_TIME = Date.UTC(2026, 10, 1);

const KINDS = [
  { kind: "reddit-post", source: "reddit" },
  { kind: "x-post", source: "x" },
  { kind: "article", source: "article" },
  { kind: "link", source: "other" },
  { kind: "github-repo", source: "github" },
] as const;

const FAR_FUTURE = Date.UTC(2100, 0, 1);

const TOPICS = 8;

const TAGS = 20;

const SENT_DIGEST_ITEMS: ReadonlySet<number> = new Set([10, 20]);

const NUL_KEY_POINT_ITEMS: ReadonlySet<number> = new Set([1, 20]);

const DELETED_ID_SQL = [
  "INSERT INTO media (id, item_id, kind, source_url, position, outcome) VALUES (1, 1, 'video', 'https://example.test/video/1', 0, 'linked'), (9, 1, 'video', 'https://example.test/video/9', 1, 'linked');",
  "DELETE FROM media WHERE id = 9;",
  "INSERT INTO pins (id, kind, from_key, from_name, into_tag_id, created_at) VALUES (1, 'tag-merge', 'tag-gone', 'Tag gone', 1, 1), (9, 'tag-merge', 'tag-lost', 'Tag lost', 1, 1);",
  "DELETE FROM pins WHERE id = 9;",
];

interface SeedOptions {
  readonly items: number;
  readonly commentsPerThread: number;
}

export const SEED_DEFAULTS: SeedOptions = { items: 400, commentsPerThread: 12 };

function literal(value: string | number | null): string {
  if (value === null) return "NULL";

  return Number.isFinite(value) ? String(value) : `'${String(value).replaceAll("'", "''")}'`;
}

function insert(table: string, row: Readonly<Record<string, string | number | null>>): string {
  const names = Object.keys(row).join(", ");
  const values = Object.values(row)
    .map((value) => literal(value))
    .join(", ");

  return `INSERT INTO ${table} (${names}) VALUES (${values});`;
}

function commentId(item: number, position: number): string {
  return position % 2 === 0
    ? `t1_c${String(item)}x${String(position)}`
    : `c${String(item)}x${String(position)}`;
}

function threadRows(item: number, { commentsPerThread }: SeedOptions): ReadonlyArray<string> {
  const comments = Array.from({ length: commentsPerThread }, (_, position) =>
    insert("reddit_comments", {
      item_id: item,
      generation: 0,
      position,
      id: commentId(item, position),
      parent_id: position === 0 ? null : commentId(item, Math.floor((position - 1) / 2)),
      depth: position === 0 ? 0 : 1,
      kind: "comment",
      author: `author${String(position)}`,
      body: `Comment ${String(position)} of item ${String(item)}: a synthetic reply.`,
      score: position,
      posted_at: BASE_TIME + position,
      eligible: 1,
      kept: position % 3 === 0 ? 1 : 0,
    }),
  );

  return [
    insert("reddit_threads", {
      item_id: item,
      generation: 0,
      reported: commentsPerThread,
      archived_at: null,
      linked_url: null,
      post_link: null,
      follow_ups: 0,
    }),
    ...comments,
    insert("highlights", {
      item_id: item,
      comment_id: commentId(item, 2),
      exact: "synthetic reply",
      prefix: "a ",
      suffix: ".",
      hint: 0,
      created_at: BASE_TIME + item,
      status: "attached",
      start: 0,
    }),
  ];
}

function digestOf(item: number, kept: ReadonlyArray<string>, commentsRead?: number): string {
  const first = NUL_KEY_POINT_ITEMS.has(item) ? "\u0000first point" : "first point";

  return JSON.stringify({
    title: `Digest title ${String(item)}`,
    topic: `Topic ${String(item % TOPICS)}`,
    tags: [`Tag ${String(item % TAGS)}`],
    summary: `Summary of item ${String(item)}.`,
    keyPoints: [first, "second point"],
    keptComments: kept,
    commentsRead,
  });
}

function digestRows(item: number, kind: string, options: SeedOptions): ReadonlyArray<string> {
  const kept =
    kind === "reddit-post"
      ? Array.from({ length: options.commentsPerThread }, (_, position) => position)
          .filter((position) => position % 3 === 0)
          .map((position) => commentId(item, position))
      : [];
  const read = kind === "reddit-post" ? options.commentsPerThread : undefined;
  const digest = digestOf(item, kept, read);

  return [
    insert("ai_tasks", {
      id: item,
      kind: "digest",
      inputs: JSON.stringify({ submitted: kept }),
      input_revision: 1,
      executor: "caller",
      attempts: 1,
      deadline: BASE_TIME,
      state: "done",
      result: digest,
      item_id: item,
    }),
    insert("digests", {
      item_id: item,
      digest,
      title: `Digest title ${String(item)}`,
      topic: `Topic ${String(item % TOPICS)}`,
      task_id: item,
      generation: 0,
      created_at: BASE_TIME + item,
    }),
    insert("item_tags", { item_id: item, tag_id: (item % TAGS) + 1 }),
    insert("search_parts", {
      item_id: item,
      kind: "summary",
      body: `Summary of item ${String(item)} about topic ${String(item % TOPICS)}.`,
    }),
  ];
}

function optionalRows(item: number, kind: string, fetched: boolean): ReadonlyArray<string> {
  const github = insert("github_repos", {
    item_id: item,
    description: "synthetic repository",
    stars: item,
    topics: "[]",
  });
  const queued = insert("jobs", {
    kind: "fetch",
    item_id: item,
    address: `https://example.test/${kind}/${String(item)}`,
    state: "queued",
    next_attempt_at: FAR_FUTURE,
  });
  const note = insert("notes", {
    item_id: item,
    body: `Note on item ${String(item)}`,
    revision: 1,
    created_at: BASE_TIME,
    updated_at: BASE_TIME,
  });
  const related = insert("related_items", {
    item_id: item,
    related_id: item - 1,
    position: 0,
    reason: "A synthetic reason",
  });

  return [
    ...(kind === "github-repo" ? [github] : []),
    ...(fetched ? [] : [queued]),
    ...(item % 4 === 0 ? [note] : []),
    ...(item > 1 && item % 6 === 0 ? [related] : []),
  ];
}

function itemRows(item: number, options: SeedOptions): ReadonlyArray<string> {
  const { kind, source } = KINDS[item % KINDS.length] ?? KINDS[0];
  const fetched = item % 10 !== 0;
  const digested = fetched && item % 30 !== 5;
  const url = `https://example.test/${kind}/${String(item)}`;
  const row = insert("items", {
    id: item,
    source,
    kind,
    normalized_url: url,
    original_url: url,
    saved_at: BASE_TIME + item * 1000,
    title: `Synthetic ${kind} ${String(item)}`,
    author: `writer${String(item % 17)}`,
    post_text: fetched ? `Body of ${kind} ${String(item)}. `.repeat(20) : null,
    posted_at: BASE_TIME + item * 900,
    fetched_at: fetched ? BASE_TIME + item * 1000 + 5 : null,
    pending_digest: SENT_DIGEST_ITEMS.has(item) ? digestOf(item, []) : null,
    topic_id: digested ? (item % TOPICS) + 1 : null,
  });

  return [
    row,
    ...optionalRows(item, kind, fetched),
    ...(kind === "reddit-post" && fetched ? threadRows(item, options) : []),
    ...(digested ? digestRows(item, kind, options) : []),
  ];
}

export function seedSql(options: SeedOptions): string {
  const topics = Array.from({ length: TOPICS }, (_, index) =>
    insert("topics", {
      id: index + 1,
      key: `topic-${String(index)}`,
      name: `Topic ${String(index)}`,
    }),
  );
  const tags = Array.from({ length: TAGS }, (_, index) =>
    insert("tags", { id: index + 1, key: `tag-${String(index)}`, name: `Tag ${String(index)}` }),
  );
  const items = Array.from({ length: options.items }, (_, index) => itemRows(index + 1, options));

  return [
    ...topics,
    ...tags,
    ...items.flat(),
    ...DELETED_ID_SQL,
    insert("jobs", { kind: "export", address: "exports/9", state: "done", next_attempt_at: 0 }),
    insert("restores", {
      state: "done",
      bytes: 10,
      parts: 1,
      part_bytes: 10,
      created_at: BASE_TIME,
      updated_at: BASE_TIME,
      finished_at: BASE_TIME,
    }),
    "",
  ].join("\n");
}

export const COLLISION_SQL = [
  insert("reddit_comments", {
    item_id: 5,
    generation: 0,
    position: 900,
    id: "t1_dupe",
    depth: 0,
    kind: "comment",
    eligible: 1,
  }),
  insert("reddit_comments", {
    item_id: 5,
    generation: 0,
    position: 901,
    id: "dupe",
    depth: 0,
    kind: "comment",
    eligible: 1,
  }),
  "",
].join("\n");

export const OPEN_RESTORE_SQL = `${insert("restores", {
  state: "running",
  bytes: 10,
  parts: 1,
  part_bytes: 10,
  created_at: BASE_TIME,
  updated_at: BASE_TIME,
})}\n`;

export const HOLDING_RESTORE_SQL = `${insert("restores", {
  state: "failed",
  failure: "other-release",
  restored: '{"items":3}',
  bytes: 10,
  parts: 1,
  part_bytes: 10,
  created_at: BASE_TIME,
  updated_at: BASE_TIME,
})}\n`;

export const STAGE_ONE_ACTIVITY_SQL = [
  "UPDATE d1_migrations SET applied_at = '2026-12-01 10:20:30' WHERE name = '0028_x_reader_grok_cli_removed.sql';",
  "UPDATE items SET reading_progress = 100 WHERE id % 7 = 0;",
  "UPDATE items SET reading_progress = 40 WHERE id % 11 = 0;",
  "",
].join("\n");
