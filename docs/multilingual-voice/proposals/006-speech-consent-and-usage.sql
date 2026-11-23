-- PROPOSAL (NOT APPLIED ANYWHERE): consent ledger and monthly usage for server-side voice transcription.
-- Review, then apply in the usual way: copy to backend/db/migrations/006_speech_consent_and_usage.sql and run `npm run db:migrate`.
-- Until these two tables exist the API reports `consent_storage_unavailable` and the whole feature stays OFF.
--
-- Conventions follow the existing migrations (MySQL 5.5 compatible: one CURRENT_TIMESTAMP column per table, no fractional
-- seconds, utf8mb4, InnoDB). Purely additive: no existing table or column is changed.

-- Append-only consent ledger. The latest row for a user is the current state. Never updated or deleted by the app, so the
-- history of who agreed to what text, and when, is preserved. `consent_version` identifies the exact disclosure text shown
-- (see backend/src/stt/consent.js); `provider` names the third party that receives the audio.
CREATE TABLE user_speech_consents (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BINARY(16) NOT NULL,
  consent_version VARCHAR(32) NOT NULL,
  provider VARCHAR(32) NOT NULL,
  status ENUM('GRANTED','WITHDRAWN') NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_user_speech_consents_user (user_id, id),
  CONSTRAINT fk_user_speech_consents_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Monthly usage per user (period = 'YYYY-MM', UTC). Powers the per-user and deployment-wide monthly caps
-- (STT_MONTHLY_* settings). Holds counters only: no audio, no text.
CREATE TABLE speech_usage (
  user_id BINARY(16) NOT NULL,
  period CHAR(7) NOT NULL,
  requests INT UNSIGNED NOT NULL DEFAULT 0,
  audio_seconds INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, period),
  KEY idx_speech_usage_period (period),
  CONSTRAINT fk_speech_usage_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
