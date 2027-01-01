import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { after, before, test } from 'node:test';
import { createProfileRouter } from '../src/routes/profile.js';

let server;
let baseUrl;
let updatedProfile;
let avatarPath;
let deletedUser;

before(async () => {
	const app = express();
	app.use(express.json());
	app.use('/api/v1/profile', createProfileRouter({
		user: {
			async update({ where, data }) {
				updatedProfile = { id: where.id, ...data };
				if (Object.hasOwn(data, 'image')) avatarPath = data.image;
				return updatedProfile;
			},
			async findUnique() {
				return { image: avatarPath };
			},
		},
	}, (_request, _response, next) => {
		_request.user = { id: 'legacy-app-user', supabaseAuthId: 'existing-user' };
		next();
	}, {
		createAvatarSignedUrl: async (userId) => `https://signed.example/${userId}`,
		exportUserData: async (_prisma, userId, options) => ({
			accountId: userId,
			supabaseAuthId: options.supabaseAuthId,
		}),
		deleteUserAccount: async (_prisma, userId, options) => {
			deletedUser = { userId, supabaseAuthId: options.supabaseAuthId };
		},
	}));
	app.use((error, _request, response, _next) => {
		response.status(error.status ?? 500).json({
			error: { code: error.code ?? 'INTERNAL_ERROR', message: error.message },
		});
	});
	server = app.listen(0, '127.0.0.1');
	await once(server, 'listening');
	baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
	server.close();
	await once(server, 'close');
});

test('profile update persists validated names and the acknowledged update version', async () => {
	const response = await fetch(`${baseUrl}/api/v1/profile`, {
		method: 'PUT',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			firstName: '  Ada ',
			lastName: ' Lovelace  ',
			acknowledgedVersion: 'profile-names-2027-01',
		}),
	});

	assert.equal(response.status, 200);
	assert.equal(updatedProfile.id, 'legacy-app-user');
	assert.equal(updatedProfile.firstName, 'Ada');
	assert.equal(updatedProfile.lastName, 'Lovelace');
	assert.equal(updatedProfile.name, 'Ada Lovelace');
	assert.equal(updatedProfile.profileUpdateVersion, 'profile-names-2027-01');
	assert.equal((await response.json()).profileUpdateRequired, false);
});

test('profile update rejects missing required fields or an unacknowledged version', async () => {
	const response = await fetch(`${baseUrl}/api/v1/profile`, {
		method: 'PUT',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			firstName: 'Ada',
			lastName: 'Lovelace',
			acknowledgedVersion: 'outdated-version',
		}),
	});

	assert.equal(response.status, 400);
	assert.equal((await response.json()).error.code, 'PROFILE_UPDATE_ACK_REQUIRED');
});

test('avatar path is constrained to the authenticated user and signed for display', async () => {
	const invalidResponse = await fetch(`${baseUrl}/api/v1/profile/avatar`, {
		method: 'PUT',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ imagePath: 'another-user/avatar' }),
	});
	assert.equal(invalidResponse.status, 400);
	assert.equal((await invalidResponse.json()).error.code, 'INVALID_AVATAR_PATH');

	const saveResponse = await fetch(`${baseUrl}/api/v1/profile/avatar`, {
		method: 'PUT',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ imagePath: 'existing-user/avatar' }),
	});
	assert.equal(saveResponse.status, 200);
	assert.equal((await saveResponse.json()).avatarUrl, 'https://signed.example/existing-user');
	assert.equal(avatarPath, 'existing-user/avatar');

	const signResponse = await fetch(`${baseUrl}/api/v1/profile/avatar-url`);
	assert.deepEqual(await signResponse.json(), { avatarUrl: 'https://signed.example/existing-user' });
});

test('account export is private and not cacheable', async () => {
	const response = await fetch(`${baseUrl}/api/v1/profile/export`);
	assert.equal(response.status, 200);
	assert.match(response.headers.get('cache-control'), /private, no-store/);
	assert.match(response.headers.get('content-disposition'), /attachment/);
	assert.deepEqual(await response.json(), {
		accountId: 'legacy-app-user',
		supabaseAuthId: 'existing-user',
	});
});

test('display name update validates and persists in the application profile', async () => {
	const invalidResponse = await fetch(`${baseUrl}/api/v1/profile/display-name`, {
		method: 'PATCH',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ name: '   ' }),
	});
	assert.equal(invalidResponse.status, 400);
	assert.equal((await invalidResponse.json()).error.code, 'INVALID_DISPLAY_NAME');

	const response = await fetch(`${baseUrl}/api/v1/profile/display-name`, {
		method: 'PATCH',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ name: '  Ada Lovelace  ' }),
	});
	assert.equal(response.status, 200);
	assert.equal((await response.json()).profile.name, 'Ada Lovelace');
	assert.equal(updatedProfile.name, 'Ada Lovelace');
});

test('account deletion requires exact confirmation and invokes account cleanup', async () => {
	const unconfirmed = await fetch(`${baseUrl}/api/v1/profile`, {
		method: 'DELETE',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ confirmation: 'delete' }),
	});
	assert.equal(unconfirmed.status, 400);
	assert.equal((await unconfirmed.json()).error.code, 'DELETE_CONFIRMATION_REQUIRED');
	assert.equal(deletedUser, undefined);

	const confirmed = await fetch(`${baseUrl}/api/v1/profile`, {
		method: 'DELETE',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ confirmation: 'DELETE' }),
	});
	assert.equal(confirmed.status, 204);
	assert.deepEqual(deletedUser, {
		userId: 'legacy-app-user',
		supabaseAuthId: 'existing-user',
	});
});
