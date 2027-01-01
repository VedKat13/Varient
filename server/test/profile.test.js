import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { after, before, test } from 'node:test';
import { createProfileRouter } from '../src/routes/profile.js';

let server;
let baseUrl;
let updatedProfile;

before(async () => {
	const app = express();
	app.use(express.json());
	app.use('/api/v1/profile', createProfileRouter({
		user: {
			async update({ where, data }) {
				updatedProfile = { id: where.id, ...data };
				return updatedProfile;
			},
		},
	}, (_request, _response, next) => {
		_request.user = { id: 'existing-user' };
		next();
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
	assert.equal(updatedProfile.id, 'existing-user');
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
