import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { createClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';
import { recordExternalTiming } from '../lib/requestTiming.js';

export const CONTENT_BUCKET = process.env.SUPABASE_STORAGE_BUCKET?.trim() || 'varient-content';
let storageClient;

function getStorageClient() {
	if (storageClient) return storageClient;
	const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
	if (!key) throw new Error('SUPABASE_SERVICE_ROLE_KEY is required for private content storage.');
	if (!key.startsWith('sb_secret_') && !key.startsWith('eyJ')) {
		throw new Error('SUPABASE_SERVICE_ROLE_KEY must be a Supabase secret key or legacy service_role key, not a publishable/anon key.');
	}
	storageClient = createClient(env.supabaseUrl, key, {
		auth: { autoRefreshToken: false, persistSession: false },
	});
	return storageClient;
}

export function hashContent(content) {
	return createHash('sha256').update(content, 'utf8').digest('hex');
}

function contentPath(ownerId, hash) {
	return `${ownerId}/${hash}.md`;
}

export async function storeContent(ownerId, content) {
	const hash = hashContent(content);
	const startedAt = performance.now();
	try {
		const { error } = await getStorageClient().storage.from(CONTENT_BUCKET).upload(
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
	const startedAt = performance.now();
	try {
		const { data, error } = await getStorageClient().storage.from(CONTENT_BUCKET).download(contentPath(ownerId, hash));
		if (error) throw new Error(`Unable to load document content: ${error.message}`);
		const content = await data.text();
		if (hashContent(content) !== hash) throw new Error('Stored document content failed its SHA-256 check.');
		return content;
	} finally {
		recordExternalTiming('storage', performance.now() - startedAt);
	}
}
