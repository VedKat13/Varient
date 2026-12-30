import { createHash, randomUUID } from 'node:crypto';
import { HttpError, branchNotFoundError, notFoundError, validationError } from '../lib/httpError.js';
import {
	parseExpectedUpdatedAt,
	requireObjectBody,
	validateAllowedFields,
} from '../lib/requestValidation.js';
import { classifyHeads, findMergeBases } from '../vcs/mergeBase.js';
import { assembleMergeRegions, MAX_DOCUMENT_BYTES, mergeText } from '../vcs/mergeText.js';
import { readContent, storeContent } from './contentStore.js';

const MAX_VIRTUAL_BASE_DEPTH = 8;
const MAX_VIRTUAL_BASE_COUNT = 32;

export async function previewMerge(prisma, ownerId, documentId, input) {
	const options = parseBranchNames(input);
	const { target, source, graph } = await loadMergeState(prisma, ownerId, documentId, options);
	return createMergePreview(target, source, graph);
}

export async function completeMerge(prisma, ownerId, authorName, documentId, input) {
	const body = requireObjectBody(input);
	const { sourceBranchName, targetBranchName } = parseBranchNames(body);
	const expectedTargetUpdatedAt = parseExpectedUpdatedAt(body.expectedTargetUpdatedAt);
	const expectedSourceHeadId = validateCommitId(body.expectedSourceHeadId, 'expectedSourceHeadId');
	const expectedTargetHeadId = validateCommitId(body.expectedTargetHeadId, 'expectedTargetHeadId');
	const message = body.message === undefined
		? `Merge ${sourceBranchName} into ${targetBranchName}`
		: validateMessage(body.message);
	if (typeof body.content !== 'string') throw validationError('Merged content must be a string.');
	if (Buffer.byteLength(body.content, 'utf8') > MAX_DOCUMENT_BYTES) {
		throw new HttpError(413, 'MERGE_TOO_LARGE', 'Merged content exceeds the 1 MB document limit.');
	}

	return prisma.$transaction(async (transaction) => {
		const { document, target, source, graph } = await loadMergeState(
			transaction,
			ownerId,
			documentId,
			{ sourceBranchName, targetBranchName },
		);
		assertExpectedHeads(target, source, expectedTargetHeadId, expectedSourceHeadId);
		assertTargetDraftClean(target, graph);
		const targetHeadId = target.headCommitId;
		const sourceHeadId = source.headCommitId;
		await lockMergeHeads(transaction, target, source, targetHeadId, sourceHeadId);

		const status = classifyHeads(graph, targetHeadId, sourceHeadId);
		if (status === 'UP_TO_DATE') {
			throw new HttpError(409, 'MERGE_ALREADY_UP_TO_DATE', 'The source branch is already included in the target branch.');
		}
		if (!targetHeadId || !sourceHeadId) {
			throw new HttpError(409, 'MERGE_EMPTY_BRANCH', 'Both branches need a commit before they can be merged.');
		}

		const { resolution, automaticMerge } = calculateMerge(graph, targetHeadId, sourceHeadId);
		if (automaticMerge.tooLarge) {
			throw new HttpError(413, 'MERGE_TOO_LARGE', 'This merge exceeds the supported document or diff limits.');
		}
		if (automaticMerge.clean && body.content !== automaticMerge.content) {
			throw validationError('Merged content does not match the automatic merge result.');
		}
		if (automaticMerge.clean && Buffer.byteLength(body.content, 'utf8') > MAX_DOCUMENT_BYTES) {
			throw new HttpError(413, 'MERGE_TOO_LARGE', 'Merged content exceeds the 1 MB document limit.');
		}
		const contentHash = await storeContent(ownerId, body.content);
		const commit = await transaction.commit.create({
			data: {
				id: randomUUID(),
				branchId: target.id,
				contentHash,
				hash: contentHash,
				message,
				authorId: ownerId,
				authorName,
				firstParentId: targetHeadId,
				secondParentId: sourceHeadId,
			},
		});
		const updatedAt = new Date(Math.max(Date.now(), target.updatedAt.getTime() + 1));
		const changed = await transaction.branch.updateMany({
			where: {
				id: target.id,
				headCommitId: expectedTargetHeadId,
				updatedAt: expectedTargetUpdatedAt,
			},
			data: { headCommitId: commit.id, draftContentHash: contentHash, updatedAt },
		});
		if (changed.count !== 1) throw staleMergeError();

		if (target.name === 'main') {
			const documentUpdate = await transaction.document.updateMany({
				where: { id: document.id, updatedAt: document.updatedAt },
				data: {
					draftContentHash: contentHash,
					updatedAt: new Date(Math.max(Date.now(), document.updatedAt.getTime() + 1)),
				},
			});
			if (documentUpdate.count !== 1) throw staleMergeError();
		}

		return {
			commit,
			branch: { ...target, headCommitId: commit.id, draftContentHash: contentHash, updatedAt },
			merge: {
				targetBranchName,
				sourceBranchName,
				baseCommitIds: resolution.baseCommitIds,
				unrelatedHistories: resolution.unrelatedHistories,
				degradedBase: resolution.degraded,
			},
		};
	});
}

