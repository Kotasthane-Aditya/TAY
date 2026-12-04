-- Accounts: the expenses "rough book" also records income.
-- Purely additive: every existing row becomes an 'expense' (the column default), nothing is rewritten or deleted.
-- MySQL 5.5 compatible: ENUM column with a default, plain secondary index.
ALTER TABLE expenses
  ADD COLUMN entry_type ENUM('expense','income') NOT NULL DEFAULT 'expense' AFTER user_id,
  ADD INDEX ix_expense_type_user_day (organization_id, entry_type, user_id, spent_on);
