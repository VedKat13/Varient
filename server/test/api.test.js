import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, beforeEach, test } from 'node:test';
import { createApp } from '../src/app.js';
import { createCatchItem, deleteCatchItem, listCatchItems } from '../src/services/catch.js';
import { hashContent, setContentStorageAdapter } from '../src/services/contentStore.js';

const userOne = 'user-one';
const userTwo = 'user-two';
const projectId = '8d735e72-743d-436d-af40-ae13a4c11111';
const otherProjectId = 'c3d96e8f-909d-4c3a-a579-282450121111';
const documentId = '827ed857-b51d-4881-89b2-0ae9ce911111';
const otherDocumentId = '36cf6217-e3b7-4e31-bd18-60e8fd421111';
const branchId = 'ba82df64-f0ee-40ce-9f2b-a62c1698ac82';
const otherBranchId = '15107c72-42f3-4f98-b50c-bbeff5c3c4f1';
const initialCommitId = '8f90385d-a8ea-4f5c-b9d1-80c948956f15';
const earlierCommitId = '94d86668-a014-4936-b540-c7560ac20f30';
const otherCommitId = '3214e945-8658-48dd-a563-77710186ae95';

let server;
let baseUrl;
let store;
let contentValues;

before(async () => {
	contentValues = new Map();
	setContentStorageAdapter({
		async storeContent(ownerId, content) {
			const hash = hashContent(content);
			contentValues.set(`${ownerId}:${hash}`, content);
			return hash;
		},
		async readContent(ownerId, hash) {
			const content = contentValues.get(`${ownerId}:${hash}`);
			if (content === undefined) throw new Error('Test content was not stored.');
			return content;
		},
	});
	store = createMemoryPrisma();
	const app = createApp({
		prismaClient: store.prisma,
		catchServices: {
			listCatchItems: (prisma, userId) => listCatchItems(prisma, userId, new Date(), async () => store.redis),
			createCatchItem: (prisma, userId, input) => createCatchItem(prisma, userId, input, new Date(), async () => store.redis),
			deleteCatchItem: (prisma, userId, itemId) => deleteCatchItem(prisma, userId, itemId, async () => store.redis),
		},
		authMiddleware(request, response, next) {
			const userId = request.headers['x-test-user'];
			if (!userId) {
				response.status(401).json({
					error: { code: 'UNAUTHENTICATED', message: 'Authentication required.' },
				});
				return;
			}
			request.user = { id: userId, name: 'Test Author' };
			next();
		},
		databaseCheck: async () => true,
	});

	server = app.listen(0, '127.0.0.1');
	await once(server, 'listening');
	baseUrl = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(() => store.reset());

after(async () => {
	server.close();
	await once(server, 'close');
	setContentStorageAdapter(null);
});

test('GET /api/v1/me returns the authenticated application identity', async () => {
	const response = await request('/api/v1/me', { userId: userOne });
	assert.equal(response.status, 200);
	assert.deepEqual(await response.json(), {
		user: { id: userOne, name: 'Test Author' },
		profileUpdateVersion: 'profile-names-2027-01',
		requiredProfileFields: ['firstName', 'lastName'],
	});
});

test('Catch lists only the signed-in user’s unexpired items in newest-first order', async () => {
	const now = Date.now();
	store.catchItems.splice(0, store.catchItems.length,
		{ id: '00000000-0000-4000-8000-000000000001', userId: userOne, content: 'older', createdAt: new Date(now - 1000), expiresAt: new Date(now + 60000) },
		{ id: '00000000-0000-4000-8000-000000000002', userId: userOne, content: 'newer', createdAt: new Date(now), expiresAt: new Date(now + 60000) },
		{ id: '00000000-0000-4000-8000-000000000003', userId: userOne, content: 'expired', createdAt: new Date(now - 7200000), expiresAt: new Date(now - 3600000) },
		{ id: '00000000-0000-4000-8000-000000000004', userId: userTwo, content: 'private', createdAt: new Date(now), expiresAt: new Date(now + 60000) });

	const response = await request('/api/v1/catch', { userId: userOne });
	assert.equal(response.status, 200);
	assert.deepEqual((await response.json()).items.map(({ content }) => content), ['newer', 'older']);
});

test('Catch creates server-expiring items, enforces content and item limits, and deletes only owned items', async () => {
	let response = await request('/api/v1/catch', { method: 'POST', userId: userOne, body: { content: 'https://example.test/path' } });
	assert.equal(response.status, 201);
	const { item } = await response.json();
	assert.equal(item.content, 'https://example.test/path');
	assert.ok(new Date(item.expiresAt).getTime() - new Date(item.createdAt).getTime() >= 3599000);

	response = await request('/api/v1/catch', { method: 'POST', userId: userOne, body: { content: 'x'.repeat(10001) } });
	assert.equal(response.status, 400);

	for (let index = store.catchItems.length; index < 20; index += 1) {
		store.catchItems.push({
			id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
			userId: userOne,
			content: 'active',
			createdAt: new Date(),
			expiresAt: new Date(Date.now() + 60000),
		});
	}
	response = await request('/api/v1/catch', { method: 'POST', userId: userOne, body: { content: 'one too many' } });
	assert.equal(response.status, 409);
	assert.equal((await response.json()).error.code, 'CATCH_LIMIT_REACHED');

	response = await request(`/api/v1/catch/${item.id}`, { method: 'DELETE', userId: userTwo });
	assert.equal(response.status, 404);
	response = await request(`/api/v1/catch/${item.id}`, { method: 'DELETE', userId: userOne });
	assert.equal(response.status, 204);
});

test('POST /api/v1/projects creates projects for the authenticated user', async () => {
	const response = await request('/api/v1/projects', {
		method: 'POST',
		userId: userOne,
		body: { name: '  My project ', description: ' Project notes ' },
	});
	assert.equal(response.status, 201);
	const { project } = await response.json();
	assert.equal(project.name, 'My project');
	assert.equal(project.description, 'Project notes');
	assert.equal(project.ownerId, userOne);
});

test('POST /api/v1/projects validates fields and reports duplicate names', async () => {
	let response = await request('/api/v1/projects', {
		method: 'POST',
		userId: userOne,
		body: { name: '  ' },
	});
	assert.equal(response.status, 400);
	assert.equal((await response.json()).error.code, 'VALIDATION_ERROR');

	response = await request('/api/v1/projects', {
		method: 'POST',
		userId: userOne,
		body: { name: 'Another project', ownerId: userTwo },
	});
	assert.equal(response.status, 400);

	response = await request('/api/v1/projects', {
		method: 'POST',
		userId: userOne,
		body: { name: 'Project one' },
	});
	assert.equal(response.status, 409);
});

test('GET /api/v1/projects lists only the authenticated user’s projects', async () => {
	const response = await request('/api/v1/projects', { userId: userOne });
	assert.equal(response.status, 200);
	const { projects } = await response.json();
	assert.deepEqual(projects.map(({ id }) => id), [projectId]);
});

test('GET /api/v1/projects/:projectId views an owned project only', async () => {
	let response = await request(`/api/v1/projects/${projectId}`, { userId: userOne });
	assert.equal(response.status, 200);
	assert.equal((await response.json()).project.id, projectId);

	response = await request(`/api/v1/projects/${projectId}`, { userId: userTwo });
	assert.equal(response.status, 404);

	response = await request(`/api/v1/projects/${otherProjectId}`, { userId: userOne });
	assert.equal(response.status, 404);
});

test('PATCH /api/v1/projects/:projectId updates owned projects only', async () => {
	let response = await request(`/api/v1/projects/${projectId}`, {
		method: 'PATCH',
		userId: userOne,
		body: { name: 'Renamed project' },
	});
	assert.equal(response.status, 200);
	assert.equal((await response.json()).project.name, 'Renamed project');

	response = await request(`/api/v1/projects/${projectId}`, {
		method: 'PATCH',
		userId: userTwo,
		body: { name: 'Unauthorized change' },
	});
	assert.equal(response.status, 404);
	assert.equal(store.projects.find(({ id }) => id === projectId).name, 'Renamed project');

	response = await request(`/api/v1/projects/${projectId}`, {
		method: 'PATCH',
		userId: userOne,
		body: {},
	});
	assert.equal(response.status, 400);
});

test('PATCH /api/v1/documents/:documentId rejects stale versions without overwriting newer content', async () => {
	const expectedUpdatedAt = store.documents.find(({ id }) => id === documentId).updatedAt.toISOString();
	const firstResponse = await request(`/api/v1/documents/${documentId}`, {
		method: 'PATCH',
		userId: userOne,
		body: { content: 'newer draft', expectedUpdatedAt },
	});
	assert.equal(firstResponse.status, 200);

	const response = await request(`/api/v1/documents/${documentId}`, {
		method: 'PATCH',
		userId: userOne,
		body: { content: 'stale draft', expectedUpdatedAt },
	});
	assert.equal(response.status, 409);
	const body = await response.json();
	assert.equal(body.error.code, 'VERSION_CONFLICT');
	assert.equal(body.error.latestDocument.content, 'newer draft');
	assert.equal(store.documents.find(({ id }) => id === documentId).draftContentHash, hashContent('newer draft'));
});

test('PATCH /api/v1/documents/:documentId requires an ISO expectedUpdatedAt version', async () => {
	let response = await request(`/api/v1/documents/${documentId}`, {
		method: 'PATCH',
		userId: userOne,
		body: { content: 'draft' },
	});
	assert.equal(response.status, 428);
	assert.equal((await response.json()).error.code, 'VERSION_REQUIRED');

	response = await request(`/api/v1/documents/${documentId}`, {
		method: 'PATCH',
		userId: userOne,
		body: { content: 'draft', expectedUpdatedAt: 'not-a-timestamp' },
	});
	assert.equal(response.status, 400);
});

test('POST /api/v1/documents/:documentId/commits snapshots and advances the main branch', async () => {
	const initialUpdatedAt = store.documents.find(({ id }) => id === documentId).updatedAt.toISOString();
	const draftResponse = await request(`/api/v1/documents/${documentId}/branches/main`, {
		method: 'PATCH',
		userId: userOne,
		body: { content: 'second draft', expectedUpdatedAt: initialUpdatedAt },
	});
	assert.equal(draftResponse.status, 200);
	const { document: savedDraft } = await draftResponse.json();
	assert.equal(savedDraft.hasUncommittedChanges, true);

	const response = await request(`/api/v1/documents/${documentId}/commits`, {
		method: 'POST',
		userId: userOne,
		body: { message: 'Save draft', expectedUpdatedAt: savedDraft.updatedAt },
	});

	assert.equal(response.status, 201);
	const { commit, branch, document } = await response.json();
	assert.equal(commit.contentHash, hashContent('second draft'));
	assert.equal(commit.hash, '1ce9e32decef149ee133b06654372c1a59776e453cdb1da5835434d81b9bae6e');
	assert.equal(commit.message, 'Save draft');
	assert.equal(commit.authorId, userOne);
	assert.equal(commit.authorName, 'Test Author');
	assert.equal(commit.firstParentId, initialCommitId);
	assert.equal(commit.secondParentId, null);
	assert.equal(branch.name, 'main');
	assert.equal(branch.headCommitId, commit.id);
	assert.notEqual(document.updatedAt, savedDraft.updatedAt);
});

test('POST /api/v1/documents/:documentId/commits rejects commits with no changes', async () => {
	const expectedUpdatedAt = store.documents.find(({ id }) => id === documentId).updatedAt.toISOString();
	const response = await request(`/api/v1/documents/${documentId}/commits`, {
		method: 'POST',
		userId: userOne,
		body: { message: 'No changes', expectedUpdatedAt },
	});
	assert.equal(response.status, 409);
	assert.equal((await response.json()).error.code, 'EMPTY_COMMIT');
	assert.equal(store.commits.length, 3);
	assert.equal(store.branches.find(({ name }) => name === 'main').headCommitId, initialCommitId);
	assert.equal(store.branches.find(({ name }) => name === 'main').updatedAt.toISOString(), expectedUpdatedAt);
});

test('POST restore blocks overwriting uncommitted draft changes and exposes hasUncommittedChanges', async () => {
	const initialUpdatedAt = store.documents.find(({ id }) => id === documentId).updatedAt.toISOString();
	let branchList = await request(`/api/v1/documents/${documentId}/branches`, { userId: userOne });
	assert.equal((await branchList.json()).branches[0].hasUncommittedChanges, false);

	const draftResponse = await request(`/api/v1/documents/${documentId}/branches/main`, {
		method: 'PATCH',
		userId: userOne,
		body: { content: 'uncommitted draft', expectedUpdatedAt: initialUpdatedAt },
	});
	assert.equal(draftResponse.status, 200);
	const { document: savedDraft } = await draftResponse.json();
	assert.equal(savedDraft.hasUncommittedChanges, true);

	branchList = await request(`/api/v1/documents/${documentId}/branches`, { userId: userOne });
	assert.equal((await branchList.json()).branches[0].hasUncommittedChanges, true);

	const blockedRestore = await request(`/api/v1/documents/${documentId}/commits/${earlierCommitId}/restore`, {
		method: 'POST',
		userId: userOne,
		body: { expectedUpdatedAt: savedDraft.updatedAt },
	});
	assert.equal(blockedRestore.status, 409);
	assert.equal((await blockedRestore.json()).error.code, 'RESTORE_DIRTY_DRAFT');
	assert.equal(store.branches.find(({ name }) => name === 'main').draftContentHash, hashContent('uncommitted draft'));
	assert.equal(store.commits.length, 3);

	const commitResponse = await request(`/api/v1/documents/${documentId}/commits`, {
		method: 'POST',
		userId: userOne,
		body: { message: 'Save before restore', expectedUpdatedAt: savedDraft.updatedAt },
	});
	assert.equal(commitResponse.status, 201);
	const { document: committed } = await commitResponse.json();

	const allowedRestore = await request(`/api/v1/documents/${documentId}/commits/${earlierCommitId}/restore`, {
		method: 'POST',
		userId: userOne,
		body: { expectedUpdatedAt: committed.updatedAt },
	});
	assert.equal(allowedRestore.status, 201);
	assert.equal((await allowedRestore.json()).document.content, 'older content');
});

test('GET commit history and snapshot endpoints expose only owned document commits', async () => {
	let response = await request(`/api/v1/documents/${documentId}/commits`, { userId: userOne });
	assert.equal(response.status, 200);
	let { commits } = await response.json();
	assert.deepEqual(commits.map(({ id }) => id), [initialCommitId, earlierCommitId]);
	assert.equal(commits[0].message, 'Initial commit');
	assert.equal(commits[0].authorName, 'Test Author');
	assert.equal(typeof commits[0].hash, 'string');
	assert.equal('content' in commits[0], false);

	response = await request(`/api/v1/documents/${documentId}/commits/${earlierCommitId}`, {
		userId: userOne,
	});
	assert.equal(response.status, 200);
	assert.equal((await response.json()).commit.content, 'older content');

	response = await request(`/api/v1/documents/${documentId}/commits/${otherCommitId}`, {
		userId: userOne,
	});
	assert.equal(response.status, 404);

	response = await request(`/api/v1/documents/${documentId}/commits`, { userId: userTwo });
	assert.equal(response.status, 404);

	response = await request(`/api/v1/documents/${documentId}/commits/${earlierCommitId}`, {
		userId: userTwo,
	});
	assert.equal(response.status, 404);
});

test('GET compare endpoint compares owned document commits and validates ownership', async () => {
	const query = new URLSearchParams({
		fromCommitId: earlierCommitId,
		toCommitId: initialCommitId,
	});
	let response = await request(`/api/v1/documents/${documentId}/compare?${query}`, { userId: userOne });
	assert.equal(response.status, 200);
	const { comparison } = await response.json();
	assert.equal(comparison.from.id, earlierCommitId);
	assert.equal(comparison.to.id, initialCommitId);
	assert.equal(comparison.addedLines, 1);
	assert.equal(comparison.removedLines, 1);
	assert.equal(comparison.rows[0].type, 'replace');
	assert.ok(Array.isArray(comparison.rows[0].leftTokens));
	assert.ok(Array.isArray(comparison.rows[0].rightTokens));
	assert.deepEqual(
		comparison.parts.filter(({ added, removed }) => added || removed)
			.map(({ value, added, removed }) => ({ value, added, removed })),
		[
			{ value: 'older content', added: false, removed: true },
			{ value: 'first draft', added: true, removed: false },
		],
	);

	response = await request(`/api/v1/documents/${documentId}/compare?${new URLSearchParams({
		fromCommitId: otherCommitId,
		toCommitId: initialCommitId,
	})}`, { userId: userOne });
	assert.equal(response.status, 404);

	response = await request(`/api/v1/documents/${documentId}/compare?${new URLSearchParams({
		fromCommitId: earlierCommitId,
	})}`, { userId: userOne });
	assert.equal(response.status, 400);
});

test('GET compare endpoint supports toDraft=true for changes since last commit', async () => {
	const clean = await request(
		`/api/v1/documents/${documentId}/compare?${new URLSearchParams({ toDraft: 'true', branchName: 'main' })}`,
		{ userId: userOne },
	);
	assert.equal(clean.status, 200);
	const { comparison: cleanComparison } = await clean.json();
	assert.equal(cleanComparison.from.id, initialCommitId);
	assert.equal(cleanComparison.to.isDraft, true);
	assert.equal(cleanComparison.addedLines, 0);
	assert.equal(cleanComparison.removedLines, 0);

	const initialUpdatedAt = store.documents.find(({ id }) => id === documentId).updatedAt.toISOString();
	await request(`/api/v1/documents/${documentId}/branches/main`, {
		method: 'PATCH',
		userId: userOne,
		body: { content: 'revised draft\nnew line', expectedUpdatedAt: initialUpdatedAt },
	});

	const dirty = await request(
		`/api/v1/documents/${documentId}/compare?${new URLSearchParams({ toDraft: 'true', branchName: 'main' })}`,
		{ userId: userOne },
	);
	assert.equal(dirty.status, 200);
	const { comparison: dirtyComparison } = await dirty.json();
	assert.equal(dirtyComparison.to.isDraft, true);
	assert.equal(dirtyComparison.addedLines, 2);
	assert.equal(dirtyComparison.removedLines, 1);
	assert.equal(dirtyComparison.parts.some((p) => p.added && p.value.includes('new line')), true);
	assert.equal(dirtyComparison.rows[0].type, 'replace');
	assert.ok(Array.isArray(dirtyComparison.rows[0].leftTokens));
	assert.ok(Array.isArray(dirtyComparison.rows[0].rightTokens));
	assert.ok(dirtyComparison.rows[0].leftTokens.some((token) => token.kind === 'removed'));
	assert.ok(dirtyComparison.rows[0].rightTokens.some((token) => token.kind === 'added'));

	const missingBranch = await request(
		`/api/v1/documents/${documentId}/compare?${new URLSearchParams({ toDraft: 'true', branchName: 'does-not-exist' })}`,
		{ userId: userOne },
	);
	assert.equal(missingBranch.status, 404);

	const unauthorized = await request(
		`/api/v1/documents/${documentId}/compare?${new URLSearchParams({ toDraft: 'true', branchName: 'main' })}`,
		{ userId: userTwo },
	);
	assert.equal(unauthorized.status, 404);
});

test('POST restore creates a new commit from a previous snapshot', async () => {
	const expectedUpdatedAt = store.documents.find(({ id }) => id === documentId).updatedAt.toISOString();
	const response = await request(`/api/v1/documents/${documentId}/commits/${earlierCommitId}/restore`, {
		method: 'POST',
		userId: userOne,
		body: { expectedUpdatedAt },
	});

	assert.equal(response.status, 201);
	const { commit, branch, document, restoredFrom } = await response.json();
	assert.notEqual(commit.id, earlierCommitId);
	assert.equal(commit.contentHash, hashContent('older content'));
	assert.equal(commit.hash, '56dca43205cd394ca8418f4e32d196eddc1e7298f51911ebab688efb580d5230');
	assert.equal(commit.message, 'Restore 56dca43205cd');
	assert.equal(commit.firstParentId, initialCommitId);
	assert.equal(restoredFrom, earlierCommitId);
	assert.equal(branch.headCommitId, commit.id);
	assert.equal(document.content, 'older content');
	assert.equal(store.commits.find(({ id }) => id === earlierCommitId).contentHash, hashContent('older content'));
	assert.equal(store.commits.length, 4);
});

test('POST restore rejects stale drafts and snapshots from other users', async () => {
	let response = await request(`/api/v1/documents/${documentId}/commits/${earlierCommitId}/restore`, {
		method: 'POST',
		userId: userOne,
		body: { expectedUpdatedAt: '2025-01-01T00:00:00.000Z' },
	});
	assert.equal(response.status, 409);
	assert.equal(store.commits.length, 3);
	assert.equal(store.documents.find(({ id }) => id === documentId).draftContentHash, hashContent('first draft'));

	response = await request(`/api/v1/documents/${documentId}/commits/${otherCommitId}/restore`, {
		method: 'POST',
		userId: userOne,
		body: { expectedUpdatedAt: store.documents[0].updatedAt.toISOString() },
	});
	assert.equal(response.status, 404);
	assert.equal(store.commits.length, 3);
});

test('DELETE /api/v1/projects/:projectId moves an owned project to trash', async () => {
	let response = await request(`/api/v1/projects/${projectId}`, {
		method: 'DELETE',
		userId: userTwo,
	});
	assert.equal(response.status, 404);
	assert.equal(store.projects.length, 2);

	response = await request(`/api/v1/projects/${projectId}`, {
		method: 'DELETE',
		userId: userOne,
	});
	assert.equal(response.status, 204);
	assert.equal(store.projects.some(({ id }) => id === projectId), true);
	assert.ok(store.projects.find(({ id }) => id === projectId).trashedAt instanceof Date);
	assert.equal(store.documents.some(({ id }) => id === documentId), true);
	response = await request('/api/v1/projects/trash', { userId: userOne });
	assert.equal(response.status, 200);
	const trashedProject = (await response.json()).projects.find(({ id }) => id === projectId);
	assert.ok(trashedProject);
	assert.equal(
		new Date(trashedProject.deleteAt).getTime() - new Date(trashedProject.trashedAt).getTime(),
		30 * 24 * 60 * 60 * 1000,
	);
	response = await request(`/api/v1/projects/${projectId}/restore`, { method: 'POST', userId: userOne });
	assert.equal(response.status, 200);
	assert.equal((await response.json()).project.trashedAt, null);
});

test('DELETE /api/v1/projects/:projectId/permanent only deletes a trashed project owned by the caller', async () => {
	let response = await request(`/api/v1/projects/${projectId}/permanent`, {
		method: 'DELETE',
		userId: userOne,
	});
	assert.equal(response.status, 404);
	assert.equal(store.projects.some(({ id }) => id === projectId), true);

	await request(`/api/v1/projects/${projectId}`, { method: 'DELETE', userId: userOne });
	response = await request(`/api/v1/projects/${projectId}/permanent`, {
		method: 'DELETE',
		userId: userTwo,
	});
	assert.equal(response.status, 404);
	assert.equal(store.projects.some(({ id }) => id === projectId), true);

	response = await request(`/api/v1/projects/${projectId}/permanent`, {
		method: 'DELETE',
		userId: userOne,
	});
	assert.equal(response.status, 204);
	assert.equal(store.projects.some(({ id }) => id === projectId), false);
	assert.equal(store.documents.some(({ id }) => id === documentId), false);
});

test('POST /api/v1/projects/:projectId/documents creates a document in an owned project', async () => {
	let response = await request(`/api/v1/projects/${projectId}/documents`, {
		method: 'POST',
		userId: userOne,
		body: { name: '  New document ', content: 'draft' },
	});
	assert.equal(response.status, 201);
	const { document } = await response.json();
	assert.equal(document.projectId, projectId);
	assert.equal(document.name, 'New document');
	assert.equal(document.content, 'draft');

	response = await request(`/api/v1/projects/${otherProjectId}/documents`, {
		method: 'POST',
		userId: userOne,
		body: { name: 'Private' },
	});
	assert.equal(response.status, 404);
});

test('POST /api/v1/projects/:projectId/documents validates document fields', async () => {
	let response = await request(`/api/v1/projects/${projectId}/documents`, {
		method: 'POST',
		userId: userOne,
		body: { name: 'Design' },
	});
	assert.equal(response.status, 409);

	response = await request(`/api/v1/projects/${projectId}/documents`, {
		method: 'POST',
		userId: userOne,
		body: { name: 'New document', content: null },
	});
	assert.equal(response.status, 400);
});

test('GET /api/v1/projects/:projectId/documents lists documents in owned projects only', async () => {
	let response = await request(`/api/v1/projects/${projectId}/documents`, { userId: userOne });
	assert.equal(response.status, 200);
	assert.deepEqual((await response.json()).documents.map(({ id }) => id), [documentId]);

	response = await request(`/api/v1/projects/${projectId}/documents`, { userId: userTwo });
	assert.equal(response.status, 404);

	response = await request(`/api/v1/projects/${otherProjectId}/documents`, { userId: userTwo });
	assert.equal(response.status, 200);
	assert.deepEqual((await response.json()).documents.map(({ id }) => id), [otherDocumentId]);
});

test('GET /api/v1/documents/:documentId views documents in owned projects only', async () => {
	let response = await request(`/api/v1/documents/${documentId}`, { userId: userOne });
	assert.equal(response.status, 200);
	assert.equal((await response.json()).document.id, documentId);

	response = await request(`/api/v1/documents/${documentId}`, { userId: userTwo });
	assert.equal(response.status, 404);

	response = await request(`/api/v1/documents/${otherDocumentId}`, { userId: userOne });
	assert.equal(response.status, 404);
});

test('PATCH /api/v1/documents/:documentId updates owned documents only', async () => {
	const expectedUpdatedAt = store.documents.find(({ id }) => id === documentId).updatedAt.toISOString();
	let response = await request(`/api/v1/documents/${documentId}`, {
		method: 'PATCH',
		userId: userOne,
		body: { name: 'Revised doc', content: 'approved', expectedUpdatedAt },
	});
	assert.equal(response.status, 200);
	const { document: updated } = await response.json();
	assert.equal(updated.content, 'approved');
	assert.equal(store.branches.find(({ id }) => id === branchId).draftContentHash, hashContent('approved'));

	response = await request(`/api/v1/documents/${documentId}`, {
		method: 'PATCH',
		userId: userTwo,
		body: { content: 'unauthorized', expectedUpdatedAt: updated.updatedAt },
	});
	assert.equal(response.status, 404);
	assert.equal(store.documents.find(({ id }) => id === documentId).draftContentHash, hashContent('approved'));

	response = await request(`/api/v1/documents/${documentId}`, {
		method: 'PATCH',
		userId: userOne,
		body: {},
	});
	assert.equal(response.status, 400);
});

test('DELETE /api/v1/documents/:documentId deletes owned documents only', async () => {
	let response = await request(`/api/v1/documents/${documentId}`, {
		method: 'DELETE',
		userId: userTwo,
	});
	assert.equal(response.status, 404);
	assert.equal(store.documents.length, 2);

	response = await request(`/api/v1/documents/${documentId}`, {
		method: 'DELETE',
		userId: userOne,
	});
	assert.equal(response.status, 204);
	assert.equal(store.documents.some(({ id }) => id === documentId), false);
});

test('branch endpoints create branches from owned snapshots and enforce document ownership', async () => {
	let response = await request(`/api/v1/documents/${documentId}/branches`, { userId: userOne });
	assert.equal(response.status, 200);
	assert.deepEqual((await response.json()).branches.map(({ name }) => name), ['main']);

	response = await request(`/api/v1/documents/${documentId}/branches`, {
		method: 'POST',
		userId: userOne,
		body: { name: 'feature', fromBranchName: 'main', fromCommitId: earlierCommitId },
	});
	assert.equal(response.status, 201);
	const { branch } = await response.json();
	assert.equal(branch.name, 'feature');
	assert.equal(branch.headCommitId, earlierCommitId);
	assert.equal(branch.headCommit.id, earlierCommitId);
	assert.equal(branch.createdFromCommitId, earlierCommitId);
	assert.equal(branch.createdFromCommit.branch.name, 'main');
	assert.equal(branch.createdFromBranch.name, 'main');
	assert.equal(branch.headCommit.hash, '56dca43205cd394ca8418f4e32d196eddc1e7298f51911ebab688efb580d5230');
	assert.equal(store.commits.length, 3);

	response = await request(`/api/v1/documents/${documentId}/branches`, {
		method: 'POST',
		userId: userOne,
		body: { name: 'wrong-source-commit', fromBranchName: 'feature', fromCommitId: initialCommitId },
	});
	assert.equal(response.status, 404);

	response = await request(`/api/v1/documents/${documentId}/branches`, {
		method: 'POST',
		userId: userOne,
		body: { name: 'nested-from-inherited', fromBranchName: 'feature', fromCommitId: earlierCommitId },
	});
	assert.equal(response.status, 201);
	const { branch: inheritedFork } = await response.json();
	assert.equal(inheritedFork.headCommitId, earlierCommitId);
	assert.equal(inheritedFork.createdFromBranch.name, 'feature');
	assert.equal(inheritedFork.createdFromCommit.branch.name, 'main');

	response = await request(`/api/v1/documents/${documentId}/branches`, {
		method: 'POST',
		userId: userOne,
		body: { name: 'legacy-request', fromCommitId: initialCommitId },
	});
	assert.equal(response.status, 201);
	assert.equal((await response.json()).branch.headCommitId, initialCommitId);

	response = await request(`/api/v1/documents/${documentId}/branches/feature`, { userId: userOne });
	assert.equal(response.status, 200);
	assert.equal((await response.json()).document.content, 'older content');

	response = await request(`/api/v1/documents/${documentId}/branches`, {
		method: 'POST',
		userId: userOne,
		body: { name: 'foreign-source', fromBranchName: 'main', fromCommitId: otherCommitId },
	});
	assert.equal(response.status, 404);

	response = await request(`/api/v1/documents/${documentId}/branches`, {
		method: 'POST',
		userId: userOne,
		body: { name: 'missing-source', fromBranchName: 'missing', fromCommitId: initialCommitId },
	});
	assert.equal(response.status, 404);

	response = await request(`/api/v1/documents/${otherDocumentId}/branches`, { userId: userOne });
	assert.equal(response.status, 404);
	response = await request(`/api/v1/documents/${documentId}/branches`, { userId: userTwo });
	assert.equal(response.status, 404);
});

test('branch drafts and commits advance only the selected branch head', async () => {
	const creation = await request(`/api/v1/documents/${documentId}/branches`, {
		method: 'POST',
		userId: userOne,
		body: { name: 'feature', fromBranchName: 'main', fromCommitId: initialCommitId },
	});
	assert.equal(creation.status, 201);
	const { branch: forkBranch } = await creation.json();

	const initialBranchDraft = await request(`/api/v1/documents/${documentId}/branches/feature`, { userId: userOne });
	const { document: originalDraft } = await initialBranchDraft.json();
	const savedDraft = await request(`/api/v1/documents/${documentId}/branches/feature`, {
		method: 'PATCH',
		userId: userOne,
		body: { content: 'feature-only draft', expectedUpdatedAt: originalDraft.updatedAt },
	});
	assert.equal(savedDraft.status, 200);
	const { document: featureDraft } = await savedDraft.json();
	assert.equal(featureDraft.content, 'feature-only draft');
	assert.equal(store.branches.find(({ name }) => name === 'main').draftContentHash, hashContent('first draft'));

	const committed = await request(`/api/v1/documents/${documentId}/commits`, {
		method: 'POST',
		userId: userOne,
		body: {
			message: 'Feature work',
			expectedUpdatedAt: featureDraft.updatedAt,
			branchName: 'feature',
		},
	});
	assert.equal(committed.status, 201);
	const { commit } = await committed.json();
	assert.equal(commit.firstParentId, forkBranch.headCommitId);
	assert.equal(store.branches.find(({ name }) => name === 'feature').headCommitId, commit.id);
	assert.equal(store.branches.find(({ name }) => name === 'main').headCommitId, initialCommitId);
	assert.equal(store.documents.find(({ id }) => id === documentId).draftContentHash, hashContent('first draft'));
});

test('branching from a branch commit keeps that commit as head and comparisons cross branches', async () => {
	const featureCreation = await request(`/api/v1/documents/${documentId}/branches`, {
		method: 'POST',
		userId: userOne,
		body: { name: 'feature', fromBranchName: 'main', fromCommitId: earlierCommitId },
	});
	assert.equal(featureCreation.status, 201);
	const { branch: feature } = await featureCreation.json();

	const featureDraft = await request(`/api/v1/documents/${documentId}/branches/feature`, { userId: userOne });
	const { document: draft } = await featureDraft.json();
	const savedDraft = await request(`/api/v1/documents/${documentId}/branches/feature`, {
		method: 'PATCH',
		userId: userOne,
		body: { content: 'feature commit', expectedUpdatedAt: draft.updatedAt },
	});
	const { document: saved } = await savedDraft.json();
	const featureCommitResponse = await request(`/api/v1/documents/${documentId}/commits`, {
		method: 'POST',
		userId: userOne,
		body: { message: 'Feature commit', expectedUpdatedAt: saved.updatedAt, branchName: 'feature' },
	});
	assert.equal(featureCommitResponse.status, 201);
	const { commit: featureCommit } = await featureCommitResponse.json();
	assert.equal(featureCommit.firstParentId, earlierCommitId);

	const nestedCreation = await request(`/api/v1/documents/${documentId}/branches`, {
		method: 'POST',
		userId: userOne,
		body: { name: 'nested', fromBranchName: 'feature', fromCommitId: featureCommit.id },
	});
	assert.equal(nestedCreation.status, 201);
	const { branch: nested } = await nestedCreation.json();
	assert.equal(nested.headCommitId, featureCommit.id);
	assert.equal(nested.createdFromCommitId, featureCommit.id);
	assert.equal(nested.createdFromCommit.branch.name, 'feature');
	assert.equal(feature.headCommitId, earlierCommitId);

	const compare = await request(`/api/v1/documents/${documentId}/compare?${new URLSearchParams({
		fromCommitId: initialCommitId,
		toCommitId: featureCommit.id,
	})}`, { userId: userOne });
	assert.equal(compare.status, 200);
	const { comparison } = await compare.json();
	assert.equal(comparison.from.branchName, 'main');
	assert.equal(comparison.to.branchName, 'feature');
	assert.equal(comparison.addedLines, 1);
	assert.equal(comparison.removedLines, 1);
	assert.equal(comparison.rows[0].type, 'replace');
	assert.ok(Array.isArray(comparison.rows[0].leftTokens));
	assert.ok(Array.isArray(comparison.rows[0].rightTokens));
});

test('merge preview and completion endpoints require owned branches and reject an already-merged source', async () => {
	const creation = await request(`/api/v1/documents/${documentId}/branches`, {
		method: 'POST',
		userId: userOne,
		body: { name: 'feature', fromBranchName: 'main', fromCommitId: initialCommitId },
	});
	assert.equal(creation.status, 201);

	const body = { sourceBranchName: 'feature', targetBranchName: 'main' };
	const previewResponse = await request(`/api/v1/documents/${documentId}/merge-preview`, {
		method: 'POST',
		userId: userOne,
		body,
	});
	assert.equal(previewResponse.status, 200);
	const { merge } = await previewResponse.json();
	assert.equal(merge.status, 'UP_TO_DATE');

	const unauthorized = await request(`/api/v1/documents/${documentId}/merge-preview`, {
		method: 'POST',
		userId: userTwo,
		body,
	});
	assert.equal(unauthorized.status, 404);

	const completion = await request(`/api/v1/documents/${documentId}/merges`, {
		method: 'POST',
		userId: userOne,
		body: {
			...body,
			expectedSourceHeadId: merge.source.headCommitId,
			expectedTargetHeadId: merge.target.headCommitId,
			expectedTargetUpdatedAt: merge.target.updatedAt,
			content: 'first draft',
		},
	});
	assert.equal(completion.status, 409);
	assert.equal((await completion.json()).error.code, 'MERGE_ALREADY_UP_TO_DATE');
	assert.equal(store.commits.length, 3);
});

test('merge submissions can transport supported content with JSON-escaped control characters', async () => {
	const response = await request(`/api/v1/documents/${documentId}/merges`, {
		method: 'POST',
		userId: userOne,
		body: {
			sourceBranchName: 'main',
			targetBranchName: 'main',
			content: '\0'.repeat(180_000),
		},
	});
	assert.equal(response.status, 400);
	assert.equal((await response.json()).error.code, 'VALIDATION_ERROR');
});

test('branch management renames owned branches and only deletes branches without dependents', async () => {
	let response = await request(`/api/v1/documents/${documentId}/branches`, {
		method: 'POST',
		userId: userOne,
		body: { name: 'feature', fromBranchName: 'main', fromCommitId: earlierCommitId },
	});
	assert.equal(response.status, 201);

	response = await request(`/api/v1/documents/${documentId}/branches/feature/name`, {
		method: 'PATCH',
		userId: userTwo,
		body: { name: 'renamed-feature' },
	});
	assert.equal(response.status, 404);

	response = await request(`/api/v1/documents/${documentId}/branches/feature/name`, {
		method: 'PATCH',
		userId: userOne,
		body: { name: 'renamed-feature' },
	});
	assert.equal(response.status, 200);
	assert.equal((await response.json()).branch.name, 'renamed-feature');

	response = await request(`/api/v1/documents/${documentId}/branches`, {
		method: 'POST',
		userId: userOne,
		body: { name: 'nested', fromBranchName: 'renamed-feature', fromCommitId: earlierCommitId },
	});
	assert.equal(response.status, 201);

	response = await request(`/api/v1/documents/${documentId}/branches/renamed-feature`, {
		method: 'DELETE',
		userId: userOne,
	});
	assert.equal(response.status, 409);
	assert.equal((await response.json()).error.code, 'BRANCH_IN_USE');

	response = await request(`/api/v1/documents/${documentId}/branches/main`, {
		method: 'PATCH',
		userId: userOne,
		body: { name: 'stable' },
	});
	assert.equal(response.status, 400);

	response = await request(`/api/v1/documents/${documentId}/branches/main`, {
		method: 'DELETE',
		userId: userOne,
	});
	assert.equal(response.status, 400);

	response = await request(`/api/v1/documents/${documentId}/branches/nested`, {
		method: 'DELETE',
		userId: userOne,
	});
	assert.equal(response.status, 204);
});

test('project and document endpoints require authentication and validate UUIDs', async () => {
	const paths = [
		['GET', '/api/v1/catch'],
		['POST', '/api/v1/catch'],
		['DELETE', '/api/v1/catch/00000000-0000-4000-8000-000000000001'],
		['GET', '/api/v1/projects'],
		['POST', '/api/v1/projects'],
		['GET', `/api/v1/projects/${projectId}`],
		['PATCH', `/api/v1/projects/${projectId}`],
		['DELETE', `/api/v1/projects/${projectId}`],
		['GET', `/api/v1/projects/${projectId}/documents`],
		['POST', `/api/v1/projects/${projectId}/documents`],
		['GET', `/api/v1/documents/${documentId}`],
		['PATCH', `/api/v1/documents/${documentId}`],
		['DELETE', `/api/v1/documents/${documentId}`],
		['POST', `/api/v1/documents/${documentId}/commits`],
		['GET', `/api/v1/documents/${documentId}/commits`],
		['GET', `/api/v1/documents/${documentId}/branches`],
		['POST', `/api/v1/documents/${documentId}/branches`],
		['GET', `/api/v1/documents/${documentId}/branches/main`],
		['PATCH', `/api/v1/documents/${documentId}/branches/main`],
		['POST', `/api/v1/documents/${documentId}/merge-preview`],
		['POST', `/api/v1/documents/${documentId}/merges`],
		['GET', `/api/v1/documents/${documentId}/commits/${earlierCommitId}`],
		['POST', `/api/v1/documents/${documentId}/commits/${earlierCommitId}/restore`],
		['GET', `/api/v1/documents/${documentId}/compare?fromCommitId=${earlierCommitId}&toCommitId=${initialCommitId}`],
	];
	for (const [method, path] of paths) {
		const response = await request(path, { method });
		assert.equal(response.status, 401, `${method} ${path}`);
	}

	let response = await request('/api/v1/projects/not-a-uuid', { userId: userOne });
	assert.equal(response.status, 400);
	response = await request('/api/v1/documents/not-a-uuid', { userId: userOne });
	assert.equal(response.status, 400);
});

test('malformed JSON receives a client error response', async () => {
	const response = await request('/api/v1/projects', {
		method: 'POST',
		userId: userOne,
		rawBody: '{"name":',
	});
	assert.equal(response.status, 400);
	assert.equal((await response.json()).error.code, 'INVALID_JSON');
});

async function request(path, { method = 'GET', userId, body, rawBody } = {}) {
	const headers = {};
	if (userId) headers['x-test-user'] = userId;
	if (body !== undefined || rawBody !== undefined) headers['content-type'] = 'application/json';
	return fetch(`${baseUrl}${path}`, {
		method,
		headers,
		body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body)),
	});
}

