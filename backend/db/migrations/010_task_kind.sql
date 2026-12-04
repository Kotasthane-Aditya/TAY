-- Individual accounts can file a task as "individual" or "organizational" (the same two lists business accounts have).
-- Business accounts keep deriving the kind from who created / is assigned the task, so this column stays NULL for them.
-- NULL = individual (every task an individual account made before this migration is a personal to-do).
ALTER TABLE tasks
  ADD COLUMN kind ENUM('INDIVIDUAL','ORGANIZATIONAL') NULL DEFAULT NULL;
