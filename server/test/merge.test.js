import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { completeMerge, previewMerge } from '../src/services/merges.js';
import { setContentStorageAdapter } from '../src/services/contentStore.js';
import { classifyHeads, findMergeBases } from '../src/vcs/mergeBase.js';
import { assembleMergeRegions, mergeText } from '../src/vcs/mergeText.js';
import { createMemoryContentStorage } from './helpers/contentStorage.js';

const userId = 'user-merge';
const documentId = 'document-merge';
const baseId = '10000000-0000-4000-8000-000000000001';
const targetHeadId = '10000000-0000-4000-8000-000000000002';
const sourceHeadId = '10000000-0000-4000-8000-000000000003';
const contentStorage = createMemoryContentStorage();
setContentStorageAdapter(contentStorage.adapter);

after(() => setContentStorageAdapter(null));

test('finds a deterministic best common ancestor in a commit DAG', () => {
	const graph = new Map([
		['base-a', { id: 'base-a', hash: 'b', firstParentId: null, secondParentId: null }],
		['base-b', { id: 'base-b', hash: 'a', firstParentId: null, secondParentId: null }],
		['left', { id: 'left', hash: 'c', firstParentId: 'base-a', secondParentId: 'base-b' }],
		['right', { id: 'right', hash: 'd', firstParentId: 'base-a', secondParentId: 'base-b' }],
	]);
	assert.deepEqual(findMergeBases(graph, 'left', 'right'), ['base-b', 'base-a']);
	assert.equal(classifyHeads(graph, 'left', 'right'), 'DIVERGED');
	assert.equal(classifyHeads(graph, 'left', 'base-a'), 'UP_TO_DATE');
	assert.equal(classifyHeads(graph, 'base-a', 'left'), 'FAST_FORWARD');
});

test('merges non-overlapping edits and preserves identical snapshots', () => {
	const base = 'one\ntwo\nthree\nfour';
	const ours = 'one\nTWO\nthree\nfour';
	const theirs = 'one\ntwo\nthree\nFOUR';
	assert.deepEqual(mergeText(base, base, base), {
		clean: true,
		tooLarge: false,
		regions: [{ type: 'stable', lines: ['one\n', 'two\n', 'three\n', 'four'] }],
		content: base,
	});
	assert.equal(mergeText(base, ours, theirs).content, 'one\nTWO\nthree\nFOUR');
	const adjacentEdits = mergeText('line one\nline two', 'feature one\nline two', 'line one\nmain two');
	assert.equal(adjacentEdits.clean, true);
	assert.equal(adjacentEdits.content, 'feature one\nmain two');
	assert.equal(mergeText('', '', '').content, '');
});

test('merges deletions away from other edits and conflicts on delete-versus-modify', () => {
	const base = 'a\nb\nc\nd';
	const nonOverlapping = mergeText(base, 'a\nc\nd', 'a\nb\nc\nD');
	assert.equal(nonOverlapping.clean, true);
	assert.equal(nonOverlapping.content, 'a\nc\nD');

	const deleteVersusModify = mergeText('a\nb\nc', 'a\nc', 'a\nB\nc');
	assert.equal(deleteVersusModify.clean, false);
	assert.equal(deleteVersusModify.regions.filter(({ type }) => type === 'conflict').length, 1);
	assert.equal(mergeText('text', '', 'text').content, '');
});

test('auto-merges insertions at distinct boundaries', () => {
	const result = mergeText(
		'one\nthree\nfive',
		'one\ntwo\nthree\nfive',
		'one\nthree\nfour\nfive',
	);
	assert.equal(result.clean, true);
	assert.equal(result.content, 'one\ntwo\nthree\nfour\nfive');
});

test('merges independent sentence edits on one paragraph and preserves whitespace exactly', () => {
	const base = 'First sentence.  Second sentence.\r\n\tKeep this spacing.  ';
	const ours = 'First sentence revised.  Second sentence.\r\n\tKeep this spacing.  ';
	const theirs = 'First sentence.  Second sentence revised.\r\n\tKeep this spacing.  ';
	const result = mergeText(base, ours, theirs);
	assert.equal(result.clean, true);
	assert.equal(
		result.content,
		'First sentence revised.  Second sentence revised.\r\n\tKeep this spacing.  ',
	);
});

