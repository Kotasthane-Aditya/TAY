-- Allow users to report to multiple roles or people (comma-separated).
ALTER TABLE users
  MODIFY COLUMN reports_to VARCHAR(500) NULL;
