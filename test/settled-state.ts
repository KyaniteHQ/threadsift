import { DatabaseSync } from "node:sqlite";

const CONTRADICTIONS = {
  "an AI task is open and its job is over, so nothing will end it":
    "select id from ai_tasks where state in ('running', 'reported') and job_id is not null and not exists (select 1 from jobs where jobs.id = ai_tasks.job_id and jobs.state <> 'done')",
  "an AI task has its answer and no job that applies it":
    "select id from ai_tasks where state = 'running' and answered_at is not null and job_id is null",
  "a Grok Bot task waits for an answer without the text it asks about":
    "select id from ai_tasks where executor = 'grok-bot' and state = 'running' and answered_at is null and inputs = ''",
  "an X post is marked absent and its text is still stored":
    "select id from items where x_note = 'x-post-absent' and (post_text is not null or post_text_key is not null)",
  "an Export runs and no open job carries it on":
    "select id from exports where state = 'running' and not exists (select 1 from jobs where jobs.export_id = exports.id and jobs.state <> 'done')",
  "a job runs and its claim has no end":
    "select id from jobs where state = 'running' and claim_expires is null",
} as const;

export function unsettledIn(file: string): ReadonlyArray<string> {
  using database = new DatabaseSync(file, { readOnly: true });

  return Object.entries(CONTRADICTIONS).flatMap(([rule, query]) => {
    const rows = database.prepare(query).all();

    return rows.length === 0 ? [] : [`${rule}: ${JSON.stringify(rows)}`];
  });
}