async function lockMergeHeads(transaction, target, source, targetHeadId, sourceHeadId) {
	const rows = await transaction.$queryRaw`
		SELECT id, head_commit_id AS "headCommitId"
		FROM branches
		WHERE id = ${target.id}::uuid OR id = ${source.id}::uuid
		ORDER BY id
		FOR UPDATE
	`;
	const lockedHeads = new Map(rows.map((row) => [row.id, row.headCommitId]));
	if (lockedHeads.size !== 2
		|| lockedHeads.get(target.id) !== targetHeadId
		|| lockedHeads.get(source.id) !== sourceHeadId) {
		throw staleMergeError();
	}
}

function createMergePreview(target, source, graph) {
	const status = classifyHeads(graph, target.headCommitId, source.headCommitId);
	const { resolution: base, automaticMerge } = status === 'UP_TO_DATE'
		? {
			resolution: {
				baseCommitIds: target.headCommitId && source.headCommitId
					? findMergeBases(graph, target.headCommitId, source.headCommitId)
					: [],
				unrelatedHistories: false,
				degraded: false,
			},
			automaticMerge: { clean: true, tooLarge: false, regions: [], content: graph.get(target.headCommitId)?.content ?? '' },
		}
		: target.headCommitId && source.headCommitId
			? calculateMerge(graph, target.headCommitId, source.headCommitId)
			: {
				resolution: { baseCommitIds: [], unrelatedHistories: true, degraded: false },
				automaticMerge: { clean: false, tooLarge: false, regions: [], content: null },
			};
	const targetPreview = branchPreview(target, graph);
	const sourcePreview = branchPreview(source, graph);
	return {
		status,
		target: targetPreview,
		source: sourcePreview,
		targetDirty: targetPreview.dirty,
		sourceDirty: sourcePreview.dirty,
		baseCommitIds: base.baseCommitIds,
		unrelatedHistories: base.unrelatedHistories,
		degradedBase: base.degraded,
		clean: automaticMerge.clean,
		tooLarge: automaticMerge.tooLarge,
		regions: automaticMerge.regions,
		content: automaticMerge.content,
	};
}

function calculateMerge(graph, targetHeadId, sourceHeadId) {
	const resolution = resolveMergeBase(graph, targetHeadId, sourceHeadId);
	const targetContent = graph.get(targetHeadId).content;
	const sourceContent = graph.get(sourceHeadId).content;
	let automaticMerge = mergeText(resolution.content, targetContent, sourceContent);
	if (resolution.degraded && !automaticMerge.tooLarge) {
		automaticMerge = {
			clean: false,
			tooLarge: false,
			content: null,
			regions: [{
				type: 'conflict',
				kind: 'DEGRADED_BASE',
				base: [],
				ours: splitContentLines(targetContent),
				theirs: splitContentLines(sourceContent),
			}],
		};
	}
	return { resolution, automaticMerge };
}

function splitContentLines(content) {
	return content.replace(/\r\n?/g, '\n').split('\n');
}

async function loadMergeState(prisma, ownerId, documentId, options) {
	const document = await prisma.document.findFirst({
		where: { id: documentId, project: { is: { ownerId, trashedAt: null } } },
	});
	if (!document) throw notFoundError('Document');
	if (options.sourceBranchName === options.targetBranchName) {
		throw validationError('Source and target branches must be different.');
	}
	const [target, source, branches] = await Promise.all([
		prisma.branch.findFirst({ where: { documentId, name: options.targetBranchName, archivedAt: null } }),
		prisma.branch.findFirst({ where: { documentId, name: options.sourceBranchName, archivedAt: null } }),
		prisma.branch.findMany({ where: { documentId }, select: { id: true } }),
	]);
	if (!target) throw branchNotFoundError(options.targetBranchName);
	if (!source) throw branchNotFoundError(options.sourceBranchName);
	const commits = await prisma.commit.findMany({
		where: { branchId: { in: branches.map(({ id }) => id) } },
		select: {
			id: true,
			branchId: true,
			contentHash: true,
			hash: true,
			message: true,
			authorId: true,
			authorName: true,
			firstParentId: true,
			secondParentId: true,
			createdAt: true,
		},
	});
	const graph = new Map(await Promise.all(commits.map(async (commit) => [
		commit.id,
		{ ...commit, content: await readContent(ownerId, commit.contentHash.trim()) },
	])));
	target.draftContent = await readContent(ownerId, target.draftContentHash.trim());
	source.draftContent = await readContent(ownerId, source.draftContentHash.trim());
	validateCommitGraph(graph, target.headCommitId, source.headCommitId);
	return {
		document,
		target,
		source,
		graph,
	};
}

