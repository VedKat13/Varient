import { nameTakenError, notFoundError, validationError } from '../lib/httpError.js';
import {
	requireObjectBody,
	validateAllowedFields,
	validateName,
} from '../lib/requestValidation.js';

const projectFields = ['name', 'description'];

export function listProjects(prisma, ownerId) {
	return prisma.project.findMany({
		where: { ownerId },
		orderBy: { createdAt: 'desc' },
	});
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
		where: { id: projectId, ownerId },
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
		where: { id: projectId, ownerId },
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
		where: { id: projectId, ownerId },
		select: { id: true },
	});
	if (!project) throw notFoundError('Project');
	await prisma.project.delete({ where: { id: project.id } });
}

function validateDescription(description) {
	if (description === undefined || description === null) return null;
	if (typeof description !== 'string') {
		throw validationError('Project description must be a string or null.');
	}
	return description.trim() || null;
}
