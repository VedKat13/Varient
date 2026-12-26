import { createHash } from 'node:crypto';
import { diffLines, diffWordsWithSpace } from 'diff';
import {
	branchHeadConflictError,
	branchNotFoundError,
	commitNotFoundError,
	emptyCommitError,
	notFoundError,
	restoreDirtyDraftError,
	validationError,
	versionConflictError,
} from '../lib/httpError.js';
import {
	parseExpectedUpdatedAt,
	requireObjectBody,
	validateAllowedFields,
} from '../lib/requestValidation.js';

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
				project: { is: { ownerId, trashedAt: null } },
			},
		});
		if (!document) throw notFoundError('Document');

		const branch = await transaction.branch.findFirst({
			where: { documentId, name: branchName.trim(), archivedAt: null },
		});
		if (!branch) throw branchNotFoundError(branchName.trim());

		if (branch.updatedAt.getTime() !== expectedUpdatedAt.getTime()) {
			throw versionConflictError(branchDraftResponse(document, branch));
		}
		const hash = createHash('sha256').update(branch.draftContent, 'utf8').digest('hex');
		if (branch.headCommitId) {
			const headCommit = await transaction.commit.findFirst({
				where: { id: branch.headCommitId, branch: { is: { documentId } } },
				select: { id: true, hash: true },
			});
			if (headCommit && headCommit.hash.trim() === hash) {
				throw emptyCommitError();
			}
		}

		const draftUpdates = await transaction.branch.updateManyAndReturn({
			where: { id: branch.id, updatedAt: expectedUpdatedAt },
			data: {
				updatedAt: new Date(Math.max(Date.now(), expectedUpdatedAt.getTime() + 1)),
			},
		});
		if (draftUpdates.length !== 1) {
			const latestBranch = await transaction.branch.findFirst({
				where: { id: branch.id },
			});
			if (!latestBranch) throw branchNotFoundError(branchName.trim());
			throw versionConflictError(branchDraftResponse(document, latestBranch));
		}

		const committedBranch = draftUpdates[0];
		const commit = await transaction.commit.create({
			data: {
				branchId: branch.id,
				content: committedBranch.draftContent,
				hash,
				message,
				authorId: ownerId,
				authorName,
				firstParentId: branch.headCommitId,
				secondParentId: null,
			},
		});

		const headUpdate = await transaction.branch.updateMany({
			where: { id: branch.id, headCommitId: branch.headCommitId },
			data: { headCommitId: commit.id, updatedAt: committedBranch.updatedAt },
		});
		if (headUpdate.count !== 1) {
			const latestBranch = await transaction.branch.findFirst({
				where: { documentId, name: branchName.trim(), archivedAt: null },
			});
			if (!latestBranch) throw branchNotFoundError(branchName.trim());
			throw branchHeadConflictError(latestBranch);
		}

		return {
			commit,
			document: branchDraftResponse(document, committedBranch),
			branch: { ...committedBranch, headCommitId: commit.id },
		};
	});
}

export async function listCommits(prisma, ownerId, documentId) {
	await getOwnedDocument(prisma, ownerId, documentId);
	const branches = await prisma.branch.findMany({
		where: { documentId },
		select: { id: true },
	});

	if (branches.length === 0) return [];

	const commits = await prisma.commit.findMany({
		where: { branchId: { in: branches.map(({ id }) => id) } },
		orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
		select: {
			id: true,
			branchId: true,
			hash: true,
			message: true,
			authorId: true,
			authorName: true,
			firstParentId: true,
			secondParentId: true,
			createdAt: true,
			branch: { select: { name: true } },
		},
	});

	return commits.map((commit) => ({
		id: commit.id,
		hash: commit.hash,
		message: commit.message,
		authorId: commit.authorId,
		authorName: commit.authorName,
		firstParentId: commit.firstParentId,
		secondParentId: commit.secondParentId,
		createdAt: commit.createdAt,
		branchName: commit.branch.name,
	}));
}

export async function getCommit(prisma, ownerId, documentId, commitId) {
	await getOwnedDocument(prisma, ownerId, documentId);
	const commit = await prisma.commit.findFirst({
		where: {
			id: commitId,
			branch: { is: { documentId } },
		},
		include: { branch: { select: { name: true } } },
	});
	if (!commit) throw commitNotFoundError();

	const { branch, ...snapshot } = commit;
	return { ...snapshot, branchName: branch.name };
}

export async function compareCommits(prisma, ownerId, documentId, fromCommitId, toCommitId) {
	if (!isUuid(fromCommitId) || !isUuid(toCommitId)) {
		throw validationError('fromCommitId and toCommitId must be valid UUIDs.');
	}
	await getOwnedDocument(prisma, ownerId, documentId);

	const [fromCommit, toCommit] = await Promise.all([
		findDocumentCommit(prisma, documentId, fromCommitId),
		findDocumentCommit(prisma, documentId, toCommitId),
	]);
	if (!fromCommit || !toCommit) throw commitNotFoundError();

	return {
		from: commitMetadata(fromCommit),
		to: commitMetadata(toCommit),
		...createLineDiff(fromCommit.content, toCommit.content),
	};
}

