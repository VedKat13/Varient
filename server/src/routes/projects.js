import { Router } from 'express';
import {
	createProject,
	deleteProject,
	getProject,
	listProjects,
	listTrashedProjects,
	permanentlyDeleteProject,
	restoreProject,
	updateProject,
} from '../controllers/projects.js';
import { validateUuidParam } from '../lib/requestValidation.js';

export function createProjectRouter(prisma, authMiddleware) {
	const router = Router();
	router.param('projectId', validateUuidParam('projectId'));

	router.route('/')
		.all(authMiddleware)
		.get(listProjects(prisma))
		.post(createProject(prisma));
	router.get('/trash', authMiddleware, listTrashedProjects(prisma));
	router.post('/:projectId/restore', authMiddleware, restoreProject(prisma));
	router.delete('/:projectId/permanent', authMiddleware, permanentlyDeleteProject(prisma));
	router.route('/:projectId')
		.all(authMiddleware)
		.get(getProject(prisma))
		.patch(updateProject(prisma))
		.delete(deleteProject(prisma));

	return router;
}
