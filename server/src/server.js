import { createApp } from './app.js';
import { closeDatabase, prisma } from './config/database.js';
import { env } from './config/env.js';
import { purgeExpiredProjects } from './services/projects.js';

const trashCleanupInterval = 60 * 60 * 1000;
let trashCleanupRunning = false;

async function cleanupExpiredTrash() {
	if (trashCleanupRunning) return;
	trashCleanupRunning = true;
	try {
		const deletedCount = await purgeExpiredProjects(prisma);
		if (deletedCount > 0) {
			console.info(`Permanently deleted ${deletedCount} expired trashed project(s).`);
		}
	} catch (error) {
		console.error('Unable to purge expired trashed projects.', error);
	} finally {
		trashCleanupRunning = false;
	}
}

const server = createApp({ serveClient: env.nodeEnv === 'production' }).listen(env.port, () => {
  console.log(`Varient API listening on http://localhost:${env.port}`);
});
void cleanupExpiredTrash();
const trashCleanupTimer = setInterval(() => void cleanupExpiredTrash(), trashCleanupInterval);
trashCleanupTimer.unref();

async function shutdown(signal) {
  console.log(`Received ${signal}; shutting down.`);
  clearInterval(trashCleanupTimer);
  server.close(async () => {
    await closeDatabase();
    process.exit(0);
  });
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));