test('keeps Markdown tables and fenced code blocks line-based', () => {
	const tableBase = '| A | B |\n| --- | --- |\n| old | same |';
	const tableMerge = mergeText(tableBase, '| A | B |\n| --- | --- |\n| ours | same |', '| A | B |\n| --- | --- |\n| theirs | same |');
	assert.equal(tableMerge.clean, false);
	assert.deepEqual(tableMerge.regions[1], {
		type: 'conflict', base: ['| old | same |'], ours: ['| ours | same |'], theirs: ['| theirs | same |'],
	});

	const codeBase = '```js\nconst value = 1;\n```';
	const codeMerge = mergeText(codeBase, '```js\nconst value = 2;\n```', '```js\nconst value = 3;\n```');
	assert.equal(codeMerge.clean, false);
	assert.deepEqual(codeMerge.regions[1], {
		type: 'conflict', base: ['const value = 1;\n'], ours: ['const value = 2;\n'], theirs: ['const value = 3;\n'],
	});
});

test('reports overlapping edits and supports explicit resolutions', () => {
	const result = mergeText('before\nold\nafter', 'before\nours\nafter', 'before\ntheirs\nafter');
	assert.equal(result.clean, false);
	assert.equal(result.regions.filter(({ type }) => type === 'conflict').length, 1);
	assert.deepEqual(result.regions[1], {
		type: 'conflict',
		base: ['old\n'],
		ours: ['ours\n'],
		theirs: ['theirs\n'],
	});
	assert.equal(assembleMergeRegions(result.regions, { 1: { type: 'BOTH' } }), 'before\nours\ntheirs\nafter');
	assert.equal(assembleMergeRegions(result.regions, { 1: { type: 'BASE' } }), 'before\nold\nafter');
	assert.equal(assembleMergeRegions(result.regions, { 1: { type: 'CUSTOM', text: '' } }), 'before\nafter');
	assert.equal(
		assembleMergeRegions(result.regions, { 1: { type: 'CUSTOM', text: 'resolved\ntext' } }),
		'before\nresolved\ntext\nafter',
	);
});

test('reports multiple conflict regions separately', () => {
	const result = mergeText(
		'a\nbase one\nb\nbase two\nc',
		'a\nours one\nb\nours two\nc',
		'a\ntheirs one\nb\ntheirs two\nc',
	);
	assert.equal(result.regions.filter(({ type }) => type === 'conflict').length, 2);
	assert.throws(() => assembleMergeRegions(result.regions, {}), /no resolution/);
});

test('uses an empty base for unrelated histories and reports competing insertions', () => {
	const result = mergeText('', 'first\n', 'second\n');
	assert.equal(result.clean, false);
	assert.equal(result.regions.filter(({ type }) => type === 'conflict').length, 1);
});

test('rejects documents beyond the supported content limit', () => {
	const result = mergeText('', 'x'.repeat(1_000_001), '');
	assert.equal(result.tooLarge, true);
	assert.equal(result.content, null);
});

test('reports accurate common base lines when both branches insert the same prefix or suffix', () => {
	const sharedPrefix = mergeText('B1', 'X\nO1', 'X\nT1');
	assert.equal(sharedPrefix.clean, false);
	assert.deepEqual(sharedPrefix.regions, [{
		type: 'conflict',
		base: ['B1'],
		ours: ['X\n', 'O1'],
		theirs: ['X\n', 'T1'],
	}]);
	assert.equal(assembleMergeRegions(sharedPrefix.regions, { 0: { type: 'BASE' } }), 'B1');

	const sharedSuffix = mergeText('B1\nB2', 'O1\nY', 'T1\nY');
	assert.equal(sharedSuffix.clean, false);
	assert.deepEqual(sharedSuffix.regions, [{
		type: 'conflict',
		base: ['B1\n', 'B2'],
		ours: ['O1\n', 'Y'],
		theirs: ['T1\n', 'Y'],
	}]);
	assert.equal(assembleMergeRegions(sharedSuffix.regions, { 0: { type: 'BASE' } }), 'B1\nB2');

	const matchingBaseEdges = mergeText('A\nB1\nC', 'A\nO1\nC', 'A\nT1\nC');
	assert.equal(matchingBaseEdges.clean, false);
	assert.deepEqual(matchingBaseEdges.regions, [
		{ type: 'stable', lines: ['A\n'] },
		{ type: 'conflict', base: ['B1\n'], ours: ['O1\n'], theirs: ['T1\n'] },
		{ type: 'stable', lines: ['C'] },
	]);
	assert.equal(assembleMergeRegions(matchingBaseEdges.regions, { 1: { type: 'BASE' } }), 'A\nB1\nC');
});

