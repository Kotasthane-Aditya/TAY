-- "My birthdays & anniversaries": dates of people the user knows (friends, family, clients), added by typing or by the voice assistant.
-- Private to the user who added them (no organisation scope: they follow the person between workspaces).
-- Only the day and month are required; the year is optional and only used to say "turns 30" / "5 years".
CREATE TABLE personal_celebrations (
  id BINARY(16) PRIMARY KEY,
  user_id BINARY(16) NOT NULL,
  kind ENUM('BIRTHDAY','ANNIVERSARY') NOT NULL,
  name VARCHAR(200) NOT NULL,
  event_month TINYINT UNSIGNED NOT NULL,
  event_day TINYINT UNSIGNED NOT NULL,
  event_year SMALLINT UNSIGNED NULL,
  note VARCHAR(300) NULL,
  source ENUM('MANUAL','AI') NOT NULL DEFAULT 'MANUAL',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX ix_personal_celebrations_user (user_id, event_month, event_day),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
