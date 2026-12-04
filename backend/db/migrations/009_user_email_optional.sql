-- Phone number is the one required contact at sign-up; email becomes optional. NULL = the person gave no email.
-- The UNIQUE index on users.email stays (MySQL allows many NULLs), so two real emails can still never collide.
-- Existing rows are untouched. Without this migration the API still works: sign-up simply requires an email until it is applied.
ALTER TABLE users
  MODIFY email VARCHAR(254) CHARACTER SET utf8 COLLATE utf8_general_ci NULL;
