import dotenv from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../');
dotenv.config({
  path: [
    resolve(projectRoot, '.env.local'),
    resolve(projectRoot, '.env'),
  ],
});

function required(name) {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(`${name} is required. Copy .env.example to .env and configure it.`);
  }

  return value;
}

const port = Number(process.env.PORT ?? 4000);
const nodeEnv = process.env.NODE_ENV ?? 'development';

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.');
}

if (!['development', 'test', 'production'].includes(nodeEnv)) {
  throw new Error('NODE_ENV must be development, test, or production.');
}

const databaseUrl = required('DATABASE_URL');
const betterAuthSecret = required('BETTER_AUTH_SECRET');
const betterAuthUrl = required('BETTER_AUTH_URL');
const clientOrigin = required('CLIENT_ORIGIN');

if (betterAuthSecret.length < 32) {
  throw new Error('BETTER_AUTH_SECRET must contain at least 32 characters.');
}

for (const [name, value] of [
  ['DATABASE_URL', databaseUrl],
  ['BETTER_AUTH_URL', betterAuthUrl],
  ['CLIENT_ORIGIN', clientOrigin],
]) {
  try {
    new URL(value);
  } catch {
    throw new Error(`${name} must be a valid URL.`);
  }
}

const logLevel = process.env.LOG_LEVEL ?? 'debug';
if (!['trace', 'debug', 'info', 'warn', 'error', 'fatal'].includes(logLevel)) {
  throw new Error('LOG_LEVEL must be trace, debug, info, warn, error, or fatal.');
}

export const env = Object.freeze({
  port,
  nodeEnv,
  databaseUrl,
  betterAuthSecret,
  betterAuthUrl,
  clientOrigin,
  logLevel,
});