import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, beforeEach, test } from 'node:test';
import { createApp } from '../src/app.js';

const userOne = 'user-one';
const userTwo = 'user-two';
const projectId = '8d735e72-743d-436d-af40-ae13a4c11111';
const otherProjectId = 'c3d96e8f-909d-4c3a-a579-282450121111';
const documentId = '827ed857-b51d-4881-89b2-0ae9ce911111';
const otherDocumentId = '36cf6217-e3b7-4e31-bd18-60e8fd421111';

let server;
let baseUrl;
let store;

before(async () => {
	store = createMemoryPrisma();
	const app = createApp({
		prismaClient: store.prisma,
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
	assert.equal(store.documents.find(({ id }) => id === documentId).draftContent, 'newer draft');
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
	const expectedUpdatedAt = store.documents.find(({ id }) => id === documentId).updatedAt.toISOString();
	const response = await request(`/api/v1/documents/${documentId}/commits`, {
		method: 'POST',
		userId: userOne,
		body: { message: 'Save draft', expectedUpdatedAt },
	});

	assert.equal(response.status, 201);
	const { commit, branch, document } = await response.json();
	assert.equal(commit.content, 'first draft');
	assert.equal(commit.hash, 'b500263e8e0ccbe3979fa5b5d093ace4bfcb7c55fbd5d50cfd6d32726830efaf');
	assert.equal(commit.message, 'Save draft');
	assert.equal(commit.authorId, userOne);
	assert.equal(commit.authorName, 'Test Author');
	assert.equal(commit.firstParentId, 'initial-commit');
	assert.equal(commit.secondParentId, null);
	assert.equal(branch.name, 'main');
	assert.equal(branch.headCommitId, commit.id);
	assert.notEqual(document.updatedAt, expectedUpdatedAt);
});

test('DELETE /api/v1/projects/:projectId deletes owned project and cascades documents', async () => {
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

	response = await request(`/api/v1/documents/${documentId}`, {
		method: 'PATCH',
		userId: userTwo,
		body: { content: 'unauthorized', expectedUpdatedAt: updated.updatedAt },
	});
	assert.equal(response.status, 404);
	assert.equal(store.documents.find(({ id }) => id === documentId).draftContent, 'approved');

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

test('project and document endpoints require authentication and validate UUIDs', async () => {
	const paths = [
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

function createMemoryPrisma() {
	const projects = [];
	const documents = [];
	const branches = [];
	const commits = [];
	const projectMatches = (project, where = {}) =>
		(!where.id || project.id === where.id)
		&& (!where.ownerId || project.ownerId === where.ownerId);

	const prisma = {
		async $transaction(callback) {
			return callback(prisma);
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
				for (let documentIndex = documents.length - 1; documentIndex >= 0; documentIndex -= 1) {
					if (documents[documentIndex].projectId === where.id) documents.splice(documentIndex, 1);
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
				if (!document || document.updatedAt.getTime() !== where.updatedAt.getTime()) {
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
			async findFirst({ where }) {
				return branches.find((branch) => branch.documentId === where.documentId && branch.name === where.name) ?? null;
			},
			async updateMany({ where, data }) {
				const branch = branches.find((entry) => entry.id === where.id && entry.headCommitId === where.headCommitId);
				if (!branch) return { count: 0 };
				Object.assign(branch, data);
				return { count: 1 };
			},
		},
		commit: {
			async create({ data }) {
				const commit = { id: `commit-${commits.length}`, createdAt: new Date(), ...data };
				commits.push(commit);
				return commit;
			},
		},
	};

	const reset = () => {
		const updatedAt = new Date('2026-01-01T00:00:00.000Z');
		projects.splice(0, projects.length,
			{ id: projectId, ownerId: userOne, name: 'Project one', description: null, createdAt: new Date() },
			{ id: otherProjectId, ownerId: userTwo, name: 'Project two', description: null, createdAt: new Date() });
		documents.splice(0, documents.length,
			{ id: documentId, projectId, name: 'Design', draftContent: 'first draft', updatedAt },
			{ id: otherDocumentId, projectId: otherProjectId, name: 'Private', draftContent: 'secret', updatedAt });
		branches.splice(0, branches.length,
			{ id: 'branch-main', documentId, name: 'main', headCommitId: 'initial-commit' },
			{ id: 'branch-other-main', documentId: otherDocumentId, name: 'main', headCommitId: 'other-initial-commit' });
		commits.splice(0, commits.length,
			{ id: 'initial-commit', branchId: 'branch-main', content: 'first draft' },
			{ id: 'other-initial-commit', branchId: 'branch-other-main', content: 'secret' });
	};
	reset();

	return { prisma, projects, documents, branches, commits, reset };
}
