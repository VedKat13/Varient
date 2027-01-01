import {
	branchInUseError,
	branchNotFoundError,
	commitNotFoundError,
	nameTakenError,
	notFoundError,
	validationError,
	versionConflictError,
} from '../lib/httpError.js';
import {
	parseExpectedUpdatedAt,
	requireObjectBody,
	validateAllowedFields,
} from '../lib/requestValidation.js';
import { readContent, storeContent } from './contentStore.js';

export async function listBranches(prisma, ownerId, documentId) {
	return readBranches(prisma, ownerId, documentId, null);
}

export async function listArchivedBranches(prisma, ownerId, documentId) {
	return readBranches(prisma, ownerId, documentId, { not: null });
}

async function readBranches(prisma, ownerId, documentId, archivedAt) {
	await getOwnedDocument(prisma, ownerId, documentId);
	const branches = await prisma.branch.findMany({
		where: { documentId, archivedAt },
		orderBy: { createdAt: 'asc' },
		include: {
			headCommit: {
				select: {
					id: true,
					hash: true,
					message: true,
					authorName: true,
					createdAt: true,
					branch: { select: { name: true } },
				},
			},
			createdFromCommit: {
				select: {
					id: true,
					hash: true,
					message: true,
					branch: { select: { name: true } },
				},
			},
			createdFromBranch: {
				select: { id: true, name: true },
			},
		},
	});

	return branches.map(({ draftContentHash, ...branch }) => ({
		...branch,
		hasUncommittedChanges: hasUncommittedDraft(draftContentHash, branch.headCommit?.hash),
	}));
}

export async function archiveBranch(prisma, ownerId, documentId, branchName) {
	await getOwnedDocument(prisma, ownerId, documentId);
	const branch = await prisma.branch.findFirst({ where: { documentId, name: branchName, archivedAt: null } });
	if (!branch) throw branchNotFoundError(branchName);
	if (branch.name === 'main') throw validationError('The main branch cannot be archived.');
	return prisma.branch.update({ where: { id: branch.id }, data: { archivedAt: new Date() } });
}

export async function restoreArchivedBranch(prisma, ownerId, documentId, branchName) {
	await getOwnedDocument(prisma, ownerId, documentId);
	const branch = await prisma.branch.findFirst({
		where: { documentId, name: branchName, archivedAt: { not: null } },
	});
	if (!branch) throw branchNotFoundError(branchName);
	return prisma.branch.update({ where: { id: branch.id }, data: { archivedAt: null } });
}

export async function getBranchDraft(prisma, ownerId, documentId, branchName) {
	const document = await getOwnedDocument(prisma, ownerId, documentId);
	const branch = await prisma.branch.findFirst({
		where: { documentId, name: branchName, archivedAt: null },
		include: { headCommit: { select: { hash: true } } },
	});
	if (!branch) throw branchNotFoundError(branchName);
	return branchDraftResponse(document, branch, ownerId);
}

export async function createBranch(prisma, ownerId, documentId, input) {
	const body = requireObjectBody(input);
	validateAllowedFields(body, ['name', 'fromCommitId', 'fromBranchName']);
	const name = validateBranchName(body.name);
	if (typeof body.fromCommitId !== 'string' || !isUuid(body.fromCommitId)) {
		throw validationError('fromCommitId must be a valid commit UUID.');
	}
	const sourceBranchName = body.fromBranchName === undefined
		? undefined
		: validateBranchName(body.fromBranchName, { allowMain: true });

	try {
		return await prisma.$transaction(async (transaction) => {
			await getOwnedDocument(transaction, ownerId, documentId);
			const sourceBranch = sourceBranchName
				? await transaction.branch.findFirst({
					where: { documentId, name: sourceBranchName, archivedAt: null },
					select: { id: true, headCommitId: true },
				})
				: null;
			if (sourceBranchName && !sourceBranch) throw branchNotFoundError(sourceBranchName);
			const sourceCommit = await transaction.commit.findFirst({
				where: {
					id: body.fromCommitId,
					branch: { is: { documentId } },
				},
				include: { branch: { select: { id: true, name: true } } },
			});
			if (!sourceCommit) throw commitNotFoundError();
			if (sourceBranch && !await isCommitReachableFromBranch(transaction, documentId, sourceBranch, sourceCommit.id)) {
				throw commitNotFoundError();
			}

			return await transaction.branch.create({
				data: {
					documentId,
					name,
					draftContentHash: sourceCommit.contentHash.trim(),
					headCommitId: sourceCommit.id,
					createdFromCommitId: sourceCommit.id,
					createdFromBranchId: sourceBranch?.id ?? sourceCommit.branch.id,
				},
				include: {
					headCommit: {
						select: {
							id: true,
							hash: true,
							message: true,
							authorName: true,
							createdAt: true,
							branch: { select: { name: true } },
						},
					},
					createdFromCommit: {
						select: {
							id: true,
							hash: true,
							message: true,
							branch: { select: { name: true } },
						},
					},
					createdFromBranch: { select: { id: true, name: true } },
				},
			});
		});
	} catch (error) {
		if (error?.code === 'P2002') throw nameTakenError('branch');
		throw error;
	}
}

