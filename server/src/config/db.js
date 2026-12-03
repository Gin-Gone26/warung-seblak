const mysql = require('mysql2/promise');
require('dotenv').config();

const dbHost = process.env.DB_HOST || 'localhost';
const useSsl =
  String(process.env.DB_SSL || '').toLowerCase() === 'true' ||
  (!['localhost', '127.0.0.1'].includes(dbHost) && dbHost.includes('tidbcloud.com'));

const pool = mysql.createPool({
  host: dbHost,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'warung_seblak',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  ...(useSsl
    ? {
        ssl: {
          minVersion: 'TLSv1.2',
          rejectUnauthorized: true,
        },
      }
    : {}),
});

module.exports = pool;