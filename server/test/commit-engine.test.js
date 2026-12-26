import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createCommit } from '../src/services/commits.js';

const userId = 'user-1';
const documentId = 'document-1';
const branchId = 'branch-1';
const initialCommitId = 'commit-initial';

test('creates an immutable full-content snapshot and advances its branch head atomically', async () => {
	const prisma = createTransactionalPrisma();
	const expectedUpdatedAt = prisma.state.document.updatedAt.toISOString();

	const result = await createCommit(
		prisma.client,
		userId,
		'Author',
		documentId,
		{ message: '  Save draft  ', expectedUpdatedAt },
	);

	assert.equal(result.commit.content, 'draft body');
	assert.equal(
		result.commit.hash,
		createHash('sha256').update('draft body', 'utf8').digest('hex'),
	);
	assert.equal(result.commit.message, 'Save draft');
	assert.equal(result.commit.authorId, userId);
	assert.equal(result.commit.authorName, 'Author');
	assert.equal(result.commit.firstParentId, initialCommitId);
	assert.equal(result.commit.secondParentId, null);
	assert.equal(result.branch.headCommitId, result.commit.id);
	assert.equal(prisma.state.branch.headCommitId, result.commit.id);
	assert.equal(prisma.state.commits.length, 2);
	assert.notEqual(result.document.updatedAt.toISOString(), expectedUpdatedAt);
});

test('rejects a stale draft without creating a commit or moving the branch head', async () => {
	const prisma = createTransactionalPrisma();
	const staleVersion = new Date(prisma.state.document.updatedAt.getTime() - 1000).toISOString();

	await assert.rejects(
		createCommit(
			prisma.client,
			userId,
			'Author',
			documentId,
			{ message: 'Stale commit', expectedUpdatedAt: staleVersion },
		),
		(error) => error.code === 'VERSION_CONFLICT'
			&& error.details.latestDocument.content === 'draft body',
	);

	assert.equal(prisma.state.commits.length, 1);
	assert.equal(prisma.state.branch.headCommitId, initialCommitId);
});

test('links later commits to the previous branch head as first parent', async () => {
	const prisma = createTransactionalPrisma();
	const first = await createCommit(
		prisma.client,
		userId,
		'Author',
		documentId,
		{ message: 'First', expectedUpdatedAt: prisma.state.document.updatedAt.toISOString() },
	);
	const second = await createCommit(
		prisma.client,
		userId,
		'Author',
		documentId,
		{ message: 'Second', expectedUpdatedAt: first.document.updatedAt.toISOString() },
	);

	assert.equal(second.commit.firstParentId, first.commit.id);
	assert.equal(prisma.state.branch.headCommitId, second.commit.id);
});

test('rolls back the snapshot and document version if branch head compare-and-swap fails', async () => {
	const prisma = createTransactionalPrisma({ rejectHeadUpdate: true });

	await assert.rejects(
		createCommit(
			prisma.client,
			userId,
			'Author',
			documentId,
			{ message: 'Concurrent commit', expectedUpdatedAt: prisma.state.document.updatedAt.toISOString() },
		),
		(error) => error.code === 'BRANCH_HEAD_CONFLICT',
	);

	assert.equal(prisma.state.commits.length, 1);
	assert.equal(prisma.state.branch.headCommitId, initialCommitId);
	assert.equal(prisma.state.document.updatedAt.toISOString(), '2026-01-01T00:00:00.000Z');
});

test('rejects invalid commit messages and missing expected versions', async () => {
	const prisma = createTransactionalPrisma();
	const expectedUpdatedAt = prisma.state.document.updatedAt.toISOString();

	await assert.rejects(
		createCommit(prisma.client, userId, 'Author', documentId, {
			message: '   ',
			expectedUpdatedAt,
		}),
		(error) => error.code === 'VALIDATION_ERROR',
	);
	await assert.rejects(
		createCommit(prisma.client, userId, 'Author', documentId, { message: 'Missing version' }),
		(error) => error.code === 'VERSION_REQUIRED',
	);
	assert.equal(prisma.state.commits.length, 1);
});

function createTransactionalPrisma({ rejectHeadUpdate = false } = {}) {
	const initialUpdatedAt = new Date('2026-01-01T00:00:00.000Z');
	const state = {
		document: {
			id: documentId,
			projectId: 'project-1',
			draftContent: 'draft body',
			updatedAt: initialUpdatedAt,
			ownerId: userId,
		},
		branch: {
			id: branchId,
			documentId,
			name: 'main',
			headCommitId: initialCommitId,
		},
		commits: [{
			id: initialCommitId,
			branchId,
			content: '',
			hash: createHash('sha256').update('', 'utf8').digest('hex'),
			message: 'Initial commit',
			authorId: userId,
			authorName: 'Author',
		}],
	};

	const transaction = {
		document: {
			async findFirst({ where }) {
				if (state.document.id !== where.id || state.document.ownerId !== where.project.is.ownerId) {
					return null;
				}
				return { ...state.document };
			},
			async updateManyAndReturn({ where, data }) {
				if (state.document.id !== where.id
					|| state.document.updatedAt.getTime() !== where.updatedAt.getTime()) return [];
				Object.assign(state.document, data);
				return [{ ...state.document }];
			},
		},
		branch: {
			async findFirst({ where }) {
				return state.branch.documentId === where.documentId && state.branch.name === where.name
					? { ...state.branch }
					: null;
			},
			async updateMany({ where, data }) {
				if (rejectHeadUpdate) return { count: 0 };
				if (state.branch.id !== where.id || state.branch.headCommitId !== where.headCommitId) {
					return { count: 0 };
				}
				Object.assign(state.branch, data);
				return { count: 1 };
			},
		},
		commit: {
			async create({ data }) {
				const commit = { id: `commit-${state.commits.length}`, ...data };
				state.commits.push(commit);
				return commit;
			},
		},
	};

	const client = {
		...transaction,
		async $transaction(callback) {
			const previousDocument = { ...state.document };
			const previousBranch = { ...state.branch };
			const previousCommitCount = state.commits.length;
			try {
				return await callback(transaction);
			} catch (error) {
				Object.assign(state.document, previousDocument);
				Object.assign(state.branch, previousBranch);
				state.commits.length = previousCommitCount;
				throw error;
			}
		},
	};

	return { client, state };
}
