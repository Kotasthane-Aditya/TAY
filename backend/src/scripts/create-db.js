// Creates the configured database (utf8mb4) if it doesn't exist. Usage: npm run db:create
import mysql from 'mysql2/promise';
import { config } from '../config.js';

const { database, connectionLimit, ...server } = config().mysql;
if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error(`Unsafe database name: ${database}`);
const conn = await mysql.createConnection(server);
const [[{ v }]] = await conn.query('SELECT VERSION() AS v');
await conn.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
console.log(`Database \`${database}\` ready on MySQL ${v}`);
await conn.end();
