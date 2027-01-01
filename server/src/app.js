import express from 'express';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDatabase, prisma } from './config/database.js';
import { errorHandler } from './middleware/errorHandler.js';
import { requireAuth } from './middleware/requireAuth.js';
import { requestTimingMiddleware } from './lib/requestTiming.js';
import { createDocumentRouter } from './routes/documents.js';
import { createProjectRouter } from './routes/projects.js';
import { createCatchRouter } from './routes/catch.js';
import { createProfileRouter } from './routes/profile.js';
import { PROFILE_UPDATE_VERSION, REQUIRED_PROFILE_FIELDS } from './lib/profileRequirements.js';

export function createApp({
	prismaClient = prisma,
	authMiddleware = requireAuth,
	databaseCheck = checkDatabase,
	serveClient = false,
	catchServices = {},
} = {}) {
	const app = express();
	const standardJsonParser = express.json({ limit: '1mb' });
	const mergeJsonParser = express.json({ limit: '8mb' });

	app.disable('x-powered-by');
	app.use(requestTimingMiddleware);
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
		response.json({
			user: {
				id: request.user.id,
				name: request.user.name,
				firstName: request.user.firstName,
				lastName: request.user.lastName,
				image: request.user.image,
			},
			profileUpdateRequired: request.user.profileUpdateRequired,
			profileUpdateVersion: PROFILE_UPDATE_VERSION,
			requiredProfileFields: REQUIRED_PROFILE_FIELDS,
		});
	});

	app.use('/api/v1/profile', createProfileRouter(prismaClient, authMiddleware));
	app.use('/api/v1/projects', createProjectRouter(prismaClient, authMiddleware));
	app.use('/api/v1/catch', createCatchRouter(prismaClient, authMiddleware, catchServices));
	app.use('/api/v1', createDocumentRouter(prismaClient, authMiddleware));
	if (serveClient) {
		const clientOutputDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../../public');
		app.use(express.static(clientOutputDirectory, { index: false }));
		app.use((request, response, next) => {
			if (request.method !== 'GET' || request.path === '/api' || request.path.startsWith('/api/')) {
				next();
				return;
			}
			response.sendFile(resolve(clientOutputDirectory, 'index.html'), (error) => {
				if (error) next(error);
			});
		});
	}
	app.use((_request, response) => {
		response.status(404).json({
			error: { code: 'NOT_FOUND', message: 'Route not found.' },
		});
	});
	app.use(errorHandler);

	return app;
}
