import * as projects from '../services/projects.js';

export function listProjects(prisma) {
	return async (request, response) => {
		const result = await projects.listProjects(prisma, request.user.id);
		response.json({ projects: result });
	};
}

export function listTrashedProjects(prisma) {
	return async (request, response) => {
		const result = await projects.listTrashedProjects(prisma, request.user.id);
		response.json({ projects: result });
	};
}

export function createProject(prisma) {
	return async (request, response) => {
		const project = await projects.createProject(prisma, request.user.id, request.body);
		response.status(201).json({ project });
	};
}

export function getProject(prisma) {
	return async (request, response) => {
		const project = await projects.getProject(prisma, request.user.id, request.params.projectId);
		response.json({ project });
	};
}

export function updateProject(prisma) {
	return async (request, response) => {
		const project = await projects.updateProject(
			prisma,
			request.user.id,
			request.params.projectId,
			request.body,
		);
		response.json({ project });
	};
}

export function deleteProject(prisma) {
	return async (request, response) => {
		await projects.deleteProject(prisma, request.user.id, request.params.projectId);
		response.status(204).end();
	};
}

export function restoreProject(prisma) {
	return async (request, response) => {
		const project = await projects.restoreProject(prisma, request.user.id, request.params.projectId);
		response.json({ project });
	};
}

export function permanentlyDeleteProject(prisma) {
	return async (request, response) => {
		await projects.permanentlyDeleteProject(prisma, request.user.id, request.params.projectId);
		response.status(204).end();
	};
}
