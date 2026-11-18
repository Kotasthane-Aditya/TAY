import mysql from 'mysql2/promise';

// Every pooled connection runs in UTC and strict mode. MySQL 5.5 defaults to a non-strict
// sql_mode that silently truncates data, and TIMESTAMP columns follow the session time zone.
const SESSION_INIT = "SET time_zone = '+00:00', sql_mode = 'STRICT_TRANS_TABLES,NO_ENGINE_SUBSTITUTION'";

export function createDb(mysqlConfig) {
  const pool = mysql.createPool({ connectionLimit: 20, ...mysqlConfig, waitForConnections: true, namedPlaceholders: true, timezone: 'Z', charset: 'UTF8MB4_GENERAL_CI' });
  pool.pool.on('connection', (conn) => conn.query(SESSION_INIT));
  return {
    query: (sql, params) => pool.execute(sql, params),
    /** Text-protocol query: needed for statements that can't be prepared (CREATE FUNCTION/TRIGGER, multi-row DDL). */
    raw: (sql, params) => pool.query(sql, params),
    async transaction(fn) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const value = await fn({ query: (sql, p) => conn.execute(sql, p), raw: (sql, p) => conn.query(sql, p) });
        await conn.commit();
        return value;
      } catch (error) {
        await conn.rollback();
        throw error;
      } finally {
        conn.release();
      }
    },
    close: () => pool.end(),
  };
}
