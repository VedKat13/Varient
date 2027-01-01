import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequireAuth } from '../src/middleware/requireAuth.js';

test('requireAuth maps verified legacy email to its existing application identity', async () => {
	const legacyUser = {
		id: 'legacy-user-id',
		name: 'Legacy User',
		email: 'person@example.com',
		emailVerified: false,
	};
	let updatedUser;
	const middleware = createRequireAuth({
		supabaseClient: {
			auth: {
				async getUser(token) {
					assert.equal(token, 'valid-access-token');
					return {
						data: {
							user: {
								id: 'supabase-user-id',
								email: 'PERSON@example.com',
								email_confirmed_at: '2026-01-01T00:00:00.000Z',
							},
						},
						error: null,
					};
				},
			},
		},
		prismaClient: {
			user: {
				async findMany({ where, take }) {
					assert.deepEqual(where.email, { equals: 'person@example.com', mode: 'insensitive' });
					assert.equal(take, 2);
					return [legacyUser];
				},
				async update({ where, data }) {
					assert.equal(where.id, legacyUser.id);
					updatedUser = { ...legacyUser, ...data };
					return updatedUser;
				},
			},
		},
	});
	const request = { get: () => 'Bearer valid-access-token' };
	const response = createResponse();
	let nextCalled = false;

	await middleware(request, response, () => { nextCalled = true; });

	assert.equal(response.statusCode, undefined);
	assert.equal(nextCalled, true);
	assert.equal(updatedUser.emailVerified, true);
	assert.equal(request.user.id, legacyUser.id);
	assert.equal(request.user.name, legacyUser.name);
});

test('requireAuth creates a local identity for a new verified Supabase user', async () => {
	let createdUser;
	const middleware = createRequireAuth({
		supabaseClient: {
			auth: {
				async getUser() {
					return {
						data: {
							user: {
								id: 'new-supabase-user',
								email: 'new@example.com',
								email_confirmed_at: '2026-01-01T00:00:00.000Z',
								user_metadata: { name: 'New User' },
							},
						},
						error: null,
					};
				},
			},
		},
		prismaClient: {
			user: {
				async findMany() { return []; },
				async upsert({ create }) {
					createdUser = create;
					return create;
				},
			},
		},
	});
	const request = { get: () => 'Bearer valid-access-token' };
	const response = createResponse();
	let nextCalled = false;

	await middleware(request, response, () => { nextCalled = true; });

	assert.equal(nextCalled, true);
	assert.deepEqual(createdUser, {
		id: 'new-supabase-user',
		name: 'New User',
		email: 'new@example.com',
		emailVerified: true,
		firstName: null,
		lastName: null,
		profileUpdateVersion: null,
	});
	assert.equal(request.user.id, 'new-supabase-user');
});

test('requireAuth blocks incomplete profiles but lets users read requirements and submit completion', async () => {
	const middleware = createRequireAuth({
		enforceProfileUpdate: true,
		supabaseClient: {
			auth: {
				async getUser() {
					return {
						data: {
							user: {
								id: 'existing-user',
								email: 'person@example.com',
								email_confirmed_at: '2026-01-01T00:00:00.000Z',
							},
						},
						error: null,
					};
				},
			},
		},
		prismaClient: {
			user: {
				async findMany() {
					return [{
						id: 'existing-user',
						name: 'Existing User',
						email: 'person@example.com',
						emailVerified: true,
						firstName: null,
						lastName: null,
						profileUpdateVersion: null,
					}];
				},
			},
		},
	});

	for (const originalUrl of ['/api/v1/projects', '/api/v1/me', '/api/v1/profile']) {
		const request = { get: () => 'Bearer profile-test-token', originalUrl };
		const response = createResponse();
		let nextCalled = false;
		await middleware(request, response, () => { nextCalled = true; });
		if (originalUrl === '/api/v1/projects') {
			assert.equal(response.statusCode, 428);
			assert.equal(response.body.error.code, 'PROFILE_UPDATE_REQUIRED');
			assert.deepEqual(response.body.error.details.fields, ['firstName', 'lastName']);
			assert.equal(nextCalled, false);
		} else {
			assert.equal(response.statusCode, undefined);
			assert.equal(nextCalled, true);
			assert.equal(request.user.profileUpdateRequired, true);
		}
	}
});

test('requireAuth rejects unverified emails without creating or migrating an identity', async () => {
	let userLookupCalled = false;
	const middleware = createRequireAuth({
		supabaseClient: {
			auth: {
				async getUser() {
					return {
						data: { user: { id: 'unverified-user', email: 'person@example.com' } },
						error: null,
					};
				},
			},
		},
		prismaClient: {
			user: {
				async findMany() { userLookupCalled = true; },
			},
		},
	});
	const request = { get: () => 'Bearer unverified-access-token' };
	const response = createResponse();

	await middleware(request, response, () => assert.fail('Unverified user must not pass authentication.'));

	assert.equal(response.statusCode, 403);
	assert.equal(response.body.error.code, 'EMAIL_NOT_VERIFIED');
	assert.equal(userLookupCalled, false);
});

test('requireAuth rejects missing and invalid bearer tokens', async () => {
	let authLookupCalled = false;
	const middleware = createRequireAuth({
		supabaseClient: {
			auth: {
				async getUser() {
					authLookupCalled = true;
					return { data: { user: null }, error: { status: 401 } };
				},
			},
		},
		prismaClient: { user: {} },
	});
	const missingTokenResponse = createResponse();
	await middleware({ get: () => undefined }, missingTokenResponse, () => assert.fail('Missing token must be rejected.'));
	assert.equal(missingTokenResponse.statusCode, 401);
	assert.equal(authLookupCalled, false);

	const invalidTokenResponse = createResponse();
	await middleware({ get: () => 'Bearer invalid-token' }, invalidTokenResponse, () => assert.fail('Invalid token must be rejected.'));
	assert.equal(invalidTokenResponse.statusCode, 401);
	assert.equal(authLookupCalled, true);
});

test('requireAuth stops ambiguous case-insensitive legacy email matches', async () => {
	const middleware = createRequireAuth({
		supabaseClient: {
			auth: {
				async getUser() {
					return {
						data: {
							user: {
								id: 'supabase-user-id',
								email: 'person@example.com',
								email_confirmed_at: '2026-01-01T00:00:00.000Z',
							},
						},
						error: null,
					};
				},
			},
		},
		prismaClient: {
			user: {
				async findMany() {
					return [{ id: 'legacy-one' }, { id: 'legacy-two' }];
				},
			},
		},
	});
	const request = { get: () => 'Bearer valid-access-token' };
	const response = createResponse();

	await middleware(request, response, () => assert.fail('Ambiguous legacy identity must not pass authentication.'));

	assert.equal(response.statusCode, 409);
	assert.equal(response.body.error.code, 'ACCOUNT_MIGRATION_AMBIGUOUS');
});

function createResponse() {
	return {
		statusCode: undefined,
		body: undefined,
		status(statusCode) {
			this.statusCode = statusCode;
			return this;
		},
		json(body) {
			this.body = body;
			return this;
		},
	};
}
