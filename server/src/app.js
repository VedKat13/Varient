import express from 'express';
import { toNodeHandler } from 'better-auth/node';
import { auth } from './config/auth.js';
import { checkDatabase, prisma } from './config/database.js';
import { requireAuth } from './middleware/requireAuth.js';

export function createApp() {
	const app = express();

	app.disable('x-powered-by');
	app.all('/api/auth/{*any}', toNodeHandler(auth));
	app.use(express.json({ limit: '1mb' }));

	app.get('/api/health', (_request, response) => {
		response.json({ status: 'ok' });
	});

	app.get('/api/health/database', async (_request, response) => {
		try {
			await checkDatabase();
			response.json({ status: 'ok', database: 'connected' });
		} catch (error) {
			response.status(503).json({
				status: 'error',
				database: 'disconnected',
				message: error.message,
			});
		}
	});

	app.get('/api/v1/projects', requireAuth, async (request, response) => {
		const projects = await prisma.project.findMany({
			where: { ownerId: request.user.id },
			orderBy: { createdAt: 'desc' },
		});
		response.json({ projects });
	});

	app.post('/api/v1/projects', requireAuth, async (request, response) => {
		const name = typeof request.body.name === 'string' ? request.body.name.trim() : '';
		const description = typeof request.body.description === 'string'
			? request.body.description.trim()
			: null;

		if (!name || name.length > 100) {
			response.status(400).json({
				error: { code: 'VALIDATION_ERROR', message: 'Project name must be 1-100 characters.' },
			});
			return;
		}

		try {
			const project = await prisma.project.create({
				data: {
					name,
					description,
					ownerId: request.user.id,
				},
			});
			response.status(201).json({ project });
		} catch (error) {
			if (error?.code === 'P2002') {
				response.status(409).json({
					error: { code: 'NAME_TAKEN', message: 'A project with this name already exists.' },
				});
				return;
			}
			throw error;
		}
	});

	app.get('/api/v1/projects/:projectId', requireAuth, async (request, response) => {
		const project = await prisma.project.findFirst({
			where: { id: request.params.projectId, ownerId: request.user.id },
		});

		if (!project) {
			response.status(404).json({
				error: { code: 'NOT_FOUND', message: 'Project not found.' },
			});
			return;
		}
		response.json({ project });
	});

	app.patch('/api/v1/projects/:projectId', requireAuth, async (request, response) => {
		const existing = await prisma.project.findFirst({
			where: { id: request.params.projectId, ownerId: request.user.id },
		});

		if (!existing) {
			response.status(404).json({
				error: { code: 'NOT_FOUND', message: 'Project not found.' },
			});
			return;
		}

		const data = {};
		if (typeof request.body.name === 'string') {
			const name = request.body.name.trim();
			if (!name || name.length > 100) {
				response.status(400).json({
					error: { code: 'VALIDATION_ERROR', message: 'Project name must be 1-100 characters.' },
				});
				return;
			}
			data.name = name;
		}
		if (typeof request.body.description === 'string') {
			data.description = request.body.description.trim() || null;
		}

		try {
			const project = await prisma.project.update({
				where: { id: existing.id },
				data,
			});
			response.json({ project });
		} catch (error) {
			if (error?.code === 'P2002') {
				response.status(409).json({
					error: { code: 'NAME_TAKEN', message: 'A project with this name already exists.' },
				});
				return;
			}
			throw error;
		}
	});

	app.delete('/api/v1/projects/:projectId', requireAuth, async (request, response) => {
		const project = await prisma.project.findFirst({
			where: { id: request.params.projectId, ownerId: request.user.id },
			select: { id: true },
		});

		if (!project) {
			response.status(404).json({
				error: { code: 'NOT_FOUND', message: 'Project not found.' },
			});
			return;
		}

		await prisma.project.delete({ where: { id: project.id } });
		response.status(204).end();
	});

	return app;
}
