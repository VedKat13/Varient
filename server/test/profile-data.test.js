import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HttpError } from '../src/lib/httpError.js';
import { deleteUserAccount, exportUserData } from '../src/services/profileData.js';

test('account export includes owned history content and active Catch items', async () => {
	const hash = 'a'.repeat(64);
	const project = {
		id: 'project-1',
		name: 'Notes',
		documents: [{
			id: 'document-1',
			name: 'Plan',
			draftContentHash: hash,
			branches: [{
				id: 'branch-1',
				name: 'main',
				draftContentHash: hash,
				commits: [{ id: 'commit-1', contentHash: hash, message: 'Initial' }],
			}],
		}],
	};
	const profile = {
		id: 'user-1',
		name: 'Ada Lovelace',
		email: 'ada@example.test',
		image: 'auth-user-1/avatar',
	};
	const result = await exportUserData({
		user: { findUnique: async () => profile },
		project: { findMany: async ({ where }) => {
			assert.deepEqual(where, { ownerId: 'user-1' });
			return [project];
		} },
		catchItem: { findMany: async ({ where }) => {
			assert.deepEqual(where, { userId: 'user-1' });
			return [];
		} },
	}, 'user-1', {
		readStoredContent: async (ownerId, contentHash) => {
			assert.equal(ownerId, 'user-1');
			assert.equal(contentHash, hash);
			return '# Plan';
		},
		readStoredAvatar: async (ownerId) => {
			assert.equal(ownerId, 'auth-user-1');
			return { contentType: 'image/png', contentBase64: 'aW1hZ2U=' };
		},
		readCatchItems: async () => [{ id: 'catch-1', content: 'Remember this' }],
		supabaseAuthId: 'auth-user-1',
	});

	assert.deepEqual(result.account, {
		...profile,
		avatar: { contentType: 'image/png', contentBase64: 'aW1hZ2U=' },
	});
	assert.equal(result.projects[0].documents[0].content, '# Plan');
	assert.equal(result.projects[0].documents[0].branches[0].content, '# Plan');
	assert.equal(result.projects[0].documents[0].branches[0].commits[0].content, '# Plan');
	assert.deepEqual(result.storedCatchItems, []);
	assert.deepEqual(result.activeCatchItems, [{ id: 'catch-1', content: 'Remember this' }]);
});

test('account deletion clears Redis, database, Storage, then Supabase Auth', async () => {
	const calls = [];
	const transaction = {
		document: { findMany: async () => [{ id: 'document-1' }] },
		branch: {
			findMany: async () => [{ id: 'branch-1' }],
			updateMany: async () => calls.push('clear-heads'),
		},
		commit: { deleteMany: async () => calls.push('delete-commits') },
		user: { delete: async () => calls.push('delete-user') },
	};
	await deleteUserAccount({
		$transaction: async (callback) => {
			calls.push('database-transaction');
			return callback(transaction);
		},
	}, 'user-1', {
		clearCatchItems: async () => calls.push('clear-catch'),
		removeStorageObjects: async () => calls.push('remove-storage'),
		deleteAuthUser: async () => calls.push('delete-auth'),
	});

	assert.deepEqual(calls, [
		'clear-catch',
		'remove-storage',
		'database-transaction',
		'clear-heads',
		'delete-commits',
		'delete-user',
		'delete-auth',
	]);
});

test('legacy account cleanup removes Storage objects for both IDs and deletes the Supabase Auth ID', async () => {
	const storageOwners = [];
	let deletedAuthId;
	const transaction = {
		document: { findMany: async () => [] },
		user: { delete: async () => {} },
	};
	await deleteUserAccount({
		$transaction: (callback) => callback(transaction),
	}, 'legacy-app-user', {
		clearCatchItems: async () => {},
		removeStorageObjects: async (ownerId) => storageOwners.push(ownerId),
		deleteAuthUser: async (authId) => { deletedAuthId = authId; },
		supabaseAuthId: 'supabase-auth-user',
	});

	assert.deepEqual(storageOwners, ['legacy-app-user', 'supabase-auth-user']);
	assert.equal(deletedAuthId, 'supabase-auth-user');
});

test('failed Storage cleanup leaves auth retryable and reports incomplete deletion', async () => {
	let authDeleted = false;
	const transaction = {
		document: { findMany: async () => [] },
		user: { delete: async () => {} },
	};
	await assert.rejects(deleteUserAccount({
		$transaction: (callback) => callback(transaction),
	}, 'user-1', {
		clearCatchItems: async () => {},
		removeStorageObjects: async () => { throw new Error('Storage unavailable'); },
		deleteAuthUser: async () => { authDeleted = true; },
	}), (error) => error instanceof HttpError && error.code === 'ACCOUNT_DELETE_INCOMPLETE');
	assert.equal(authDeleted, false);
});
