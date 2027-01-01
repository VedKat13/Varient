import assert from 'node:assert/strict';
import { test } from 'node:test';
import { updateBranchDraft } from '../src/services/branches.js';
import { createDocument, updateDocument } from '../src/services/documents.js';

const expectedUpdatedAt = '2026-01-01T00:00:00.000Z';

async function withoutStorageCredentials(run) {
	const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
	process.env.SUPABASE_SERVICE_ROLE_KEY = '';
	try {
		await run();
	} finally {
		if (serviceRoleKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
		else process.env.SUPABASE_SERVICE_ROLE_KEY = serviceRoleKey;
	}
}

test('document creation verifies project ownership before writing content', async () => {
	await withoutStorageCredentials(async () => {
		const prisma = { project: { findFirst: async () => null } };
		await assert.rejects(
			createDocument(prisma, 'user-id', 'project-id', { name: 'Private', content: 'text' }),
			{ code: 'NOT_FOUND' },
		);
	});
});

test('document update verifies document ownership before writing content', async () => {
	await withoutStorageCredentials(async () => {
		const prisma = { document: { findFirst: async () => null } };
		await assert.rejects(
			updateDocument(prisma, 'user-id', 'document-id', {
				content: 'text',
				expectedUpdatedAt,
			}),
			{ code: 'NOT_FOUND' },
		);
	});
});

test('branch draft update verifies document ownership before writing content', async () => {
	await withoutStorageCredentials(async () => {
		const prisma = { document: { findFirst: async () => null } };
		await assert.rejects(
			updateBranchDraft(prisma, 'user-id', 'document-id', 'main', {
				content: 'text',
				expectedUpdatedAt,
			}),
			{ code: 'NOT_FOUND' },
		);
	});
});