export async function updateBranchDraft(prisma, ownerId, documentId, branchName, input) {
	const body = requireObjectBody(input);
	validateAllowedFields(body, ['content', 'expectedUpdatedAt']);
	if (typeof body.content !== 'string') {
		throw validationError('Branch draft content must be a string.');
	}
	const expectedUpdatedAt = parseExpectedUpdatedAt(body.expectedUpdatedAt);
	await getOwnedDocument(prisma, ownerId, documentId);
	const draftContentHash = await storeContent(ownerId, body.content);

	return prisma.$transaction(async (transaction) => {
		const document = await getOwnedDocument(transaction, ownerId, documentId);
		const branch = await transaction.branch.findFirst({ where: { documentId, name: branchName, archivedAt: null } });
		if (!branch) throw branchNotFoundError(branchName);

		const updatedBranches = await transaction.branch.updateManyAndReturn({
			where: { id: branch.id, updatedAt: expectedUpdatedAt },
			data: {
				draftContentHash,
				updatedAt: new Date(Math.max(Date.now(), expectedUpdatedAt.getTime() + 1)),
			},
		});
		if (updatedBranches.length !== 1) {
			const latestBranch = await transaction.branch.findFirst({ where: { id: branch.id } });
			if (!latestBranch) throw branchNotFoundError(branchName);
			throw versionConflictError(await branchDraftResponse(document, latestBranch, ownerId));
		}

		let latestDocument = document;
		if (branch.name === 'main') {
			const updatedDocuments = await transaction.document.updateManyAndReturn({
				where: { id: document.id, updatedAt: document.updatedAt },
				data: {
					draftContentHash,
					updatedAt: new Date(Math.max(Date.now(), document.updatedAt.getTime() + 1)),
				},
			});
			if (updatedDocuments.length !== 1) {
				const latest = await getOwnedDocument(transaction, ownerId, documentId);
				throw versionConflictError({
					id: latest.id,
					projectId: latest.projectId,
					name: latest.name,
					content: await readContent(ownerId, latest.draftContentHash.trim()),
					updatedAt: latest.updatedAt,
				});
			}
			latestDocument = updatedDocuments[0];
		}
		const headCommit = updatedBranches[0].headCommitId
			? await transaction.commit.findFirst({
				where: { id: updatedBranches[0].headCommitId, branch: { is: { documentId } } },
				select: { hash: true },
			})
			: null;
		return branchDraftResponse(latestDocument, { ...updatedBranches[0], headCommit }, ownerId);
	});
}

export async function renameBranch(prisma, ownerId, documentId, branchName, input) {
	const body = requireObjectBody(input);
	validateAllowedFields(body, ['name']);
	const name = validateBranchName(body.name, { allowMain: true });
	if (name.toLowerCase() === 'main') throw validationError('The main branch cannot be renamed.');

	const document = await getOwnedDocument(prisma, ownerId, documentId);
	const branch = await prisma.branch.findFirst({ where: { documentId, name: branchName, archivedAt: null } });
	if (!branch) throw branchNotFoundError(branchName);
	if (branch.name === 'main') throw validationError('The main branch cannot be renamed.');

	try {
		return await prisma.branch.update({
			where: { id: branch.id },
			data: { name },
		});
	} catch (error) {
		if (error?.code === 'P2002') throw nameTakenError('branch');
		throw error;
	}
}

