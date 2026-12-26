import express from 'express';
import { checkDatabase, prisma } from './config/database.js';
import { errorHandler } from './middleware/errorHandler.js';
import { requireAuth } from './middleware/requireAuth.js';
import { createDocumentRouter } from './routes/documents.js';
import { createProjectRouter } from './routes/projects.js';

export function createApp({
	prismaClient = prisma,
	authMiddleware = requireAuth,
	databaseCheck = checkDatabase,
} = {}) {
	const app = express();
	const standardJsonParser = express.json({ limit: '1mb' });
	const mergeJsonParser = express.json({ limit: '8mb' });

	app.disable('x-powered-by');
	app.use((request, response, next) => {
		const isMergeSubmission = request.method === 'POST'
			&& /^\/api\/v1\/documents\/[^/]+\/merges$/.test(request.path);
		(isMergeSubmission ? mergeJsonParser : standardJsonParser)(request, response, next);
	});

	app.get('/api/health', (_request, response) => {
		response.json({ status: 'ok' });
	});

	app.get('/api/health/database', async (_request, response) => {
		try {
			await databaseCheck();
			response.json({ status: 'ok', database: 'connected' });
		} catch (error) {
			response.status(503).json({
				status: 'error',
				database: 'disconnected',
				message: error.message,
			});
		}
	});

	app.get('/api/v1/me', authMiddleware, (request, response) => {
		response.json({ user: { id: request.user.id, name: request.user.name } });
	});

	app.use('/api/v1/projects', createProjectRouter(prismaClient, authMiddleware));
	app.use('/api/v1', createDocumentRouter(prismaClient, authMiddleware));
	app.use((_request, response) => {
		response.status(404).json({
			error: { code: 'NOT_FOUND', message: 'Route not found.' },
		});
	});
	app.use(errorHandler);

	return app;
}
