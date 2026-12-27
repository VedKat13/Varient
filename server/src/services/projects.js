import { nameTakenError, notFoundError, validationError } from '../lib/httpError.js';
import {
	requireObjectBody,
	validateAllowedFields,
	validateName,
} from '../lib/requestValidation.js';

const projectFields = ['name', 'description'];
export const PROJECT_TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export function listProjects(prisma, ownerId) {
	return prisma.project.findMany({
		where: { ownerId, trashedAt: null },
		orderBy: { createdAt: 'desc' },
	});
}

export async function listTrashedProjects(prisma, ownerId) {
	await purgeExpiredProjects(prisma);
	const projects = await prisma.project.findMany({
		where: { ownerId, trashedAt: { not: null } },
		orderBy: { trashedAt: 'desc' },
	});
	return projects.map((project) => ({
		...project,
		deleteAt: new Date(project.trashedAt.getTime() + PROJECT_TRASH_RETENTION_MS),
	}));
}

export async function purgeExpiredProjects(prisma, now = new Date()) {
	const expiresBefore = new Date(now.getTime() - PROJECT_TRASH_RETENTION_MS);
	const expiredProjects = await prisma.project.findMany({
		where: { trashedAt: { lt: expiresBefore } },
		select: { id: true },
	});

	let deletedCount = 0;
	for (const { id } of expiredProjects) {
		if (await deleteTrashedProject(prisma, { id, trashedAt: { lt: expiresBefore } })) {
			deletedCount += 1;
		}
	}
	return deletedCount;
}

export async function createProject(prisma, ownerId, input) {
	const body = requireObjectBody(input);
	validateAllowedFields(body, projectFields);
	const name = validateName(body.name, 'Project name');
	const description = validateDescription(body.description);

	try {
		return await prisma.project.create({
			data: { name, description, ownerId },
		});
	} catch (error) {
		if (error?.code === 'P2002') throw nameTakenError('project');
		throw error;
	}
}

export async function getProject(prisma, ownerId, projectId) {
	const project = await prisma.project.findFirst({
		where: { id: projectId, ownerId, trashedAt: null },
	});
	if (!project) throw notFoundError('Project');
	return project;
}

export async function updateProject(prisma, ownerId, projectId, input) {
	const body = requireObjectBody(input);
	validateAllowedFields(body, projectFields);
	if (Object.keys(body).length === 0) {
		throw validationError('Provide at least one project field to update.');
	}

	const project = await prisma.project.findFirst({
		where: { id: projectId, ownerId, trashedAt: null },
		select: { id: true },
	});
	if (!project) throw notFoundError('Project');

	const data = {};
	if ('name' in body) data.name = validateName(body.name, 'Project name');
	if ('description' in body) data.description = validateDescription(body.description);

	try {
		return await prisma.project.update({ where: { id: project.id }, data });
	} catch (error) {
		if (error?.code === 'P2002') throw nameTakenError('project');
		throw error;
	}
}

export async function deleteProject(prisma, ownerId, projectId) {
	const project = await prisma.project.findFirst({
		where: { id: projectId, ownerId, trashedAt: null },
		select: { id: true },
	});
	if (!project) throw notFoundError('Project');
	await prisma.project.update({ where: { id: project.id }, data: { trashedAt: new Date() } });
}

export async function restoreProject(prisma, ownerId, projectId) {
	await purgeExpiredProjects(prisma);
	const project = await prisma.project.findFirst({
		where: { id: projectId, ownerId, trashedAt: { not: null } },
		select: { id: true },
	});
	if (!project) throw notFoundError('Trashed project');
	return prisma.project.update({ where: { id: project.id }, data: { trashedAt: null } });
}

export async function permanentlyDeleteProject(prisma, ownerId, projectId) {
	const deleted = await deleteTrashedProject(prisma, {
		id: projectId,
		ownerId,
		trashedAt: { not: null },
	});
	if (!deleted) throw notFoundError('Trashed project');
}

async function deleteTrashedProject(prisma, where) {
	return prisma.$transaction(async (transaction) => {
		const project = await transaction.project.findFirst({
			where,
			select: { id: true },
		});
		if (!project) return false;

		await deleteProjectCommits(transaction, project.id);
		await transaction.project.delete({ where: { id: project.id } });
		return true;
	});
}

async function deleteProjectCommits(transaction, projectId) {
	const documents = await transaction.document.findMany({
		where: { projectId },
		select: { id: true },
	});
	if (documents.length === 0) return;

	const branches = await transaction.branch.findMany({
		where: { documentId: { in: documents.map(({ id }) => id) } },
		select: { id: true },
	});
	if (branches.length === 0) return;

	await transaction.branch.updateMany({
		where: { id: { in: branches.map(({ id }) => id) } },
		data: { headCommitId: null },
	});
	await transaction.commit.deleteMany({
		where: { branchId: { in: branches.map(({ id }) => id) } },
	});
}

function validateDescription(description) {
	if (description === undefined || description === null) return null;
	if (typeof description !== 'string') {
		throw validationError('Project description must be a string or null.');
	}
	return description.trim() || null;
}
