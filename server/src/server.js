import { createApp } from './app.js';
import { closeDatabase } from './config/database.js';
import { env } from './config/env.js';

const server = createApp().listen(env.port, () => {
  console.log(`Varient API listening on http://localhost:${env.port}`);
});

async function shutdown(signal) {
  console.log(`Received ${signal}; shutting down.`);
  server.close(async () => {
    await closeDatabase();
    process.exit(0);
  });
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));
