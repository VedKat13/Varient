import assert from 'node:assert/strict';
import test from 'node:test';
import { archiveBranch, listArchivedBranches, listBranches, restoreArchivedBranch } from '../src/services/branches.js';
import {
	deleteProject,
	listProjects,
	listTrashedProjects,
	permanentlyDeleteProject,
	purgeExpiredProjects,
	restoreProject,
} from '../src/services/projects.js';

const ownerId = 'owner-1';
const documentId = 'document-1';

test('projects move to trash and restore without deleting their data', async () => {
	const projects = [
		{ id: 'active', ownerId, trashedAt: null },
		{ id: 'trash', ownerId, trashedAt: new Date(Date.now() - 24 * 60 * 60 * 1000) },
	];
	const prisma = {
		async $transaction(callback) { return callback(prisma); },
		project: {
			async findMany({ where }) {
				return projects.filter((project) => (where.ownerId === undefined || project.ownerId === where.ownerId)
					&& (where.trashedAt === null
						? project.trashedAt === null
						: where.trashedAt?.lt
							? project.trashedAt !== null && project.trashedAt < where.trashedAt.lt
							: project.trashedAt !== null));
			},
			async findFirst({ where }) {
				return projects.find((project) => project.id === where.id
					&& (where.ownerId === undefined || project.ownerId === where.ownerId)
					&& (where.trashedAt === null
						? project.trashedAt === null
						: where.trashedAt?.lt
							? project.trashedAt !== null && project.trashedAt < where.trashedAt.lt
							: project.trashedAt !== null)) ?? null;
			},
			async update({ where, data }) {
				const project = projects.find(({ id }) => id === where.id);
				Object.assign(project, data);
				return project;
			},
			async delete({ where }) {
				const index = projects.findIndex(({ id }) => id === where.id);
				projects.splice(index, 1);
			},
		},
		document: { async findMany() { return []; } },
		branch: { async findMany() { return []; } },
		commit: { async findMany() { return []; } },
	};
	assert.deepEqual((await listProjects(prisma, ownerId)).map(({ id }) => id), ['active']);
	await deleteProject(prisma, ownerId, 'active');
	assert.equal(projects[0].trashedAt instanceof Date, true);
	assert.deepEqual((await listTrashedProjects(prisma, ownerId)).map(({ id }) => id), ['active', 'trash']);
	await restoreProject(prisma, ownerId, 'active');
	assert.equal(projects[0].trashedAt, null);
});

test('permanently deleting a trashed project removes its complete commit graph', async () => {
	const projects = [{ id: 'project', ownerId, trashedAt: new Date() }];
	const documents = [{ id: 'document', projectId: 'project' }];
	const branches = [{ id: 'branch', documentId: 'document', headCommitId: 'head' }];
	const commits = [
		{ id: 'root', branchId: 'branch', firstParentId: null, secondParentId: null },
		{ id: 'child', branchId: 'branch', firstParentId: 'root', secondParentId: null },
		{ id: 'head', branchId: 'branch', firstParentId: 'child', secondParentId: null },
	];
	let deletedCommitIds = [];
	const prisma = {
		async $transaction(callback) { return callback(prisma); },
		project: {
			async findFirst({ where }) {
				return projects.find((project) => project.id === where.id
					&& project.ownerId === where.ownerId
					&& project.trashedAt !== null) ?? null;
			},
			async delete({ where }) {
				const index = projects.findIndex(({ id }) => id === where.id);
				projects.splice(index, 1);
				documents.splice(0, documents.length);
				branches.splice(0, branches.length);
			},
		},
		document: {
			async findMany({ where }) { return documents.filter(({ projectId }) => projectId === where.projectId); },
		},
		branch: {
			async findMany({ where }) {
				return branches.filter(({ documentId }) => where.documentId.in.includes(documentId));
			},
			async updateMany({ where, data }) {
				for (const branch of branches) {
					if (where.id.in.includes(branch.id)) Object.assign(branch, data);
				}
				return { count: branches.filter(({ id }) => where.id.in.includes(id)).length };
			},
		},
		commit: {
			async deleteMany({ where }) {
				assert.equal(branches.every(({ headCommitId }) => headCommitId === null), true);
				const targetCommits = commits.filter(({ branchId }) => where.branchId.in.includes(branchId));
				const targetIds = new Set(targetCommits.map(({ id }) => id));
				assert.equal(targetCommits.every((commit) =>
					[commit.firstParentId, commit.secondParentId]
						.every((parentId) => parentId === null || targetIds.has(parentId))), true);
				deletedCommitIds = targetCommits.map(({ id }) => id);
				for (let index = commits.length - 1; index >= 0; index -= 1) {
					if (targetIds.has(commits[index].id)) commits.splice(index, 1);
				}
				return { count: targetCommits.length };
			},
		},
	};

	await permanentlyDeleteProject(prisma, ownerId, 'project');
	assert.deepEqual(new Set(deletedCommitIds), new Set(['head', 'child', 'root']));
	assert.equal(projects.length, 0);
	assert.equal(documents.length, 0);
	assert.equal(branches.length, 0);
	assert.equal(commits.length, 0);
});

test('expired trashed projects are permanently removed after 30 days', async () => {
	const now = new Date('2026-12-27T00:00:00Z');
	const projects = [
		{ id: 'expired', trashedAt: new Date('2026-11-26T00:00:00Z') },
		{ id: 'not-expired', trashedAt: new Date('2026-11-27T00:00:00Z') },
	];
	const prisma = {
		async $transaction(callback) { return callback(prisma); },
		project: {
			async findMany({ where }) {
				return projects.filter(({ trashedAt }) => trashedAt < where.trashedAt.lt);
			},
			async findFirst({ where }) {
				return projects.find(({ id, trashedAt }) => id === where.id && trashedAt < where.trashedAt.lt) ?? null;
			},
			async delete({ where }) {
				const index = projects.findIndex(({ id }) => id === where.id);
				projects.splice(index, 1);
			},
		},
		document: { async findMany() { return []; } },
	};
	assert.equal(await purgeExpiredProjects(prisma, now), 1);
	assert.deepEqual(projects.map(({ id }) => id), ['not-expired']);
});

test('branches can be archived and restored while history remains intact', async () => {
	const branches = [
		{ id: 'main', documentId, name: 'main', archivedAt: null },
		{ id: 'feature', documentId, name: 'feature', archivedAt: null },
	];
	const prisma = {
		document: { async findFirst() { return { id: documentId }; } },
		branch: {
			async findMany({ where }) {
				return branches.filter((branch) => branch.documentId === where.documentId
					&& (where.archivedAt === null ? branch.archivedAt === null : branch.archivedAt !== null));
			},
			async findFirst({ where }) {
				return branches.find((branch) => branch.documentId === where.documentId
					&& branch.name === where.name
					&& (!where.archivedAt || (where.archivedAt.not === null && branch.archivedAt !== null))) ?? null;
			},
			async update({ where, data }) {
				const branch = branches.find(({ id }) => id === where.id);
				Object.assign(branch, data);
				return branch;
			},
		},
	};
	await archiveBranch(prisma, ownerId, documentId, 'feature');
	assert.deepEqual((await listBranches(prisma, ownerId, documentId)).map(({ name }) => name), ['main']);
	assert.deepEqual((await listArchivedBranches(prisma, ownerId, documentId)).map(({ name }) => name), ['feature']);
	await restoreArchivedBranch(prisma, ownerId, documentId, 'feature');
	assert.equal(branches[1].archivedAt, null);
	await assert.rejects(archiveBranch(prisma, ownerId, documentId, 'main'), /main branch cannot be archived/i);
});