test('previews dirty source and target draft flags without hiding merge blockers', async () => {
	const prisma = createMergePrisma();
	let preview = await previewMerge(prisma.client, userId, documentId, {
		sourceBranchName: 'feature',
		targetBranchName: 'main',
	});
	assert.equal(preview.targetDirty, false);
	assert.equal(preview.sourceDirty, false);
	assert.equal(preview.target.dirty, false);
	assert.equal(preview.source.dirty, false);

	prisma.state.target.draftContentHash = contentStorage.store(userId, 'target uncommitted edit');
	prisma.state.source.draftContentHash = contentStorage.store(userId, 'source uncommitted edit');
	preview = await previewMerge(prisma.client, userId, documentId, {
		sourceBranchName: 'feature',
		targetBranchName: 'main',
	});
	assert.equal(preview.targetDirty, true);
	assert.equal(preview.sourceDirty, true);
	assert.equal(preview.target.dirty, true);
	assert.equal(preview.source.dirty, true);
});

test('previews and creates a two-parent merge commit without changing the source branch', async () => {
	const prisma = createMergePrisma();
	const preview = await previewMerge(prisma.client, userId, documentId, {
		sourceBranchName: 'feature',
		targetBranchName: 'main',
	});
	assert.equal(preview.status, 'DIVERGED');
	assert.equal(preview.clean, true);
	assert.equal(preview.content, 'one\nTWO\nthree\nFOUR');
	assert.deepEqual(preview.baseCommitIds, [baseId]);

	const sourceBefore = { ...prisma.state.source };
	const result = await completeMerge(
		prisma.client,
		userId,
		'Merge Author',
		documentId,
		{
			sourceBranchName: 'feature',
			targetBranchName: 'main',
			expectedSourceHeadId: sourceHeadId,
			expectedTargetHeadId: targetHeadId,
			expectedTargetUpdatedAt: prisma.state.target.updatedAt.toISOString(),
			message: 'Merge feature',
			content: preview.content,
		},
	);

	assert.equal(result.commit.firstParentId, targetHeadId);
	assert.equal(result.commit.secondParentId, sourceHeadId);
	assert.equal(result.commit.contentHash, contentStorage.store(userId, preview.content));
	assert.equal(result.commit.hash, createHash('sha256').update(preview.content, 'utf8').digest('hex'));
	assert.equal(prisma.state.commits[0].contentHash, contentStorage.store(userId, 'one\ntwo\nthree'));
	assert.equal(prisma.state.commits[1].contentHash, contentStorage.store(userId, 'one\nTWO\nthree'));
	assert.equal(prisma.state.target.headCommitId, result.commit.id);
	assert.equal(prisma.state.target.draftContentHash, contentStorage.store(userId, preview.content));
	assert.deepEqual(prisma.state.source, sourceBefore);
	assert.equal(prisma.state.commits.length, 4);
});

test('rejects stale merge heads and target drafts without persisting commits', async () => {
	const prisma = createMergePrisma();
	await assert.rejects(
		completeMerge(prisma.client, userId, 'Author', documentId, {
			sourceBranchName: 'feature',
			targetBranchName: 'main',
			expectedSourceHeadId: baseId,
			expectedTargetHeadId: targetHeadId,
			expectedTargetUpdatedAt: prisma.state.target.updatedAt.toISOString(),
			content: 'irrelevant',
		}),
		(error) => error.code === 'MERGE_HEAD_CONFLICT',
	);
	prisma.state.target.draftContentHash = contentStorage.store(userId, 'unsaved edit');
	await assert.rejects(
		completeMerge(prisma.client, userId, 'Author', documentId, {
			sourceBranchName: 'feature',
			targetBranchName: 'main',
			expectedSourceHeadId: sourceHeadId,
			expectedTargetHeadId: targetHeadId,
			expectedTargetUpdatedAt: prisma.state.target.updatedAt.toISOString(),
			content: 'irrelevant',
		}),
		(error) => error.code === 'MERGE_TARGET_DIRTY',
	);
	assert.equal(prisma.state.commits.length, 3);
	assert.equal(prisma.state.target.headCommitId, targetHeadId);
});

