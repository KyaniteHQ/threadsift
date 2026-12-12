const THREAD_ID = "3000000000000000001";

export const THREAD_LINK = `https://x.com/oldname/status/${THREAD_ID}`;

const STATUS_ID = "3000000000000000002";

export const STATUS_LINK = `https://x.com/i/status/${STATUS_ID}`;

export const STATUS_TITLE = "A status link that names no handle";

export const THREAD_TITLE = "Online backups for a busy database file";

export const FACT =
  "Run sqlite3 app.db '.backup copy.db', then run PRAGMA integrity_check on the copy.";

export const reply = (id: string, parentId: string, author: string, text: string) => ({
  id,
  parentId,
  author,
  text,
  postedAt: "2026-03-04T10:00:00Z",
  likes: 2,
});

export const THREAD = {
  post: {
    id: THREAD_ID,
    author: "someone",
    text: "How do you back up a SQLite file while the app is writing to it?",
    postedAt: "2026-03-04T09:00:00Z",
    replies: 3,
  },
  replies: [
    reply("3000000000000000011", THREAD_ID, "bob", FACT),
    reply("3000000000000000012", "3000000000000000011", "Someone", "That also works from Python."),
    reply("3000000000000000013", THREAD_ID, "carol", "lol"),
  ],
};

export const STATUS_POST = {
  post: {
    id: STATUS_ID,
    author: "someone",
    text: "Does the online backup command lock the database while it copies?",
    postedAt: "2026-03-05T09:00:00Z",
    replies: 0,
  },
  replies: [],
};

export const STALE_LINK = "https://example.com/guides/stale-reader";

export const STALE_TITLE = "A page the Reader keeps an earlier copy of";

export const FIRST_COPY = "The first copy of a page that the Reader keeps on screen.";

export const FIRST_TEXT = Array.from({ length: 24 }, () => FIRST_COPY).join("\n\n");

const GARDEN_POST_ID = "3000000000000000041";
const GARDEN_REPLY = reply(
  "3000000000000000042",
  GARDEN_POST_ID,
  "rana",
  "بقي التراب رطباً حتى المساء.",
);
const GARDEN_FOLLOW_UP = reply(
  "3000000000000000043",
  GARDEN_POST_ID,
  "samar",
  "وضعت الوعاء قرب النافذة.",
);

export const GARDEN_ITEM = {
  url: `https://x.com/samar/status/${GARDEN_POST_ID}`,
  content: JSON.stringify({
    post: {
      id: GARDEN_POST_ID,
      author: "samar",
      text: [
        "زرعت بذور الريحان صباحاً.",
        "The first leaves appeared on Friday.",
        "## موسم الريحان",
        "- [x] سقيت البذور.\n- [x] Water the seedlings.\n- [ ] أفحص التراب.",
        "فصل بين القائمتين.",
        "- [x] وضعت الأصيص.\n\n- [ ] أراقب الأوراق.",
        "> > ضوء الصباح.",
        "> - أوراق جديدة.",
        "> | النبتة | العدد |\n> | --- | --- |\n> | ريحان | 12 |",
        "> ```txt\n> seed = 12\n> ```\n>\n> سجل البذور.",
        "- - غصن صغير.\n- | الصنف |\n  | --- |\n  | أخضر |\n-     leaf = 3\n\n  عدد الأوراق.",
        "سجلت `C++` في الدفتر.",
      ].join("\n\n"),
      postedAt: THREAD.post.postedAt,
      replies: 2,
      quoted: [
        {
          id: "3000000000000000040",
          author: "nadia",
          text: "تحتاج البذور إلى ضوء خفيف.",
          postedAt: THREAD.post.postedAt,
        },
      ],
    },
    replies: [GARDEN_FOLLOW_UP, GARDEN_REPLY],
  }),
  digest: {
    title: "زراعة الريحان",
    topic: "Gardening",
    tags: ["basil"],
    summary: "تنبت بذور الريحان في تربة رطبة.",
    keyPoints: ["اسق البذور برفق."],
    keptComments: [GARDEN_REPLY.id, GARDEN_FOLLOW_UP.id],
  },
};

export const SENTENCE =
  "Copying the database file while the writer is busy can tear a page, so take the copy with the online backup command instead.";

export const ARTICLE_TEXT = Array.from({ length: 8 }, () => SENTENCE).join("\n\n");

export const ARTICLE = {
  link: "https://example.com/guides/backing-up-sqlite",
  title: "Backing up SQLite",
  text: ARTICLE_TEXT,
  sentence: SENTENCE,
};

export const UNRELATED_TOPIC = {
  link: "https://example.com/guides/no-provider",
  name: "Backups",
  itemTitle: "A Digest sent with the Paste",
  summary: "A caller sent this Digest.",
};