export async function compareBranchDraft(prisma, ownerId, documentId, branchNameInput) {
	const branchName = validateBranchName(branchNameInput);
	await getOwnedDocument(prisma, ownerId, documentId);
	const branch = await prisma.branch.findFirst({
		where: { documentId, name: branchName, archivedAt: null },
	});
	if (!branch) throw branchNotFoundError(branchName);

	const headCommit = branch.headCommitId
		? await findDocumentCommit(prisma, documentId, branch.headCommitId)
		: null;
	if (branch.headCommitId && !headCommit) throw commitNotFoundError();

	const fromContent = headCommit ? headCommit.content : '';
	return {
		from: headCommit
			? commitMetadata(headCommit)
			: {
				id: null,
				hash: '',
				message: 'Empty branch',
				authorName: '',
				createdAt: branch.createdAt,
				branchName: branch.name,
			},
		to: {
			id: null,
			hash: '',
			message: 'Current saved draft',
			authorName: '',
			createdAt: branch.updatedAt,
			branchName: branch.name,
			isDraft: true,
		},
		...createLineDiff(fromContent, branch.draftContent),
	};
}

export function createLineDiff(fromContent, toContent) {
	const changes = diffLines(fromContent, toContent);
	const parts = changes.map((change) => ({
		value: change.value,
		added: Boolean(change.added),
		removed: Boolean(change.removed),
		count: change.count,
	}));
	const rows = buildDiffRows(parts);
	return {
		parts,
		rows,
		addedLines: parts.reduce((total, part) => total + (part.added ? part.count : 0), 0),
		removedLines: parts.reduce((total, part) => total + (part.removed ? part.count : 0), 0),
	};
}

function splitPartLines(value) {
	const matches = value.match(/[^\n]*\n|[^\n]+$/g) ?? [];
	return matches.map((line) => line.replace(/\n$/, ''));
}

function buildWordTokens(leftText, rightText) {
	const changes = diffWordsWithSpace(leftText, rightText);
	const leftTokens = [];
	const rightTokens = [];
	for (const change of changes) {
		if (change.removed) {
			leftTokens.push({ value: change.value, kind: 'removed' });
		} else if (change.added) {
			rightTokens.push({ value: change.value, kind: 'added' });
		} else {
			leftTokens.push({ value: change.value, kind: 'equal' });
			rightTokens.push({ value: change.value, kind: 'equal' });
		}
	}
	return { leftTokens, rightTokens };
}

function buildDiffRows(parts) {
	const rows = [];
	let oldLine = 1;
	let newLine = 1;
	let index = 0;

	while (index < parts.length) {
		const part = parts[index];
		if (!part.added && !part.removed) {
			for (const line of splitPartLines(part.value)) {
				rows.push({
					type: 'equal',
					oldLine,
					newLine,
					leftText: line,
					rightText: line,
				});
				oldLine += 1;
				newLine += 1;
			}
			index += 1;
			continue;
		}

		const removedLines = [];
		const addedLines = [];
		while (index < parts.length && (parts[index].removed || parts[index].added)) {
			const lines = splitPartLines(parts[index].value);
			if (parts[index].removed) removedLines.push(...lines);
			else addedLines.push(...lines);
			index += 1;
		}

		const pairedCount = Math.min(removedLines.length, addedLines.length);
		for (let i = 0; i < pairedCount; i += 1) {
			const leftText = removedLines[i];
			const rightText = addedLines[i];
			const { leftTokens, rightTokens } = buildWordTokens(leftText, rightText);
			rows.push({
				type: 'replace',
				oldLine,
				newLine,
				leftText,
				rightText,
				leftTokens,
				rightTokens,
			});
			oldLine += 1;
			newLine += 1;
		}
		for (let i = pairedCount; i < removedLines.length; i += 1) {
			rows.push({
				type: 'remove',
				oldLine,
				newLine: null,
				leftText: removedLines[i],
				rightText: null,
			});
			oldLine += 1;
		}
		for (let i = pairedCount; i < addedLines.length; i += 1) {
			rows.push({
				type: 'add',
				oldLine: null,
				newLine,
				leftText: null,
				rightText: addedLines[i],
			});
			newLine += 1;
		}
	}

	return rows;
}