test('rejects a source head that changes while the merge is being finalized', async () => {
	const prisma = createMergePrisma({ changeSourceHeadOnLock: true });
	await assert.rejects(
		completeMerge(prisma.client, userId, 'Author', documentId, {
			sourceBranchName: 'feature',
			targetBranchName: 'main',
			expectedSourceHeadId: sourceHeadId,
			expectedTargetHeadId: targetHeadId,
			expectedTargetUpdatedAt: prisma.state.target.updatedAt.toISOString(),
			content: 'one\nTWO\nthree\nFOUR',
		}),
		(error) => error.code === 'MERGE_HEAD_CONFLICT',
	);
	assert.equal(prisma.state.target.headCommitId, targetHeadId);
	assert.equal(prisma.state.commits.length, 3);
});

test('detects conflict previews, missing ancestors, and already-merged sources', async () => {
	const prisma = createMergePrisma({
		targetContent: 'one\nours\nthree',
		sourceContent: 'one\ntheirs\nthree',
	});
	const conflict = await previewMerge(prisma.client, userId, documentId, {
		sourceBranchName: 'feature',
		targetBranchName: 'main',
	});
	assert.equal(conflict.clean, false);
	assert.equal(conflict.regions.filter(({ type }) => type === 'conflict').length, 1);

	prisma.state.commits.find(({ id }) => id === baseId).firstParentId = null;
	prisma.state.commits.find(({ id }) => id === targetHeadId).firstParentId = null;
	prisma.state.commits.find(({ id }) => id === sourceHeadId).firstParentId = null;
	const unrelated = await previewMerge(prisma.client, userId, documentId, {
		sourceBranchName: 'feature',
		targetBranchName: 'main',
	});
	assert.deepEqual(unrelated.baseCommitIds, []);
	assert.equal(unrelated.unrelatedHistories, true);

	prisma.state.commits.find(({ id }) => id === sourceHeadId).firstParentId = targetHeadId;
	const merged = await previewMerge(prisma.client, userId, documentId, {
		sourceBranchName: 'feature',
		targetBranchName: 'main',
	});
	assert.equal(merged.status, 'FAST_FORWARD');
});

test('requires a whole-document resolution when multiple common bases conflict', async () => {
	const prisma = createMergePrisma();
	const baseA = '10000000-0000-4000-8000-000000000011';
	const baseB = '10000000-0000-4000-8000-000000000012';
	prisma.state.commits.splice(0, prisma.state.commits.length,
		makeCommit(baseId, 'root', null, 'branch-main'),
		makeCommit(baseA, 'root\nA', baseId, 'branch-main'),
		makeCommit(baseB, 'root\nB', baseId, 'branch-main'),
		{
			...makeCommit(targetHeadId, 'root\nA\ntarget', baseA, 'branch-main'),
			secondParentId: baseB,
		},
		{
			...makeCommit(sourceHeadId, 'root\nB\nsource', baseA, 'branch-feature'),
			secondParentId: baseB,
		});
	prisma.state.target.draftContentHash = contentStorage.store(userId, 'root\nA\ntarget');
	prisma.state.source.draftContentHash = contentStorage.store(userId, 'root\nB\nsource');

	const preview = await previewMerge(prisma.client, userId, documentId, {
		sourceBranchName: 'feature',
		targetBranchName: 'main',
	});
	assert.deepEqual(new Set(preview.baseCommitIds), new Set([baseA, baseB]));
	assert.equal(preview.degradedBase, true);
	assert.equal(preview.clean, false);
	assert.equal(preview.regions[0].kind, 'DEGRADED_BASE');
	assert.deepEqual(preview.regions[0].ours, ['root', 'A', 'target']);
	assert.deepEqual(preview.regions[0].theirs, ['root', 'B', 'source']);
});

