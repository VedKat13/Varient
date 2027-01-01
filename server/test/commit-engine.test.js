import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after } from 'node:test';
import test from 'node:test';
import { createCommit, createLineDiff } from '../src/services/commits.js';
import { setContentStorageAdapter } from '../src/services/contentStore.js';
import { createMemoryContentStorage } from './helpers/contentStorage.js';

const userId = 'user-1';
const documentId = 'document-1';
const branchId = 'branch-1';
const initialCommitId = 'commit-initial';
const contentStorage = createMemoryContentStorage();
setContentStorageAdapter(contentStorage.adapter);

after(() => setContentStorageAdapter(null));

test('creates an immutable full-content snapshot and advances its branch head atomically', async () => {
	const prisma = createTransactionalPrisma();
	const expectedUpdatedAt = prisma.state.branch.updatedAt.toISOString();

	const result = await createCommit(
		prisma.client,
		userId,
		'Author',
		documentId,
		{ message: '  Save draft  ', expectedUpdatedAt },
	);

	assert.equal(result.commit.contentHash, contentStorage.store(userId, 'draft body'));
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
	assert.equal(result.branch.updatedAt.toISOString(), prisma.state.branch.updatedAt.toISOString());
	assert.equal(prisma.state.commits.length, 2);
	assert.notEqual(result.document.updatedAt.toISOString(), expectedUpdatedAt);
});

