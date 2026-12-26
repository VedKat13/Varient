import { createHash } from 'node:crypto';
import {
	branchHeadConflictError,
	branchNotFoundError,
	notFoundError,
	validationError,
	versionConflictError,
} from '../lib/httpError.js';
import {
	parseExpectedUpdatedAt,
	requireObjectBody,
	validateAllowedFields,
} from '../lib/requestValidation.js';
import { toDocumentResponse } from './documents.js';

const commitFields = ['message', 'expectedUpdatedAt', 'branchName'];

export async function createCommit(prisma, ownerId, authorName, documentId, input) {
	const body = requireObjectBody(input);
	validateAllowedFields(body, commitFields);

	if (typeof body.message !== 'string' || !body.message.trim() || body.message.trim().length > 500) {
		throw validationError('Commit message must be 1-500 characters.');
	}
	const message = body.message.trim();
	const expectedUpdatedAt = parseExpectedUpdatedAt(body.expectedUpdatedAt);
	const branchName = body.branchName === undefined ? 'main' : body.branchName;
	if (typeof branchName !== 'string' || !branchName.trim() || branchName.trim().length > 100) {
		throw validationError('Branch name must be 1-100 characters.');
	}

	return prisma.$transaction(async (transaction) => {
		const document = await transaction.document.findFirst({
			where: {
				id: documentId,
				project: { is: { ownerId } },
			},
		});
		if (!document) throw notFoundError('Document');

		const branch = await transaction.branch.findFirst({
			where: { documentId, name: branchName.trim() },
		});
		if (!branch) throw branchNotFoundError(branchName.trim());

		const updatedDocuments = await transaction.document.updateManyAndReturn({
			where: { id: documentId, updatedAt: expectedUpdatedAt },
			data: {
				updatedAt: new Date(Math.max(Date.now(), expectedUpdatedAt.getTime() + 1)),
			},
		});
		if (updatedDocuments.length !== 1) {
			const latestDocument = await transaction.document.findFirst({
				where: { id: documentId, project: { is: { ownerId } } },
			});
			if (!latestDocument) throw notFoundError('Document');
			throw versionConflictError(toDocumentResponse(latestDocument));
		}

		const committedDocument = updatedDocuments[0];
		const commit = await transaction.commit.create({
			data: {
				branchId: branch.id,
				content: committedDocument.draftContent,
				hash: createHash('sha256').update(committedDocument.draftContent, 'utf8').digest('hex'),
				message,
				authorId: ownerId,
				authorName,
				firstParentId: branch.headCommitId,
				secondParentId: null,
			},
		});

		const updatedBranches = await transaction.branch.updateMany({
			where: { id: branch.id, headCommitId: branch.headCommitId },
			data: { headCommitId: commit.id },
		});
		if (updatedBranches.count !== 1) {
			const latestBranch = await transaction.branch.findFirst({
				where: { documentId, name: branchName.trim() },
			});
			if (!latestBranch) throw branchNotFoundError(branchName.trim());
			throw branchHeadConflictError(latestBranch);
		}

		return { commit, document: committedDocument, branch: { ...branch, headCommitId: commit.id } };
	});
}
