INSERT INTO `owner` (`id`, `password_hash`, `created_at`) VALUES (1, 'scrypt$N=32768$r=8$p=3$Zml4dHVyZS0wMDI2c2FsdA$bS0X0J9PlxyU5iPQtsk0h9JPgmgoxpnCertv81Fy4wI', 1);
INSERT INTO `sessions` (`digest`, `expires_at`) VALUES ('f03acf491c15aad0b52363630be025fc36ba581f005b4e5021db275cb8f0d29d', 4102444800000);
INSERT INTO `items` (`id`, `source`, `kind`, `normalized_url`, `original_url`, `saved_at`, `read_state`) VALUES (1, 'article', 'article', 'https://example.com/a', 'https://example.com/a', 1, 'unread');
INSERT INTO `spent_reset_codes` (`digest`, `spent_at`) VALUES ('240e45afce2c4640745dd03e38a831371266737c30d9f08f6e6f1149ea68bfe9', 1);