test('rejects a stale draft without creating a commit or moving the branch head', async () => {
	const prisma = createTransactionalPrisma();
	const staleVersion = new Date(prisma.state.branch.updatedAt.getTime() - 1000).toISOString();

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
		{ message: 'First', expectedUpdatedAt: prisma.state.branch.updatedAt.toISOString() },
	);
	prisma.state.branch.draftContentHash = contentStorage.store(userId, 'updated draft body');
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

test('rejects commits whose draft content matches the branch head commit', async () => {
	const prisma = createTransactionalPrisma();
	const initialUpdatedAt = prisma.state.branch.updatedAt.toISOString();
	const first = await createCommit(
		prisma.client,
		userId,
		'Author',
		documentId,
		{ message: 'First', expectedUpdatedAt: initialUpdatedAt },
	);

	await assert.rejects(
		createCommit(
			prisma.client,
			userId,
			'Author',
			documentId,
			{ message: 'Duplicate', expectedUpdatedAt: first.document.updatedAt.toISOString() },
		),
		(error) => error.code === 'EMPTY_COMMIT' && error.status === 409,
	);
	assert.equal(prisma.state.commits.length, 2);
	assert.equal(prisma.state.branch.headCommitId, first.commit.id);
	assert.equal(prisma.state.branch.updatedAt.toISOString(), first.document.updatedAt.toISOString());
});

test('rolls back the snapshot and branch version if head compare-and-swap fails', async () => {
	const prisma = createTransactionalPrisma({ rejectHeadUpdate: true });

	await assert.rejects(
		createCommit(
			prisma.client,
			userId,
			'Author',
			documentId,
			{ message: 'Concurrent commit', expectedUpdatedAt: prisma.state.branch.updatedAt.toISOString() },
		),
		(error) => error.code === 'BRANCH_HEAD_CONFLICT',
	);

	assert.equal(prisma.state.commits.length, 1);
	assert.equal(prisma.state.branch.headCommitId, initialCommitId);
	assert.equal(prisma.state.branch.updatedAt.toISOString(), '2026-01-01T00:00:00.000Z');
});

test('rejects invalid commit messages and missing expected versions', async () => {
	const prisma = createTransactionalPrisma();
	const expectedUpdatedAt = prisma.state.branch.updatedAt.toISOString();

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

test('committing one branch leaves another branch draft and head unchanged', async () => {
	const prisma = createTransactionalPrisma();
	const feature = {
		id: 'branch-feature',
		documentId,
		name: 'feature',
		draftContentHash: contentStorage.store(userId, 'feature draft'),
		updatedAt: new Date('2026-01-02T00:00:00.000Z'),
		headCommitId: 'feature-start',
	};
	prisma.state.branches.push(feature);

	const result = await createCommit(
		prisma.client,
		userId,
		'Author',
		documentId,
		{
			message: 'Feature commit',
			expectedUpdatedAt: feature.updatedAt.toISOString(),
			branchName: 'feature',
		},
	);

	assert.equal(result.commit.contentHash, contentStorage.store(userId, 'feature draft'));
	assert.equal(result.commit.firstParentId, 'feature-start');
	assert.equal(feature.headCommitId, result.commit.id);
	assert.equal(prisma.state.branch.headCommitId, initialCommitId);
	assert.equal(prisma.state.branch.draftContentHash, contentStorage.store(userId, 'draft body'));
});

test('line diff handles identical and empty snapshots', () => {
	assert.deepEqual(createLineDiff('same\n', 'same\n'), {
		parts: [{ value: 'same\n', added: false, removed: false, count: 1 }],
		rows: [{ type: 'equal', oldLine: 1, newLine: 1, leftText: 'same', rightText: 'same' }],
		addedLines: 0,
		removedLines: 0,
	});
	assert.deepEqual(createLineDiff('', ''), {
		parts: [],
		rows: [],
		addedLines: 0,
		removedLines: 0,
	});
});

test('line diff produces word-level tokens inside paired replacement lines', () => {
	const diff = createLineDiff(
		'The study looks at how writers revise.\nSecond line.\n',
		'The study looks at how authors revise.\nSecond line.\n',
	);
	assert.equal(diff.rows.length, 2);
	assert.equal(diff.rows[0].type, 'replace');
	assert.equal(diff.rows[0].oldLine, 1);
	assert.equal(diff.rows[0].newLine, 1);
	assert.deepEqual(
		diff.rows[0].leftTokens.filter((t) => t.kind === 'removed'),
		[{ value: 'writers', kind: 'removed' }],
	);
	assert.deepEqual(
		diff.rows[0].rightTokens.filter((t) => t.kind === 'added'),
		[{ value: 'authors', kind: 'added' }],
	);
	assert.equal(diff.rows[1].type, 'equal');
	assert.equal(diff.rows[1].oldLine, 2);
	assert.equal(diff.rows[1].newLine, 2);
});

test('line diff pairs uneven replacement blocks cleanly', () => {
	const diff = createLineDiff('a\nold1\n', 'a\nnew1\nnew2\n');
	assert.deepEqual(diff.rows.map((r) => r.type), ['equal', 'replace', 'add']);
	assert.equal(diff.rows[2].oldLine, null);
	assert.equal(diff.rows[2].newLine, 3);
	assert.equal(diff.rows[2].rightText, 'new2');
});

test('line diff reports insertions and deletions', () => {
	const inserted = createLineDiff('first\nlast\n', 'first\nmiddle\nlast\n');
	assert.equal(inserted.addedLines, 1);
	assert.equal(inserted.removedLines, 0);
	assert.deepEqual(inserted.rows.map((row) => row.type), ['equal', 'add', 'equal']);
	assert.equal(inserted.rows[1].oldLine, null);
	assert.equal(inserted.rows[1].newLine, 2);
	assert.deepEqual(inserted.parts.filter(({ added }) => added).map(({ value }) => value), ['middle\n']);

	const deleted = createLineDiff('first\nmiddle\nlast\n', 'first\nlast\n');
	assert.equal(deleted.addedLines, 0);
	assert.equal(deleted.removedLines, 1);
	assert.deepEqual(deleted.rows.map((row) => row.type), ['equal', 'remove', 'equal']);
	assert.equal(deleted.rows[1].oldLine, 2);
	assert.equal(deleted.rows[1].newLine, null);
	assert.deepEqual(deleted.parts.filter(({ removed }) => removed).map(({ value }) => value), ['middle\n']);
});

test('line diff represents overlapping changes as deletions and additions', () => {
	const diff = createLineDiff('one\nold value\nthree\n', 'one\nnew value\nthree\n');
	assert.equal(diff.addedLines, 1);
	assert.equal(diff.removedLines, 1);
	assert.deepEqual(
		diff.parts.filter(({ added, removed }) => added || removed)
			.map(({ value, added, removed }) => ({ value, added, removed })),
		[
			{ value: 'old value\n', added: false, removed: true },
			{ value: 'new value\n', added: true, removed: false },
		],
	);
});

function createTransactionalPrisma({ rejectHeadUpdate = false } = {}) {
	const initialUpdatedAt = new Date('2026-01-01T00:00:00.000Z');
	const draftContentHash = contentStorage.store(userId, 'draft body');
	const emptyContentHash = contentStorage.store(userId, '');
	const state = {
		document: {
			id: documentId,
			projectId: 'project-1',
			draftContentHash,
			updatedAt: initialUpdatedAt,
			ownerId: userId,
		},
		branch: {
			id: branchId,
			documentId,
			name: 'main',
			draftContentHash,
			updatedAt: initialUpdatedAt,
			headCommitId: initialCommitId,
		},
		branches: [],
		commits: [{
			id: initialCommitId,
			branchId,
			contentHash: emptyContentHash,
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
				return state.branches.concat(state.branch).find((branch) =>
					(!where.id || branch.id === where.id)
					&& (!where.documentId || branch.documentId === where.documentId)
					&& (!where.name || branch.name === where.name)) ?? null;
			},
			async updateManyAndReturn({ where, data }) {
				const branch = state.branches.concat(state.branch)
					.find((entry) => entry.id === where.id
						&& entry.updatedAt.getTime() === where.updatedAt.getTime());
				if (!branch) return [];
				Object.assign(branch, data);
				return [{ ...branch }];
			},
			async updateMany({ where, data }) {
				if (rejectHeadUpdate) return { count: 0 };
				const branch = state.branches.concat(state.branch)
					.find((entry) => entry.id === where.id && entry.headCommitId === where.headCommitId);
				if (!branch) return { count: 0 };
				Object.assign(branch, data);
				return { count: 1 };
			},
		},
		commit: {
			async findFirst({ where }) {
				return state.commits.find((commit) => commit.id === where.id) ?? null;
			},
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
			const previousBranches = state.branches.map((branch) => ({ ...branch }));
			const previousBranch = { ...state.branch };
			const previousCommitCount = state.commits.length;
			try {
				return await callback(transaction);
			} catch (error) {
				Object.assign(state.document, previousDocument);
				Object.assign(state.branch, previousBranch);
				state.branches.splice(0, state.branches.length, ...previousBranches);
				state.commits.length = previousCommitCount;
				throw error;
			}
		},
	};

	return { client, state };
}
