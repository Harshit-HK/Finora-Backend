import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Load backend/.env automatically in local development (zero dotenv dependency).
if (typeof process.loadEnvFile === 'function') {
  const envPath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../.env'
  );
  if (fs.existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
}

const nodeEnv = process.env.NODE_ENV || 'development';
const isProd = nodeEnv === 'production';

function readSecret(name) {
  const val = (process.env[name] || '').trim();
  if (val) return val;
  if (isProd) {
    throw new Error(`Missing required production environment variable: ${name}`);
  }
  return crypto.randomBytes(32).toString('hex');
}

const rawDevEmails = (process.env.DEVELOPER_EMAILS || '').trim();

export const env = {
  nodeEnv,
  isProd,
  port: Number(process.env.PORT) || 5000,
  corsOrigins: (process.env.CORS_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  dbClient: (process.env.DB_CLIENT || 'memory').toLowerCase(),
  mysql: {
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT) || 3306,
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || '',
    database: process.env.MYSQL_DATABASE || 'finora_db',
  },
  jwtAccessSecret: readSecret('JWT_ACCESS_SECRET'),
  jwtAccessTtlSec: Number(process.env.JWT_ACCESS_TTL_SEC) || 900,
  refreshTtlDays: Number(process.env.REFRESH_TTL_DAYS) || 7,
  cookieSecure: process.env.COOKIE_SECURE
    ? process.env.COOKIE_SECURE === 'true'
    : isProd,
  developerEmails: new Set(
    rawDevEmails
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  ),
};
