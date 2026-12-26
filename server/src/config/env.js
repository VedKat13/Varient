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
const supabaseUrl = required('SUPABASE_URL');
const supabaseAnonKey = required('SUPABASE_ANON_KEY');

for (const [name, value] of [
  ['DATABASE_URL', databaseUrl],
  ['SUPABASE_URL', supabaseUrl],
]) {
  try {
    new URL(value);
  } catch {
    throw new Error(`${name} must be a valid URL.`);
  }
}

const parsedSupabaseUrl = new URL(supabaseUrl);
if (parsedSupabaseUrl.pathname !== '/' || parsedSupabaseUrl.search || parsedSupabaseUrl.hash) {
  throw new Error('SUPABASE_URL must be the Supabase project URL without a path, query, or fragment.');
}

const logLevel = process.env.LOG_LEVEL ?? 'debug';
if (!['trace', 'debug', 'info', 'warn', 'error', 'fatal'].includes(logLevel)) {
  throw new Error('LOG_LEVEL must be trace, debug, info, warn, error, or fatal.');
}

export const env = Object.freeze({
  port,
  nodeEnv,
  databaseUrl,
  supabaseUrl,
  supabaseAnonKey,
  logLevel,
});