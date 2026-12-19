export type Skips = ReadonlyArray<string>;

export const STEP_ONE_REWRITES: Skips = [
  "ai_tasks.inputs",
  "ai_tasks.result",
  "ai_tasks.context",
  "digests.digest",
  "highlights.comment_id",
  "items.pending_digest",
  "items.x_note",
  "jobs.attempt_pending",
  "jobs.wait_reason",
  "reddit_comments.id",
  "reddit_comments.parent_id",
  "x_verifications.digest",
];

export const STEP_ONE_DROPS: Skips = [
  "owner.password_hash",
  "proposals.from_tag_id",
  "proposals.into_tag_id",
  "proposals.from_topic_id",
  "proposals.into_topic_id",
  "proposals.highlight_id",
  "proposals.topic_id",
  "proposals.from_item_id",
  "proposals.into_item_id",
  "proposals.from_digest",
  "proposals.into_digest",
  "restores.writing",
  "x_verifications.cli_attempts",
];

export const RERUN_GENERATED: Skips = ["database_identity.value"];

export const EXACT: Skips = [];

type KeptRows = Readonly<Record<string, string>>;

export interface RowChanges {
  readonly fewer: KeptRows;
  readonly more: Skips;
}

export const SAME_ROWS: RowChanges = { fewer: {}, more: EXACT };

interface FileChanges {
  readonly rewrites?: Skips;
  readonly drops?: Skips;
  readonly fewer?: KeptRows;
  readonly more?: Skips;
}

const KEPT_VAULT_ROW =
  "CASE kind WHEN 'item' THEN subject_id > 0 WHEN 'topic' THEN subject_id > 0 WHEN 'index' THEN subject_id = 0 WHEN 'log' THEN subject_id = 0 WHEN 'log-month' THEN subject_id BETWEEN 1 AND 999912 AND subject_id % 100 BETWEEN 1 AND 12 END";

const UNDECLINED = "proposal_id NOT IN (SELECT id FROM proposals WHERE state = 'declined')";

const STEP_TWO_FILES: Readonly<Record<string, FileChanges>> = {
  "0005_digest_failed_read_state_dropped.sql": {
    rewrites: ["restores.restored"],
    drops: ["items.digest_failed", "items.read_state"],
  },
  "0006_restore_states.sql": {
    rewrites: ["restores.state", "restores.failure", "restores.finished_at"],
  },
  "0007_pending_pages_and_single_call.sql": {
    drops: ["jobs.page"],
  },
  "0008_job_subjects.sql": {
    rewrites: [
      "ai_tasks.state",
      "ai_tasks.result",
      "ai_tasks.refusal",
      "ai_tasks.status",
      "ai_tasks.item_id",
      "jobs.item_id",
      "jobs.topic_id",
      "jobs.address",
      "jobs.state",
      "jobs.stale_requeues",
      "jobs.attempt_generation",
      "jobs.attempt_pending",
      "jobs.claim_expires",
      "jobs.wait_reason",
    ],
    fewer: {
      jobs: "CASE kind WHEN 'topic_overview' THEN topic_id IS NOT NULL WHEN 'export' THEN EXISTS (SELECT 1 FROM exports WHERE 'exports/' || exports.id = jobs.address) WHEN 'restore' THEN EXISTS (SELECT 1 FROM restores WHERE 'restores/' || restores.id = jobs.address) ELSE 1 END",
    },
  },
  "0009_library_changes.sql": {
    rewrites: ["exports.state", "exports.failure", "exports.updated_at"],
  },
  "0010_digest_ids.sql": {
    rewrites: ["digests.task_id"],
    fewer: { ai_tasks: "executor IS NOT 'caller'" },
  },
  "0011_digest_columns.sql": {
    rewrites: ["ai_tasks.context"],
    drops: ["digests.digest", "digests.topic"],
  },
  "0012_provider_row_families.sql": {
    rewrites: ["settings.model", "settings.sealed_key", "settings.effort", "settings.cli_choice"],
  },
  "0013_provider_choice_in_settings.sql": {
    rewrites: ["settings.provider", "settings.base_url"],
    drops: ["grok_bot_settings.use_as_provider"],
    more: ["settings"],
  },
  "0014_task_purpose_and_reported_state.sql": {
    rewrites: ["ai_tasks.state", "ai_tasks.refusal", "ai_tasks.answered_at"],
    fewer: { scheduled_runs: "task NOT GLOB 'bot-release:*'" },
    more: ["threadsift_bot"],
  },
  "0015_supplied_digests_and_digest_marker.sql": {
    rewrites: ["exports.tally"],
    drops: ["items.pending_digest", "items.digest_failure", "jobs.attempt_pending"],
  },
  "0017_x_checks_downloaded_at.sql": {
    rewrites: ["x_checks.cursor"],
  },
  "0018_thread_source_columns.sql": {
    rewrites: [
      "threads.archived_at",
      "threads.linked_url",
      "threads.post_link",
      "threads.x_api_read",
    ],
  },
  "0020_x_posts.sql": {
    rewrites: ["threads.x_attribution"],
    drops: ["threads.follow_ups", "threads.follow_up_ids"],
  },
  "0021_x_authors_and_media_role.sql": {
    drops: ["threads.x_attribution"],
  },
  "0022_disagreement_pins.sql": {
    drops: ["pins.from_item_id", "pins.into_item_id", "pins.from_digest", "pins.into_digest"],
    fewer: { pins: "kind IN ('tag-merge', 'topic-merge')" },
  },
  "0023_merge_runs_and_declined_pairs.sql": {
    rewrites: ["proposals.reason", "proposals.state"],
    drops: [
      "proposals.cursor",
      "proposals.moved",
      "proposals.unit_revision",
      "proposals.failed_runs",
    ],
    fewer: { tag_merge_proposals: UNDECLINED, topic_merge_proposals: UNDECLINED },
  },
  "0024_vault_queue_subject_keys.sql": {
    drops: ["mirror_notes.subject_id", "mirror_files.subject_id"],
    fewer: { mirror_notes: KEPT_VAULT_ROW, mirror_files: KEPT_VAULT_ROW },
  },
  "0025_bookmark_window.sql": {
    fewer: { imports: "name IS NOT 'x-bookmarks-marker'" },
  },
  "0026_vault_lease_claim.sql": {
    drops: ["vault_settings.generation"],
  },
};

function ofStepTwo(change: "rewrites" | "drops" | "more"): Skips {
  return Object.values(STEP_TWO_FILES).flatMap((file) => file[change] ?? []);
}

export const STEP_TWO_REWRITES: Skips = ofStepTwo("rewrites");

export const STEP_TWO_DROPS: Skips = ofStepTwo("drops");

export const STEP_TWO_ROWS: RowChanges = {
  fewer: Object.fromEntries(
    Object.values(STEP_TWO_FILES).flatMap(({ fewer = {} }) => Object.entries(fewer)),
  ),
  more: ofStepTwo("more"),
};