function resolveMergeBase(graph, firstHeadId, secondHeadId, depth = 0, budget = { count: 0 }) {
	const baseCommitIds = findMergeBases(graph, firstHeadId, secondHeadId);
	if (baseCommitIds.length === 0) {
		return { content: '', baseCommitIds, unrelatedHistories: true, degraded: false };
	}
	const baseNodes = baseCommitIds.map((id) => graph.get(id)).filter(Boolean);
	if (baseNodes.length === 1) {
		return {
			content: baseNodes[0].content,
			baseCommitIds,
			unrelatedHistories: false,
			degraded: false,
		};
	}
	if (depth >= MAX_VIRTUAL_BASE_DEPTH || budget.count + baseNodes.length - 1 > MAX_VIRTUAL_BASE_COUNT) {
		return {
			content: baseNodes[0].content,
			baseCommitIds,
			unrelatedHistories: false,
			degraded: true,
		};
	}

	let virtual = baseNodes[0];
	let degraded = false;
	for (const next of baseNodes.slice(1)) {
		const subBase = resolveMergeBase(graph, virtual.id, next.id, depth + 1, budget);
		const combined = mergeText(subBase.content, virtual.content, next.content);
		if (combined.tooLarge) {
			return {
				content: virtual.content,
				baseCommitIds,
				unrelatedHistories: false,
				degraded: true,
			};
		}
		const content = combined.clean ? combined.content : virtual.content;
		degraded ||= subBase.degraded || !combined.clean;
		const id = `virtual:${createHash('sha256')
			.update(`${virtual.id}\0${next.id}\0${content}`, 'utf8')
			.digest('hex')}`;
		virtual = {
			id,
			hash: createHash('sha256').update(content, 'utf8').digest('hex'),
			content,
			firstParentId: virtual.id,
			secondParentId: next.id,
		};
		budget.count += 1;
		graph.set(id, virtual);
	}
	return {
		content: virtual.content,
		baseCommitIds,
		unrelatedHistories: false,
		degraded,
	};
}

function assertExpectedHeads(target, source, expectedTargetHeadId, expectedSourceHeadId) {
	if (target.headCommitId !== expectedTargetHeadId || source.headCommitId !== expectedSourceHeadId) {
		throw staleMergeError();
	}
}

function validateCommitGraph(graph, ...heads) {
	const states = new Map();
	const pending = heads.filter(Boolean).map((id) => ({ id, exiting: false }));
	while (pending.length) {
		const { id, exiting } = pending.pop();
		if (!id) continue;
		if (exiting) {
			states.set(id, 2);
			continue;
		}
		const state = states.get(id) ?? 0;
		if (state === 1) throw invalidHistoryError('A commit ancestry cycle was found.');
		if (state === 2) continue;
		const commit = graph.get(id);
		if (!commit) throw invalidHistoryError('A branch head or parent references a commit outside this document.');
		states.set(id, 1);
		pending.push({ id, exiting: true });
		pending.push(
			{ id: commit.firstParentId, exiting: false },
			{ id: commit.secondParentId, exiting: false },
		);
	}
}

function invalidHistoryError(message) {
	return new HttpError(409, 'MERGE_HISTORY_INVALID', message);
}

function isBranchDraftDirty(branch, graph) {
	const headContent = branch.headCommitId ? graph.get(branch.headCommitId)?.content : '';
	return headContent === undefined || headContent !== branch.draftContent;
}

function assertTargetDraftClean(target, graph) {
	if (isBranchDraftDirty(target, graph)) {
		throw new HttpError(
			409,
			'MERGE_TARGET_DIRTY',
			'Commit or discard the target branch draft before merging.',
			{ targetBranchName: target.name, targetHeadId: target.headCommitId },
		);
	}
}

function branchPreview(branch, graph) {
	return {
		id: branch.id,
		name: branch.name,
		headCommitId: branch.headCommitId,
		headHash: branch.headCommitId ? graph.get(branch.headCommitId)?.hash ?? null : null,
		dirty: isBranchDraftDirty(branch, graph),
		updatedAt: branch.updatedAt,
	};
}

function parseBranchNames(input) {
	const body = requireObjectBody(input);
	validateAllowedFields(body, [
		'sourceBranchName',
		'targetBranchName',
		'expectedSourceHeadId',
		'expectedTargetHeadId',
		'expectedTargetUpdatedAt',
		'message',
		'content',
	]);
	const sourceBranchName = validateBranchName(body.sourceBranchName, 'sourceBranchName');
	const targetBranchName = validateBranchName(body.targetBranchName, 'targetBranchName');
	if (sourceBranchName === targetBranchName) {
		throw validationError('Source and target branches must be different.');
	}
	return { sourceBranchName, targetBranchName };
}

function validateBranchName(value, field) {
	if (typeof value !== 'string' || !value.trim() || value.trim().length > 100) {
		throw validationError(`${field} must be 1-100 characters.`);
	}
	return value.trim();
}

function validateCommitId(value, field) {
	if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
		throw validationError(`${field} must be a valid commit UUID.`);
	}
	return value;
}

function validateMessage(value) {
	if (typeof value !== 'string' || !value.trim() || value.trim().length > 500) {
		throw validationError('Merge message must be 1-500 characters.');
	}
	return value.trim();
}

function staleMergeError() {
	return new HttpError(
		409,
		'MERGE_HEAD_CONFLICT',
		'A branch or document changed during the merge. Refresh the merge preview before retrying.',
	);
}
