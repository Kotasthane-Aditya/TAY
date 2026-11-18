-- MySQL 5.5 compatibility. MySQL 8.0 ships UUID_TO_BIN / BIN_TO_UUID natively; 5.5 does not,
-- so they are provided as deterministic stored functions with identical semantics (no swap flag).
-- On MySQL 8 these definitions are harmless: unqualified calls resolve to the native functions.
DROP FUNCTION IF EXISTS UUID_TO_BIN;
DROP FUNCTION IF EXISTS BIN_TO_UUID;
CREATE FUNCTION UUID_TO_BIN(u CHAR(36)) RETURNS BINARY(16) DETERMINISTIC NO SQL RETURN UNHEX(REPLACE(u, '-', ''));
CREATE FUNCTION BIN_TO_UUID(b BINARY(16)) RETURNS CHAR(36) DETERMINISTIC NO SQL RETURN LOWER(CONCAT(SUBSTR(HEX(b), 1, 8), '-', SUBSTR(HEX(b), 9, 4), '-', SUBSTR(HEX(b), 13, 4), '-', SUBSTR(HEX(b), 17, 4), '-', SUBSTR(HEX(b), 21, 12)));