export async function deleteBranch(prisma, ownerId, documentId, branchName) {
	return prisma.$transaction(async (transaction) => {
		await getOwnedDocument(transaction, ownerId, documentId);
		const branch = await transaction.branch.findFirst({ where: { documentId, name: branchName, archivedAt: null } });
		if (!branch) throw branchNotFoundError(branchName);
		if (branch.name === 'main') throw validationError('The main branch cannot be deleted.');

		const branches = await transaction.branch.findMany({
			where: { documentId },
			select: { id: true, headCommitId: true, createdFromBranchId: true },
		});
		if (branches.some((entry) => entry.id !== branch.id && entry.createdFromBranchId === branch.id)) {
			throw branchInUseError();
		}

		const commits = await transaction.commit.findMany({
			where: { branchId: { in: branches.map(({ id }) => id) } },
			select: { id: true, branchId: true, firstParentId: true, secondParentId: true },
		});
		const branchCommitIds = new Set(commits
			.filter((commit) => commit.branchId === branch.id)
			.map((commit) => commit.id));
		const referencedByOtherHistory = commits.some((commit) =>
			commit.branchId !== branch.id
			&& (branchCommitIds.has(commit.firstParentId) || branchCommitIds.has(commit.secondParentId)));
		const usedAsOtherHead = branches.some((entry) =>
			entry.id !== branch.id && branchCommitIds.has(entry.headCommitId));
		if (referencedByOtherHistory || usedAsOtherHead) throw branchInUseError();

		try {
			await transaction.branch.delete({ where: { id: branch.id } });
		} catch (error) {
			if (error?.code === 'P2003' || error?.code === 'P2014') throw branchInUseError();
			throw error;
		}
	});
}

async function isCommitReachableFromBranch(prisma, documentId, branch, targetCommitId) {
	const branches = await prisma.branch.findMany({
		where: { documentId },
		select: { id: true },
	});
	const commits = await prisma.commit.findMany({
		where: { branchId: { in: branches.map(({ id }) => id) } },
		select: { id: true, firstParentId: true, secondParentId: true },
	});
	const commitsById = new Map(commits.map((commit) => [commit.id, commit]));
	const pending = [branch.headCommitId];
	const visited = new Set();
	while (pending.length) {
		const id = pending.pop();
		if (!id || visited.has(id)) continue;
		if (id === targetCommitId) return true;
		visited.add(id);
		const commit = commitsById.get(id);
		if (commit) pending.push(commit.firstParentId, commit.secondParentId);
	}
	return false;
}

async function getOwnedDocument(prisma, ownerId, documentId) {
	const document = await prisma.document.findFirst({
		where: { id: documentId, project: { is: { ownerId, trashedAt: null } } },
	});
	if (!document) throw notFoundError('Document');
	return document;
}

async function branchDraftResponse(document, branch, ownerId) {
	return {
		id: document.id,
		projectId: document.projectId,
		name: document.name,
		content: await readContent(ownerId, branch.draftContentHash.trim()),
		branchName: branch.name,
		updatedAt: branch.updatedAt,
		documentUpdatedAt: document.updatedAt,
		headCommitId: branch.headCommitId,
		...(branch.headCommit !== undefined
			? { hasUncommittedChanges: hasUncommittedDraft(branch.draftContentHash, branch.headCommit?.hash) }
			: {}),
	};
}

function hasUncommittedDraft(draftContentHash, headHash) {
	if (!headHash) return draftContentHash?.trim() !== 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
	return draftContentHash?.trim() !== headHash.trim();
}

function validateBranchName(value, { allowMain = false } = {}) {
	if (typeof value !== 'string' || !value.trim() || value.trim().length > 100) {
		throw validationError('Branch name must be 1-100 characters.');
	}
	const name = value.trim();
	if (!allowMain && name.toLowerCase() === 'main') {
		throw validationError('The main branch already exists.');
	}
	return name;
}

function isUuid(value) {
	return typeof value === 'string'
		&& /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
