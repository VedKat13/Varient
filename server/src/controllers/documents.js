import * as documents from '../services/documents.js';
import { createCommit as commitDraft } from '../services/commits.js';

export function listDocuments(prisma) {
	return async (request, response) => {
		const result = await documents.listDocuments(
			prisma,
			request.user.id,
			request.params.projectId,
		);
		response.json({ documents: result.map(documents.toDocumentResponse) });
	};
}

export function createDocument(prisma) {
	return async (request, response) => {
		const document = await documents.createDocument(
			prisma,
			request.user.id,
			request.params.projectId,
			request.body,
		);
		response.status(201).json({ document: documents.toDocumentResponse(document) });
	};
}

export function getDocument(prisma) {
	return async (request, response) => {
		const document = await documents.getDocument(
			prisma,
			request.user.id,
			request.params.documentId,
		);
		response.json({ document: documents.toDocumentResponse(document) });
	};
}

export function updateDocument(prisma) {
	return async (request, response) => {
		const document = await documents.updateDocument(
			prisma,
			request.user.id,
			request.params.documentId,
			request.body,
		);
		response.json({ document: documents.toDocumentResponse(document) });
	};
}

export function createDocumentCommit(prisma) {
	return async (request, response) => {
		const result = await commitDraft(
			prisma,
			request.user.id,
			request.user.name,
			request.params.documentId,
			request.body,
		);
		response.status(201).json({
			commit: result.commit,
			branch: result.branch,
			document: documents.toDocumentResponse(result.document),
		});
	};
}

export function deleteDocument(prisma) {
	return async (request, response) => {
		await documents.deleteDocument(prisma, request.user.id, request.params.documentId);
		response.status(204).end();
	};
}
