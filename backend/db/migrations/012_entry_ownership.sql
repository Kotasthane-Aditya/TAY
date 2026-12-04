-- Accounts: every expense / income entry is either "personal" or "organizational".
-- NULL = decided by the workspace (a business workspace's entries are organizational, a personal workspace's are personal),
-- which is exactly how every existing row behaved, so nothing changes for old data.
-- Team views only ever include organizational entries: a personal expense is never shown to the team.
ALTER TABLE expenses
  ADD COLUMN ownership ENUM('PERSONAL','ORGANIZATIONAL') NULL DEFAULT NULL;
