import {
	nameTakenError,
	notFoundError,
	validationError,
	versionConflictError,
} from '../lib/httpError.js';
import {
	requireObjectBody,
	parseExpectedUpdatedAt,
	validateAllowedFields,
	validateName,
} from '../lib/requestValidation.js';

const documentFields = ['name', 'content'];
const documentUpdateFields = [...documentFields, 'expectedUpdatedAt'];

export async function listDocuments(prisma, ownerId, projectId) {
	await getOwnedProject(prisma, ownerId, projectId);
	return prisma.document.findMany({
		where: { projectId },
		orderBy: { updatedAt: 'desc' },
	});
}

export async function createDocument(prisma, ownerId, projectId, input) {
	const body = requireObjectBody(input);
	validateAllowedFields(body, documentFields);
	const name = validateName(body.name, 'Document name');
	const content = validateContent(body.content);

	await getOwnedProject(prisma, ownerId, projectId);
	try {
		return await prisma.document.create({
			data: { projectId, name, draftContent: content },
		});
	} catch (error) {
		if (error?.code === 'P2002') throw nameTakenError('document');
		throw error;
	}
}

export async function getDocument(prisma, ownerId, documentId) {
	const document = await findOwnedDocument(prisma, ownerId, documentId);
	if (!document) throw notFoundError('Document');
	return document;
}

export async function updateDocument(prisma, ownerId, documentId, input) {
	const body = requireObjectBody(input);
	validateAllowedFields(body, documentUpdateFields);
	const fieldsToUpdate = Object.keys(body).filter((field) => field !== 'expectedUpdatedAt');
	if (fieldsToUpdate.length === 0) {
		throw validationError('Provide at least one document field to update.');
	}
	const expectedUpdatedAt = parseExpectedUpdatedAt(body.expectedUpdatedAt);

	const document = await findOwnedDocument(prisma, ownerId, documentId, { id: true });
	if (!document) throw notFoundError('Document');

	const data = {};
	if ('name' in body) data.name = validateName(body.name, 'Document name');
	if ('content' in body) data.draftContent = validateContent(body.content);

	try {
		const updatedDocuments = await prisma.document.updateManyAndReturn({
			where: { id: document.id, updatedAt: expectedUpdatedAt },
			data: {
				...data,
				updatedAt: new Date(Math.max(Date.now(), expectedUpdatedAt.getTime() + 1)),
			},
		});
		if (updatedDocuments.length !== 1) {
			const latestDocument = await findOwnedDocument(prisma, ownerId, document.id);
			if (!latestDocument) throw notFoundError('Document');
			throw versionConflictError(toDocumentResponse(latestDocument));
		}
		return updatedDocuments[0];
	} catch (error) {
		if (error?.code === 'VERSION_CONFLICT' || error?.code === 'NOT_FOUND') throw error;
		if (error?.code === 'P2002') throw nameTakenError('document');
		throw error;
	}
}

export async function deleteDocument(prisma, ownerId, documentId) {
	const document = await findOwnedDocument(prisma, ownerId, documentId, { id: true });
	if (!document) throw notFoundError('Document');
	await prisma.document.delete({ where: { id: document.id } });
}

async function getOwnedProject(prisma, ownerId, projectId) {
	const project = await prisma.project.findFirst({
		where: { id: projectId, ownerId },
		select: { id: true },
	});
	if (!project) throw notFoundError('Project');
	return project;
}

function findOwnedDocument(prisma, ownerId, documentId, select) {
	return prisma.document.findFirst({
		where: {
			id: documentId,
			project: { is: { ownerId } },
		},
		...(select ? { select } : {}),
	});
}

function validateContent(content) {
	if (content === undefined) return '';
	if (typeof content !== 'string') {
		throw validationError('Document content must be a string.');
	}
	return content;
}

export function toDocumentResponse(document) {
	const { draftContent, ...result } = document;
	return { ...result, content: draftContent };
}
