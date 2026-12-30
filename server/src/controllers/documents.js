import * as documents from '../services/documents.js';
import {
	createCommit as commitDraft,
	compareBranchDraft as compareDocumentDraft,
	compareCommits as compareDocumentCommits,
	getCommit as readCommit,
	listCommits as readCommits,
	restoreCommit as restoreDocumentCommit,
} from '../services/commits.js';
import * as branches from '../services/branches.js';
import { completeMerge, previewMerge } from '../services/merges.js';

export function listDocuments(prisma) {
	return async (request, response) => {
		const result = await documents.listDocuments(
			prisma,
			request.user.id,
			request.params.projectId,
		);
		response.json({ documents: await Promise.all(result.map((document) => documents.toDocumentResponse(document, request.user.id))) });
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
		response.status(201).json({ document: await documents.toDocumentResponse(document, request.user.id) });
	};
}

export function getDocument(prisma) {
	return async (request, response) => {
		const document = await documents.getDocument(
			prisma,
			request.user.id,
			request.params.documentId,
		);
		response.json({ document: await documents.toDocumentResponse(document, request.user.id) });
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
		response.json({ document: await documents.toDocumentResponse(document, request.user.id) });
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
			document: result.document,
		});
	};
}

export function listDocumentCommits(prisma) {
	return async (request, response) => {
		const commits = await readCommits(prisma, request.user.id, request.params.documentId);
		response.json({ commits });
	};
}

export function getDocumentCommit(prisma) {
	return async (request, response) => {
		const commit = await readCommit(
			prisma,
			request.user.id,
			request.params.documentId,
			request.params.commitId,
		);
		response.json({ commit });
	};
}

export function compareDocumentVersions(prisma) {
	return async (request, response) => {
		const result = request.query.toDraft === 'true'
			? await compareDocumentDraft(
				prisma,
				request.user.id,
				request.params.documentId,
				request.query.branchName,
			)
			: await compareDocumentCommits(
				prisma,
				request.user.id,
				request.params.documentId,
				request.query.fromCommitId,
				request.query.toCommitId,
			);
		response.json({ comparison: result });
	};
}

export function restoreDocumentCommitHandler(prisma) {
	return async (request, response) => {
		const result = await restoreDocumentCommit(
			prisma,
			request.user.id,
			request.user.name,
			request.params.documentId,
			request.params.commitId,
			request.body,
		);
		response.status(201).json({
			commit: result.commit,
			branch: result.branch,
			restoredFrom: result.restoredFrom,
			document: result.document,
		});
	};
}

export function listDocumentBranches(prisma) {
	return async (request, response) => {
		const result = await branches.listBranches(
			prisma,
			request.user.id,
			request.params.documentId,
		);
		response.json({ branches: result });
	};
}

export function listArchivedDocumentBranches(prisma) {
	return async (request, response) => {
		const result = await branches.listArchivedBranches(prisma, request.user.id, request.params.documentId);
		response.json({ branches: result });
	};
}

export function archiveDocumentBranch(prisma) {
	return async (request, response) => {
		const branch = await branches.archiveBranch(
			prisma, request.user.id, request.params.documentId, request.params.branchName,
		);
		response.json({ branch });
	};
}

export function restoreArchivedDocumentBranch(prisma) {
	return async (request, response) => {
		const branch = await branches.restoreArchivedBranch(
			prisma, request.user.id, request.params.documentId, request.params.branchName,
		);
		response.json({ branch });
	};
}

export function createDocumentBranch(prisma) {
	return async (request, response) => {
		const branch = await branches.createBranch(
			prisma,
			request.user.id,
			request.params.documentId,
			request.body,
		);
		response.status(201).json({ branch });
	};
}

export function getDocumentBranch(prisma) {
	return async (request, response) => {
		const document = await branches.getBranchDraft(
			prisma,
			request.user.id,
			request.params.documentId,
			request.params.branchName,
		);
		response.json({ document });
	};
}

export function updateDocumentBranch(prisma) {
	return async (request, response) => {
		const document = await branches.updateBranchDraft(
			prisma,
			request.user.id,
			request.params.documentId,
			request.params.branchName,
			request.body,
		);
		response.json({ document });
	};
}

export function renameDocumentBranch(prisma) {
	return async (request, response) => {
		const branch = await branches.renameBranch(
			prisma,
			request.user.id,
			request.params.documentId,
			request.params.branchName,
			request.body,
		);
		response.json({ branch });
	};
}

export function deleteDocumentBranch(prisma) {
	return async (request, response) => {
		await branches.deleteBranch(
			prisma,
			request.user.id,
			request.params.documentId,
			request.params.branchName,
		);
		response.status(204).end();
	};
}

export function previewDocumentMerge(prisma) {
	return async (request, response) => {
		const merge = await previewMerge(
			prisma,
			request.user.id,
			request.params.documentId,
			request.body,
		);
		response.json({ merge });
	};
}

export function completeDocumentMerge(prisma) {
	return async (request, response) => {
		const result = await completeMerge(
			prisma,
			request.user.id,
			request.user.name,
			request.params.documentId,
			request.body,
		);
		response.status(201).json(result);
	};
}

export function deleteDocument(prisma) {
	return async (request, response) => {
		await documents.deleteDocument(prisma, request.user.id, request.params.documentId);
		response.status(204).end();
	};
}