function createMemoryRedis(catchItems) {
	return {
		async zRangeByScore(indexKey, minimum) {
			const userId = indexKey.slice('varient:catch:user:'.length);
			const now = Number(minimum.replace(/^\(/, ''));
			return catchItems
				.filter((item) => item.userId === userId && new Date(item.expiresAt).getTime() > now)
				.map(({ id }) => id);
		},
		async mGet(keys) {
			return keys.map((key) => {
				const itemId = key.slice(key.lastIndexOf(':') + 1);
				const item = catchItems.find(({ id }) => id === itemId);
				return item ? JSON.stringify(item) : null;
			});
		},
		async eval(script, { keys, arguments: args }) {
			if (script.includes('ZREMRANGEBYSCORE')) {
				const userId = keys[0].slice('varient:catch:user:'.length);
				const now = Number(args[0]);
				const activeCount = catchItems.filter((item) => item.userId === userId
					&& new Date(item.expiresAt).getTime() > now).length;
				if (activeCount >= Number(args[1])) return 0;
				catchItems.push(JSON.parse(args[4]));
				return 1;
			}
			if (script.includes("redis.call('EXISTS'")) {
				const itemId = args[0];
				const index = catchItems.findIndex((item) => item.id === itemId
					&& keys[0] === `varient:catch:user:${item.userId}`);
				if (index < 0) return 0;
				catchItems.splice(index, 1);
				return 1;
			}
			if (script.includes("redis.call('ZRANGE'")) {
				const prefix = args[0];
				for (let index = catchItems.length - 1; index >= 0; index -= 1) {
					if (prefix.endsWith(`${catchItems[index].userId}:`)) catchItems.splice(index, 1);
				}
				return 0;
			}
			throw new Error('Unsupported memory Redis script in API test.');
		},
	};
}

function createMemoryPrisma() {
	const projects = [];
	const documents = [];
	const branches = [];
	const commits = [];
	const catchItems = [];
	const redis = createMemoryRedis(catchItems);
	const projectMatches = (project, where = {}) =>
		(!where.id || project.id === where.id)
		&& (!where.ownerId || project.ownerId === where.ownerId)
		&& (where.trashedAt === undefined
			? true
			: where.trashedAt === null
				? project.trashedAt == null
				: where.trashedAt.not === null
					? Boolean(project.trashedAt)
					: where.trashedAt.lt
						? project.trashedAt != null && project.trashedAt < where.trashedAt.lt
						: Boolean(project.trashedAt));

	const prisma = {
		async $transaction(callback) {
			return callback(prisma);
		},
		async $queryRaw(_query, ...ids) {
			return branches.filter((branch) => ids.includes(branch.id))
				.map(({ id, headCommitId }) => ({ id, headCommitId }));
		},
		project: {
			async findMany({ where }) {
				return projects.filter((project) => projectMatches(project, where));
			},
			async findFirst({ where }) {
				return projects.find((project) => projectMatches(project, where)) ?? null;
			},
			async create({ data }) {
				if (projects.some((project) => project.ownerId === data.ownerId && project.name === data.name)) {
					throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
				}
				const project = { id: `project-${projects.length}`, createdAt: new Date(), ...data };
				projects.push(project);
				return project;
			},
			async update({ where, data }) {
				const project = projects.find((entry) => entry.id === where.id);
				Object.assign(project, data);
				return project;
			},
			async delete({ where }) {
				const index = projects.findIndex((entry) => entry.id === where.id);
				projects.splice(index, 1);
				const projectDocuments = new Set(
					documents.filter(({ projectId: parentId }) => parentId === where.id).map(({ id }) => id),
				);
				for (let documentIndex = documents.length - 1; documentIndex >= 0; documentIndex -= 1) {
					if (documents[documentIndex].projectId === where.id) documents.splice(documentIndex, 1);
				}
				const projectBranches = new Set(
					branches.filter(({ documentId: parentId }) => projectDocuments.has(parentId)).map(({ id }) => id),
				);
				for (let branchIndex = branches.length - 1; branchIndex >= 0; branchIndex -= 1) {
					if (projectBranches.has(branches[branchIndex].id)) branches.splice(branchIndex, 1);
				}
				for (let commitIndex = commits.length - 1; commitIndex >= 0; commitIndex -= 1) {
					if (projectBranches.has(commits[commitIndex].branchId)) commits.splice(commitIndex, 1);
				}
			},
		},
		document: {
			async findMany({ where }) {
				return documents.filter((document) => document.projectId === where.projectId);
			},
			async findFirst({ where }) {
				const document = documents.find((entry) => entry.id === where.id);
				const project = projects.find((entry) => entry.id === document?.projectId);
				if (!document || !project || project.ownerId !== where.project.is.ownerId) return null;
				return document;
			},
			async create({ data }) {
				if (documents.some((document) => document.projectId === data.projectId && document.name === data.name)) {
					throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
				}
				const document = { id: `document-${documents.length}`, updatedAt: new Date(), ...data };
				documents.push(document);
				return document;
			},
			async update({ where, data }) {
				const document = documents.find((entry) => entry.id === where.id);
				Object.assign(document, data);
				return document;
			},
			async updateManyAndReturn({ where, data }) {
				const document = documents.find((entry) => entry.id === where.id);
				if (!document || (where.updatedAt
					&& document.updatedAt.getTime() !== where.updatedAt.getTime())) {
					return [];
				}
				Object.assign(document, data, {
					updatedAt: new Date(document.updatedAt.getTime() + 1000),
				});
				return [document];
			},
			async delete({ where }) {
				const index = documents.findIndex((entry) => entry.id === where.id);
				documents.splice(index, 1);
			},
		},
		branch: {
			async findMany({ where }) {
				return branches
					.filter((branch) => where.documentId?.in
						? where.documentId.in.includes(branch.documentId)
						: branch.documentId === where.documentId)
					.filter((branch) => where.archivedAt === null
						? branch.archivedAt == null
						: where.archivedAt?.not === null ? Boolean(branch.archivedAt) : true)
					.map((branch) => ({
						...branch,
						headCommit: relationCommit(branch.headCommitId),
						createdFromCommit: relationCommit(branch.createdFromCommitId),
						createdFromBranch: branches.find(({ id }) => id === branch.createdFromBranchId) ?? null,
					}));
			},
			async findFirst({ where, include }) {
				const branch = branches.find((entry) => (!where.id || entry.id === where.id)
					&& (!where.documentId || entry.documentId === where.documentId)
					&& (!where.name || entry.name === where.name)
					&& (where.archivedAt === undefined || (where.archivedAt === null
						? entry.archivedAt == null
						: Boolean(entry.archivedAt)))) ?? null;
				if (!branch) return null;
				return include?.headCommit
					? { ...branch, headCommit: relationCommit(branch.headCommitId) }
					: branch;
			},
			async create({ data }) {
				if (branches.some((branch) => branch.documentId === data.documentId && branch.name === data.name)) {
					throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
				}
				const branch = {
					id: `00000000-0000-4000-8000-${String(branches.length + 1).padStart(12, '0')}`,
					updatedAt: new Date('2026-03-01T00:00:00.000Z'),
					...data,
				};
				branches.push(branch);
				return {
					...branch,
					headCommit: relationCommit(branch.headCommitId),
					createdFromCommit: relationCommit(branch.createdFromCommitId),
					createdFromBranch: branches.find(({ id }) => id === branch.createdFromBranchId) ?? null,
				};
			},
			async update({ where, data }) {
				const branch = branches.find((entry) => entry.id === where.id);
				if (!branch) return null;
				if (branches.some((entry) => entry.id !== branch.id
					&& entry.documentId === branch.documentId && entry.name === data.name)) {
					throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
				}
				Object.assign(branch, data);
				return branch;
			},
			async updateManyAndReturn({ where, data }) {
				const branch = branches.find((entry) => entry.id === where.id
					&& entry.updatedAt.getTime() === where.updatedAt.getTime());
				if (!branch) return [];
				Object.assign(branch, data);
				return [branch];
			},
			async updateMany({ where, data }) {
				const branch = branches.find((entry) => entry.id === where.id && entry.headCommitId === where.headCommitId);
				if (!branch) return { count: 0 };
				Object.assign(branch, data);
				return { count: 1 };
			},
			async delete({ where }) {
				const index = branches.findIndex((entry) => entry.id === where.id);
				if (index < 0) return null;
				branches.splice(index, 1);
				for (let commitIndex = commits.length - 1; commitIndex >= 0; commitIndex -= 1) {
					if (commits[commitIndex].branchId === where.id) commits.splice(commitIndex, 1);
				}
			},
		},
		commit: {
			async findMany({ where }) {
				return commits
					.filter((commit) => where.branchId?.in
						? where.branchId.in.includes(commit.branchId)
						: commit.branchId === where.branchId)
					.sort((left, right) => right.createdAt - left.createdAt)
					.map((commit) => ({
						...commit,
						branch: { name: branches.find(({ id }) => id === commit.branchId).name },
					}));
			},
			async findFirst({ where }) {
				const commit = commits.find((entry) => entry.id === where.id);
				const branch = branches.find((entry) => entry.id === commit?.branchId);
				if (!commit
					|| branch?.documentId !== where.branch.is.documentId
					|| (where.branch.is.name && branch.name !== where.branch.is.name)) return null;
				return { ...commit, branch: { id: branch.id, name: branch.name } };
			},
			async create({ data }) {
				const commit = {
					id: `00000000-0000-4000-8000-${String(commits.length + 1).padStart(12, '0')}`,
					createdAt: new Date(),
					...data,
				};
				commits.push(commit);
				return commit;
			},
			async deleteMany({ where }) {
				const branchIds = new Set(where.branchId.in);
				const deletedIds = new Set(
					commits.filter(({ branchId }) => branchIds.has(branchId)).map(({ id }) => id),
				);
				for (let index = commits.length - 1; index >= 0; index -= 1) {
					if (deletedIds.has(commits[index].id)) commits.splice(index, 1);
				}
				return { count: deletedIds.size };
			},
			async delete({ where }) {
				const index = commits.findIndex((entry) => entry.id === where.id);
				if (index < 0) return null;
				commits.splice(index, 1);
			},
		},
		catchItem: {
			async findMany({ where }) {
				return catchItems
					.filter((item) => item.userId === where.userId && item.expiresAt > where.expiresAt.gt)
					.sort((left, right) => right.createdAt - left.createdAt || right.id.localeCompare(left.id));
			},
			async count({ where }) {
				return catchItems.filter((item) => item.userId === where.userId && item.expiresAt > where.expiresAt.gt).length;
			},
			async create({ data }) {
				const item = {
					id: `00000000-0000-4000-8000-${String(catchItems.length + 1).padStart(12, '0')}`,
					...data,
				};
				catchItems.push(item);
				return item;
			},
			async deleteMany({ where }) {
				const index = catchItems.findIndex((item) => item.id === where.id && item.userId === where.userId);
				if (index < 0) return { count: 0 };
				catchItems.splice(index, 1);
				return { count: 1 };
			},
		},
	};
	function relationCommit(commitId) {
		const commit = commits.find((entry) => entry.id === commitId);
		if (!commit) return null;
		const branch = branches.find(({ id }) => id === commit.branchId);
		return { ...commit, branch: { id: branch.id, name: branch.name } };
	}

	const reset = () => {
		contentValues.clear();
		const updatedAt = new Date('2026-01-01T00:00:00.000Z');
		const firstDraftHash = hashContent('first draft');
		const olderContentHash = hashContent('older content');
		const privateContentHash = hashContent('secret');
		contentValues.set(`${userOne}:${firstDraftHash}`, 'first draft');
		contentValues.set(`${userOne}:${olderContentHash}`, 'older content');
		contentValues.set(`${userTwo}:${privateContentHash}`, 'secret');
		projects.splice(0, projects.length,
			{ id: projectId, ownerId: userOne, name: 'Project one', description: null, createdAt: new Date() },
			{ id: otherProjectId, ownerId: userTwo, name: 'Project two', description: null, createdAt: new Date() });
		documents.splice(0, documents.length,
			{ id: documentId, projectId, name: 'Design', draftContentHash: firstDraftHash, updatedAt },
			{ id: otherDocumentId, projectId: otherProjectId, name: 'Private', draftContentHash: privateContentHash, updatedAt });
		branches.splice(0, branches.length,
			{ id: branchId, documentId, name: 'main', draftContentHash: firstDraftHash, updatedAt, headCommitId: initialCommitId },
			{ id: otherBranchId, documentId: otherDocumentId, name: 'main', draftContentHash: privateContentHash, updatedAt, headCommitId: otherCommitId });
		commits.splice(0, commits.length,
			{
				id: initialCommitId,
				branchId,
				contentHash: firstDraftHash,
				hash: 'b500263e8e0ccbe3979fa5b5d093ace4bfcb7c55fbd5d50cfd6d32726830efaf',
				message: 'Initial commit',
				authorId: userOne,
				authorName: 'Test Author',
				firstParentId: earlierCommitId,
				secondParentId: null,
				createdAt: new Date('2026-02-01T00:00:00.000Z'),
			},
			{
				id: earlierCommitId,
				branchId,
				contentHash: olderContentHash,
				hash: '56dca43205cd394ca8418f4e32d196eddc1e7298f51911ebab688efb580d5230',
				message: 'Older state',
				authorId: userOne,
				authorName: 'Test Author',
				firstParentId: null,
				secondParentId: null,
				createdAt: new Date('2026-01-01T00:00:00.000Z'),
			},
			{
				id: otherCommitId,
				branchId: otherBranchId,
				contentHash: privateContentHash,
				hash: 'secret-hash',
				message: 'Private commit',
				authorId: userTwo,
				authorName: 'Other Author',
				firstParentId: null,
				secondParentId: null,
				createdAt: new Date('2026-01-01T00:00:00.000Z'),
			});
		catchItems.splice(0, catchItems.length);
	};
	reset();

	return { prisma, projects, documents, branches, commits, catchItems, redis, reset };
}
