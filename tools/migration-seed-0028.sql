INSERT INTO `x_settings` (`id`, `reader`) VALUES (1, 'grok-cli');
INSERT INTO `items` (`id`, `source`, `kind`, `normalized_url`, `original_url`, `saved_at`, `read_state`, `x_note`) VALUES (1, 'x', 'x-post', 'https://x.com/a/status/1', 'https://x.com/a/status/1', 1, 'unread', 'cli-failed'), (2, 'x', 'x-post', 'https://x.com/a/status/2', 'https://x.com/a/status/2', 2, 'unread', 'bot-failed');
INSERT INTO `jobs` (`kind`, `item_id`, `address`, `state`, `attempts`, `next_attempt_at`, `wait_reason`) VALUES ('fetch', 1, 'https://x.com/a/status/1', 'queued', 1, 5, 'x-reread'), ('fetch', 2, 'https://x.com/a/status/2', 'queued', 1, 5, 'x-verify');
INSERT INTO `x_verifications` (`item_id`, `revision`, `thread`, `cli_attempts`, `digest`, `judged`) VALUES (1, 0, '{}', 1, NULL, '{}');
