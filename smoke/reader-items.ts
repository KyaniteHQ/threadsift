const THREAD_ID = "3000000000000000001";

export const THREAD_LINK = `https://x.com/oldname/status/${THREAD_ID}`;

export const THREAD_TITLE = "Online backups for a busy database file";

export const THREAD_TOPIC = "Databases";

export const FACT =
  "Run sqlite3 app.db '.backup copy.db', then run PRAGMA integrity_check on the copy.";

export const ANSWER = "That also works from Python.";

const reply = (id: string, parentId: string, author: string, text: string) => ({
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
    reply("3000000000000000012", "3000000000000000011", "Someone", ANSWER),
    reply("3000000000000000013", THREAD_ID, "carol", "lol"),
  ],
};
