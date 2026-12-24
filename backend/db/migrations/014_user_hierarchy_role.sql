-- User self-reported role/position and reporting manager in their company.
ALTER TABLE users
  ADD COLUMN job_role VARCHAR(120) NULL,
  ADD COLUMN reports_to VARCHAR(160) NULL;
