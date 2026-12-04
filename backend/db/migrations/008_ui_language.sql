-- Interface language preference (Language preference in Settings). Separate from users.language, which is the
-- spoken/extraction language used by the AI voice assistant and must not change meaning.
-- Purely additive and nullable: NULL = the user never chose one (clients fall back to the device language / English).
ALTER TABLE users
  ADD COLUMN ui_language VARCHAR(8) NULL AFTER language;
