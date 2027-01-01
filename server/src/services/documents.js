import {
	branchNotFoundError,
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
import { readContent, storeContent } from './contentStore.js';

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
	const draftContentHash = await storeContent(ownerId, content);

	try {
		return await prisma.document.create({
			data: { projectId, name, draftContentHash },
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

	const data = {};
	if ('name' in body) data.name = validateName(body.name, 'Document name');
	if ('content' in body) {
		const document = await findOwnedDocument(prisma, ownerId, documentId);
		if (!document) throw notFoundError('Document');
		data.draftContentHash = await storeContent(ownerId, validateContent(body.content));
	}

	try {
		return await prisma.$transaction(async (transaction) => {
			const document = await findOwnedDocument(transaction, ownerId, documentId);
			if (!document) throw notFoundError('Document');
			const updatedDocuments = await transaction.document.updateManyAndReturn({
				where: { id: document.id, updatedAt: expectedUpdatedAt },
				data: {
					...data,
					updatedAt: new Date(Math.max(Date.now(), expectedUpdatedAt.getTime() + 1)),
				},
			});
			if (updatedDocuments.length !== 1) {
				const latestDocument = await findOwnedDocument(transaction, ownerId, document.id);
				if (!latestDocument) throw notFoundError('Document');
				throw versionConflictError(await toDocumentResponse(latestDocument, ownerId));
			}

			if ('content' in body) {
				const mainBranch = await transaction.branch.findFirst({
					where: { documentId, name: 'main' },
				});
				if (!mainBranch) throw branchNotFoundError('main');
				const updatedBranches = await transaction.branch.updateManyAndReturn({
					where: { id: mainBranch.id, updatedAt: mainBranch.updatedAt },
					data: {
						draftContentHash: data.draftContentHash,
						updatedAt: new Date(Math.max(Date.now(), mainBranch.updatedAt.getTime() + 1)),
					},
				});
				if (updatedBranches.length !== 1) {
					const latestBranch = await transaction.branch.findFirst({ where: { id: mainBranch.id } });
					if (!latestBranch) throw branchNotFoundError('main');
					throw versionConflictError({
						id: document.id,
						projectId: document.projectId,
						name: updatedDocuments[0].name,
						content: await readContent(ownerId, latestBranch.draftContentHash.trim()),
						branchName: 'main',
						updatedAt: latestBranch.updatedAt,
						documentUpdatedAt: document.updatedAt,
						headCommitId: latestBranch.headCommitId,
					});
				}
			}
			return updatedDocuments[0];
		});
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
		where: { id: projectId, ownerId, trashedAt: null },
		select: { id: true },
	});
	if (!project) throw notFoundError('Project');
	return project;
}

function findOwnedDocument(prisma, ownerId, documentId, select) {
	return prisma.document.findFirst({
		where: {
			id: documentId,
			project: { is: { ownerId, trashedAt: null } },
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

export async function toDocumentResponse(document, ownerId) {
	const { draftContentHash, ...result } = document;
	return { ...result, content: await readContent(ownerId, draftContentHash?.trim()) };
}