export async function restoreCommit(prisma, ownerId, authorName, documentId, commitId, input) {
	const body = requireObjectBody(input);
	const allowedFields = ['expectedUpdatedAt', 'branchName', 'message'];
	validateAllowedFields(body, allowedFields);
	const expectedUpdatedAt = parseExpectedUpdatedAt(body.expectedUpdatedAt);
	const branchName = validateBranchName(body.branchName);
	const message = body.message === undefined
		? null
		: validateCommitMessage(body.message);

	return prisma.$transaction(async (transaction) => {
		const document = await getOwnedDocument(transaction, ownerId, documentId);
		const branch = await transaction.branch.findFirst({
			where: { documentId, name: branchName, archivedAt: null },
		});
		if (!branch) throw branchNotFoundError(branchName);

		const sourceCommit = await transaction.commit.findFirst({
			where: { id: commitId, branch: { is: { documentId } } },
		});
		if (!sourceCommit) throw commitNotFoundError();

		if (branch.updatedAt.getTime() !== expectedUpdatedAt.getTime()) {
			throw versionConflictError(branchDraftResponse(document, branch));
		}
		const headCommit = branch.headCommitId
			? await transaction.commit.findFirst({
				where: { id: branch.headCommitId, branch: { is: { documentId } } },
				select: { id: true, content: true, hash: true },
			})
			: null;
		const headContent = headCommit ? headCommit.content : '';
		if (branch.draftContent !== headContent) {
			throw restoreDirtyDraftError(branch.name, branch.headCommitId);
		}

		const draftUpdates = await transaction.branch.updateManyAndReturn({
			where: { id: branch.id, updatedAt: expectedUpdatedAt },
			data: {
				draftContent: sourceCommit.content,
				updatedAt: new Date(Math.max(Date.now(), expectedUpdatedAt.getTime() + 1)),
			},
		});
		if (draftUpdates.length !== 1) {
			const latestBranch = await transaction.branch.findFirst({ where: { id: branch.id } });
			if (!latestBranch) throw branchNotFoundError(branchName);
			throw versionConflictError(branchDraftResponse(document, latestBranch));
		}

		const restoredBranch = draftUpdates[0];
		const commit = await transaction.commit.create({
			data: {
				branchId: branch.id,
				content: restoredBranch.draftContent,
				hash: createHash('sha256').update(restoredBranch.draftContent, 'utf8').digest('hex'),
				message: message ?? `Restore ${sourceCommit.hash.slice(0, 12)}`,
				authorId: ownerId,
				authorName,
				firstParentId: branch.headCommitId,
				secondParentId: null,
			},
		});

		const headUpdate = await transaction.branch.updateMany({
			where: { id: branch.id, headCommitId: branch.headCommitId },
			data: { headCommitId: commit.id, updatedAt: restoredBranch.updatedAt },
		});
		if (headUpdate.count !== 1) {
			const latestBranch = await transaction.branch.findFirst({
				where: { documentId, name: branchName, archivedAt: null },
			});
			if (!latestBranch) throw branchNotFoundError(branchName);
			throw branchHeadConflictError(latestBranch);
		}

		let latestDocument = document;
		if (branch.name === 'main') {
			const updatedDocuments = await transaction.document.updateManyAndReturn({
				where: { id: document.id, updatedAt: document.updatedAt },
				data: {
					draftContent: restoredBranch.draftContent,
					updatedAt: new Date(Math.max(Date.now(), document.updatedAt.getTime() + 1)),
				},
			});
			if (updatedDocuments.length !== 1) {
				const currentDocument = await getOwnedDocument(transaction, ownerId, documentId);
				throw versionConflictError({
					id: currentDocument.id,
					projectId: currentDocument.projectId,
					name: currentDocument.name,
					content: currentDocument.draftContent,
					updatedAt: currentDocument.updatedAt,
				});
			}
			latestDocument = updatedDocuments[0];
		}

		return {
			commit,
			document: branchDraftResponse(latestDocument, restoredBranch),
			branch: { ...restoredBranch, headCommitId: commit.id },
			restoredFrom: sourceCommit.id,
		};
	});
}

async function getOwnedDocument(prisma, ownerId, documentId) {
	const document = await prisma.document.findFirst({
		where: { id: documentId, project: { is: { ownerId, trashedAt: null } } },
	});
	if (!document) throw notFoundError('Document');
	return document;
}

function findDocumentCommit(prisma, documentId, commitId) {
	return prisma.commit.findFirst({
		where: { id: commitId, branch: { is: { documentId } } },
		include: { branch: { select: { name: true } } },
	});
}

function commitMetadata(commit) {
	return {
		id: commit.id,
		hash: commit.hash,
		message: commit.message,
		authorName: commit.authorName,
		createdAt: commit.createdAt,
		branchName: commit.branch.name,
	};
}

function isUuid(value) {
	return typeof value === 'string'
		&& /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function validateBranchName(value) {
	const name = value === undefined ? 'main' : value;
	if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) {
		throw validationError('Branch name must be 1-100 characters.');
	}
	return name.trim();
}

function validateCommitMessage(value) {
	if (typeof value !== 'string' || !value.trim() || value.trim().length > 500) {
		throw validationError('Commit message must be 1-500 characters.');
	}
	return value.trim();
}

function branchDraftResponse(document, branch) {
	return {
		id: document.id,
		projectId: document.projectId,
		name: document.name,
		content: branch.draftContent,
		branchName: branch.name,
		updatedAt: branch.updatedAt,
		documentUpdatedAt: document.updatedAt,
		headCommitId: branch.headCommitId,
	};
}
