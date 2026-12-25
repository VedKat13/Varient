import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { env } from './env.js';

const { Pool } = pg;

const pool = new Pool({ connectionString: env.databaseUrl });
const adapter = new PrismaPg(pool);

export const prisma = new PrismaClient({ adapter });

export async function checkDatabase() {
  await prisma.$queryRaw`SELECT 1`;
  return true;
}

export async function closeDatabase() {
  await prisma.$disconnect();
  await pool.end();
}
