import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { createClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';
import { recordExternalTiming } from '../lib/requestTiming.js';

export const CONTENT_BUCKET = process.env.SUPABASE_STORAGE_BUCKET?.trim() || 'varient-content';
let serviceClient;
let contentStorageAdapter = null;

export function setContentStorageAdapter(adapter = null) {
	contentStorageAdapter = adapter;
}

export function getServiceSupabaseClient() {
	if (serviceClient) return serviceClient;
	const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
	if (!key) throw new Error('SUPABASE_SERVICE_ROLE_KEY is required for private content storage.');
	if (!key.startsWith('sb_secret_') && !key.startsWith('eyJ')) {
		throw new Error('SUPABASE_SERVICE_ROLE_KEY must be a Supabase secret key or legacy service_role key, not a publishable/anon key.');
	}
	serviceClient = createClient(env.supabaseUrl, key, {
		auth: { autoRefreshToken: false, persistSession: false },
	});
	return serviceClient;
}

export function hashContent(content) {
	return createHash('sha256').update(content, 'utf8').digest('hex');
}

function contentPath(ownerId, hash) {
	return `${ownerId}/${hash}.md`;
}

export async function storeContent(ownerId, content) {
	if (contentStorageAdapter) return contentStorageAdapter.storeContent(ownerId, content);
	const hash = hashContent(content);
	const startedAt = performance.now();
	try {
		const { error } = await getServiceSupabaseClient().storage.from(CONTENT_BUCKET).upload(
			contentPath(ownerId, hash), Buffer.from(content, 'utf8'),
			{ contentType: 'text/markdown; charset=utf-8', upsert: true },
		);
		if (error) throw new Error(`Unable to store document content: ${error.message}`);
		return hash;
	} finally {
		recordExternalTiming('storage', performance.now() - startedAt);
	}
}

export async function readContent(ownerId, hash) {
	if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) {
		throw new Error('Document content hash is missing or invalid.');
	}
	if (contentStorageAdapter) {
		const content = await contentStorageAdapter.readContent(ownerId, hash);
		if (hashContent(content) !== hash) throw new Error('Stored document content failed its SHA-256 check.');
		return content;
	}
	const startedAt = performance.now();
	try {
		const { data, error } = await getServiceSupabaseClient().storage.from(CONTENT_BUCKET).download(contentPath(ownerId, hash));
		if (error) throw new Error(`Unable to load document content: ${error.message}`);
		const content = await data.text();
		if (hashContent(content) !== hash) throw new Error('Stored document content failed its SHA-256 check.');
		return content;
	} finally {
		recordExternalTiming('storage', performance.now() - startedAt);
	}
}

export async function createAvatarSignedUrl(ownerId) {
	const startedAt = performance.now();
	try {
		const { data, error } = await getServiceSupabaseClient()
			.storage.from(CONTENT_BUCKET)
			.createSignedUrl(`${ownerId}/avatar`, 60 * 60);
		if (error) throw new Error(`Unable to create avatar download URL: ${error.message}`);
		return data.signedUrl;
	} finally {
		recordExternalTiming('storage', performance.now() - startedAt);
	}
}

export async function readUserAvatar(ownerId) {
	const startedAt = performance.now();
	try {
		const { data, error } = await getServiceSupabaseClient()
			.storage.from(CONTENT_BUCKET)
			.download(`${ownerId}/avatar`);
		if (error) throw new Error(`Unable to load the profile image for export: ${error.message}`);
		return {
			contentType: data.type || 'application/octet-stream',
			contentBase64: Buffer.from(await data.arrayBuffer()).toString('base64'),
		};
	} finally {
		recordExternalTiming('storage', performance.now() - startedAt);
	}
}

export async function removeUserStorageObjects(ownerId) {
	const startedAt = performance.now();
	try {
		const bucket = getServiceSupabaseClient().storage.from(CONTENT_BUCKET);
		const paths = [];
		await collectObjectPaths(bucket, ownerId, paths, 0);
		for (let index = 0; index < paths.length; index += 100) {
			const { error } = await bucket.remove(paths.slice(index, index + 100));
			if (error) throw new Error(`Unable to remove private user files: ${error.message}`);
		}
	} finally {
		recordExternalTiming('storage', performance.now() - startedAt);
	}
}

async function collectObjectPaths(bucket, folder, paths, depth) {
	if (depth > 8) throw new Error('User Storage folder nesting exceeds the deletion safety limit.');
	const pageSize = 1000;
	for (let offset = 0; ; offset += pageSize) {
		const { data, error } = await bucket.list(folder, { limit: pageSize, offset });
		if (error) throw new Error(`Unable to list private user files: ${error.message}`);
		for (const item of data) {
			const path = `${folder}/${item.name}`;
			if (item.id === null && item.metadata === null) {
				await collectObjectPaths(bucket, path, paths, depth + 1);
			} else {
				paths.push(path);
			}
		}
		if (data.length < pageSize) break;
	}
}

export async function deleteSupabaseAuthUser(userId) {
	const { error } = await getServiceSupabaseClient().auth.admin.deleteUser(userId);
	if (error) throw new Error(`Application data was removed, but Supabase Auth could not delete the account: ${error.message}`);
}
