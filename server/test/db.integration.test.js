import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import {
	createBranch,
	getBranchDraft,
	listBranches,
	renameBranch,
	updateBranchDraft,
} from '../src/services/branches.js';
import { createCommit, restoreCommit } from '../src/services/commits.js';
import { completeMerge, previewMerge } from '../src/services/merges.js';
import { permanentlyDeleteProject } from '../src/services/projects.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const { Pool } = pg;

if (!testDatabaseUrl) {
	test('database integration tests (skipped without TEST_DATABASE_URL)', { skip: true }, () => {});
} else {
	let pool;
	let prisma;
	let userId;
	let projectId;
	let documentId;
	let secondDocumentId;
	let initialCommitId;

	before(async () => {
		pool = new Pool({ connectionString: testDatabaseUrl });
		const adapter = new PrismaPg(pool);
		prisma = new PrismaClient({ adapter });

		userId = `test-user-${Date.now()}`;
		await prisma.user.create({
			data: {
				id: userId,
				name: 'DB Test User',
				email: `${userId}@example.test`,
				emailVerified: true,
			},
		});

		const project = await prisma.project.create({
			data: {
				ownerId: userId,
				name: 'Integration Project',
			},
		});
		projectId = project.id;

		const document = await prisma.document.create({
			data: {
				projectId,
				name: 'Doc One',
				draftContent: 'initial text',
			},
		});
		documentId = document.id;

		const secondDocument = await prisma.document.create({
			data: {
				projectId,
				name: 'Doc Two',
				draftContent: 'other doc',
			},
		});
		secondDocumentId = secondDocument.id;

		const branches = await listBranches(prisma, userId, documentId);
		assert.equal(branches.length, 1);
		assert.equal(branches[0].name, 'main');
		assert.ok(branches[0].headCommitId);
		initialCommitId = branches[0].headCommitId;
	});

	test('Catch storage has RLS enabled and cannot be read with Supabase public roles', async () => {
		const result = await pool.query(`
			SELECT
				c.relrowsecurity AS rls_enabled,
				has_table_privilege('anon', 'public.catch_items', 'SELECT') AS anon_can_read,
				has_table_privilege('authenticated', 'public.catch_items', 'SELECT') AS authenticated_can_read
			FROM pg_class c
			JOIN pg_namespace n ON n.oid = c.relnamespace
			WHERE n.nspname = 'public' AND c.relname = 'catch_items'
		`);
		assert.equal(result.rowCount, 1);
		assert.equal(result.rows[0].rls_enabled, true);
		assert.equal(result.rows[0].anon_can_read, false);
		assert.equal(result.rows[0].authenticated_can_read, false);
	});

	after(async () => {
		if (prisma) {
			if (userId) await prisma.user.deleteMany({ where: { id: userId } });
			await prisma.$disconnect();
		}
		if (pool) await pool.end();
	});

	test('branch rename works on Postgres while document_id and main remain protected', async () => {
		const feature = await createBranch(prisma, userId, documentId, {
			name: 'feature-one',
			fromBranchName: 'main',
			fromCommitId: initialCommitId,
		});
		assert.equal(feature.name, 'feature-one');

		const renamed = await renameBranch(prisma, userId, documentId, 'feature-one', {
			name: 'feature-renamed',
		});
		assert.equal(renamed.name, 'feature-renamed');

		// Mutating document_id must still be blocked by trigger (ERRCODE 55000).
		await assert.rejects(
			pool.query('UPDATE branches SET document_id = $1 WHERE id = $2', [secondDocumentId, feature.id]),
			(error) => error.code === '55000' && /document is immutable/i.test(error.message),
		);

		// Renaming main directly via SQL must be blocked by trigger.
		await assert.rejects(
			pool.query('UPDATE branches SET name = $1 WHERE document_id = $2 AND name = $3', [
				'not-main',
				documentId,
				'main',
			]),
			(error) => error.code === '55000' && /main branch cannot be renamed/i.test(error.message),
		);

		// Renaming another branch to main (any case) directly via SQL must be blocked.
		await assert.rejects(
			pool.query('UPDATE branches SET name = $1 WHERE id = $2', ['Main', feature.id]),
			(error) => error.code === '55000' && /reserved/i.test(error.message),
		);

		// Commit snapshots must remain immutable.
		await assert.rejects(
			pool.query('UPDATE commits SET content = $1 WHERE id = $2', ['tampered', initialCommitId]),
			(error) => error.code === '55000' && /immutable/i.test(error.message),
		);
	});

	test('empty commit rejection, dirty restore blocking, and merge preview dirty flags on Postgres', async () => {
		// Initially clean on main.
		let mainDraft = await getBranchDraft(prisma, userId, documentId, 'main');
		assert.equal(mainDraft.hasUncommittedChanges, false);

		// Empty commit must fail with 409 EMPTY_COMMIT and not advance updatedAt.
		await assert.rejects(
			createCommit(prisma, userId, 'DB Test User', documentId, {
				message: 'Empty commit',
				expectedUpdatedAt: mainDraft.updatedAt.toISOString(),
				branchName: 'main',
			}),
			(error) => error.code === 'EMPTY_COMMIT' && error.status === 409,
		);
		const afterRejectedCommit = await getBranchDraft(prisma, userId, documentId, 'main');
		assert.equal(afterRejectedCommit.updatedAt.toISOString(), mainDraft.updatedAt.toISOString());

		// Save uncommitted edit on main.
		mainDraft = await updateBranchDraft(prisma, userId, documentId, 'main', {
			content: 'line one\nline two',
			expectedUpdatedAt: mainDraft.updatedAt.toISOString(),
		});
		assert.equal(mainDraft.hasUncommittedChanges, true);

		const branchesBeforeCommit = await listBranches(prisma, userId, documentId);
		assert.equal(branchesBeforeCommit.find((b) => b.name === 'main').hasUncommittedChanges, true);

		// Restore must block while main has saved uncommitted edits.
		await assert.rejects(
			restoreCommit(prisma, userId, 'DB Test User', documentId, initialCommitId, {
				expectedUpdatedAt: mainDraft.updatedAt.toISOString(),
				branchName: 'main',
			}),
			(error) => error.code === 'RESTORE_DIRTY_DRAFT' && error.status === 409,
		);

		// Commit main's changes -> clean again.
		const mainCommitted = await createCommit(prisma, userId, 'DB Test User', documentId, {
			message: 'Update main',
			expectedUpdatedAt: mainDraft.updatedAt.toISOString(),
			branchName: 'main',
		});
		mainDraft = await getBranchDraft(prisma, userId, documentId, 'main');
		assert.equal(mainDraft.hasUncommittedChanges, false);

		// Restoring initial commit now works (and creates a new commit).
		const restored = await restoreCommit(prisma, userId, 'DB Test User', documentId, initialCommitId, {
			expectedUpdatedAt: mainCommitted.document.updatedAt.toISOString(),
			branchName: 'main',
		});
		assert.equal(restored.document.content, 'initial text');

		// Make both feature-renamed and main dirty and verify merge preview reports both.
		const featureDraft = await getBranchDraft(prisma, userId, documentId, 'feature-renamed');
		const editedFeature = await updateBranchDraft(prisma, userId, documentId, 'feature-renamed', {
			content: 'feature committed change',
			expectedUpdatedAt: featureDraft.updatedAt.toISOString(),
		});
		await createCommit(prisma, userId, 'DB Test User', documentId, {
			message: 'Feature commit',
			expectedUpdatedAt: editedFeature.updatedAt.toISOString(),
			branchName: 'feature-renamed',
		});
		const dirtyFeatureDraft = await getBranchDraft(prisma, userId, documentId, 'feature-renamed');
		await updateBranchDraft(prisma, userId, documentId, 'feature-renamed', {
			content: 'feature uncommitted edit',
			expectedUpdatedAt: dirtyFeatureDraft.updatedAt.toISOString(),
		});
		const mainAfterRestore = await getBranchDraft(prisma, userId, documentId, 'main');
		const dirtyMain = await updateBranchDraft(prisma, userId, documentId, 'main', {
			content: 'main uncommitted edit',
			expectedUpdatedAt: mainAfterRestore.updatedAt.toISOString(),
		});

		const preview = await previewMerge(prisma, userId, documentId, {
			sourceBranchName: 'feature-renamed',
			targetBranchName: 'main',
		});
		assert.equal(preview.targetDirty, true);
		assert.equal(preview.sourceDirty, true);

		await assert.rejects(
			completeMerge(prisma, userId, 'DB Test User', documentId, {
				sourceBranchName: 'feature-renamed',
				targetBranchName: 'main',
				expectedSourceHeadId: preview.source.headCommitId,
				expectedTargetHeadId: preview.target.headCommitId,
				expectedTargetUpdatedAt: dirtyMain.updatedAt.toISOString(),
				content: 'feature committed change',
			}),
			(error) => error.code === 'MERGE_TARGET_DIRTY' && error.status === 409,
		);
	});

	test('permanently deleting a trashed project removes its complete history on Postgres', async () => {
		const project = await prisma.project.create({
			data: { ownerId: userId, name: 'Permanent Delete Integration Project' },
		});
		const document = await prisma.document.create({
			data: { projectId: project.id, name: 'Delete Me', draftContent: 'initial' },
		});

		let draft = await getBranchDraft(prisma, userId, document.id, 'main');
		for (const content of ['first revision', 'second revision']) {
			draft = await updateBranchDraft(prisma, userId, document.id, 'main', {
				content,
				expectedUpdatedAt: draft.updatedAt.toISOString(),
			});
			await createCommit(prisma, userId, 'DB Test User', document.id, {
				message: content,
				expectedUpdatedAt: draft.updatedAt.toISOString(),
				branchName: 'main',
			});
			draft = await getBranchDraft(prisma, userId, document.id, 'main');
		}

		await prisma.project.update({
			where: { id: project.id },
			data: { trashedAt: new Date() },
		});
		await permanentlyDeleteProject(prisma, userId, project.id);

		assert.equal(await prisma.project.findUnique({ where: { id: project.id } }), null);
		assert.deepEqual(await prisma.document.findMany({ where: { projectId: project.id } }), []);
	});
}
