INSERT INTO `x_api_settings` (`id`, `sealed_token`, `item_limit_micros`, `day_limit_micros`) VALUES (1, 'sealed', 500000, 2000000);
INSERT INTO `x_api_spend` (`day`, `micros`, `posts`, `users`, `x_posts`) VALUES ('2026-12-04', 120000, 20, 2, 21), ('2026-12-05', 0, 0, 0, null);
INSERT INTO `items` (`id`, `source`, `kind`, `normalized_url`, `original_url`, `saved_at`) VALUES (1, 'x', 'x-post', 'https://x.com/i/status/1000000000000000001', 'https://x.com/someone/status/1000000000000000001', 1);
INSERT INTO `threads` (`item_id`, `source`, `generation`, `follow_ups`, `x_api_read`) VALUES (1, 'x', 1, 2, 1);