test('rejects commit parents outside the document and does not create a commit', async () => {
	const prisma = createMergePrisma();
	prisma.state.commits.find(({ id }) => id === sourceHeadId).firstParentId = 'foreign-commit';
	await assert.rejects(
		previewMerge(prisma.client, userId, documentId, {
			sourceBranchName: 'feature',
			targetBranchName: 'main',
		}),
		(error) => error.code === 'MERGE_HISTORY_INVALID',
	);
	assert.equal(prisma.state.commits.length, 3);
});

function createMergePrisma({ targetContent, sourceContent, changeSourceHeadOnLock = false } = {}) {
	const updatedAt = new Date('2026-03-01T00:00:00.000Z');
	const targetDraftContent = targetContent ?? 'one\nTWO\nthree';
	const sourceDraftContent = sourceContent ?? 'one\ntwo\nthree\nFOUR';
	const document = {
		id: documentId,
		projectId: 'project-merge',
		draftContentHash: contentStorage.store(userId, targetDraftContent),
		updatedAt,
		ownerId: userId,
	};
	const target = {
		id: 'branch-main',
		documentId,
		name: 'main',
		draftContentHash: document.draftContentHash,
		updatedAt,
		headCommitId: targetHeadId,
	};
	const source = {
		id: 'branch-feature',
		documentId,
		name: 'feature',
		draftContentHash: contentStorage.store(userId, sourceDraftContent),
		updatedAt,
		headCommitId: sourceHeadId,
	};
	const commits = [
		makeCommit(baseId, 'one\ntwo\nthree', null, 'branch-main'),
		makeCommit(targetHeadId, targetContent ?? 'one\nTWO\nthree', baseId, 'branch-main'),
		makeCommit(sourceHeadId, sourceContent ?? 'one\ntwo\nthree\nFOUR', baseId, 'branch-feature'),
	];
	const state = { document, target, source, commits };
	const branches = [target, source];
	const transaction = {
		async $queryRaw(_query, ...ids) {
			if (changeSourceHeadOnLock) source.headCommitId = '10000000-0000-4000-8000-000000000004';
			return branches.filter((branch) => ids.includes(branch.id))
				.map(({ id, headCommitId }) => ({ id, headCommitId }));
		},
		document: {
			async findFirst({ where }) {
				return where.id === document.id && where.project.is.ownerId === userId ? document : null;
			},
			async updateMany({ where, data }) {
				if (where.id !== document.id || where.updatedAt.getTime() !== document.updatedAt.getTime()) {
					return { count: 0 };
				}
				Object.assign(document, data);
				return { count: 1 };
			},
		},
		branch: {
			async findFirst({ where }) {
				return branches.find((branch) => branch.documentId === where.documentId
					&& branch.name === where.name) ?? null;
			},
			async findMany({ where }) {
				return branches.filter((branch) => branch.documentId === where.documentId).map(({ id }) => ({ id }));
			},
			async updateMany({ where, data }) {
				const branch = branches.find((candidate) => candidate.id === where.id
					&& candidate.headCommitId === where.headCommitId
					&& candidate.updatedAt.getTime() === where.updatedAt.getTime());
				if (!branch) return { count: 0 };
				Object.assign(branch, data);
				return { count: 1 };
			},
		},
		commit: {
			async findMany({ where }) {
				return commits.filter((commit) => where.branchId.in.includes(commit.branchId));
			},
			async create({ data }) {
				const commit = { id: randomUUID(), createdAt: new Date(), ...data };
				commits.push(commit);
				return commit;
			},
		},
	};
	const client = {
		...transaction,
		async $transaction(callback) {
			const snapshots = {
				document: { ...document },
				target: { ...target },
				source: { ...source },
				commits: commits.slice(),
			};
			try {
				return await callback(transaction);
			} catch (error) {
				Object.assign(document, snapshots.document);
				Object.assign(target, snapshots.target);
				Object.assign(source, snapshots.source);
				commits.splice(0, commits.length, ...snapshots.commits);
				throw error;
			}
		},
	};
	return { client, state };
}

function makeCommit(id, content, firstParentId, branchId = 'branch-base') {
	const contentHash = contentStorage.store(userId, content);
	return {
		id,
		branchId,
		contentHash,
		hash: createHash('sha256').update(content, 'utf8').digest('hex'),
		message: id,
		authorId: userId,
		authorName: 'Author',
		firstParentId,
		secondParentId: null,
		createdAt: new Date('2026-01-01T00:00:00.000Z'),
	};
}
