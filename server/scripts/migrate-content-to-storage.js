import { createHash } from 'node:crypto';
import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import { env } from '../src/config/env.js';

const bucket = process.env.SUPABASE_STORAGE_BUCKET?.trim() || 'varient-content';
const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
if (!key) throw new Error('Set SUPABASE_SERVICE_ROLE_KEY in the project root .env.local first.');
if (!key.startsWith('sb_secret_') && !key.startsWith('eyJ')) {
	throw new Error('SUPABASE_SERVICE_ROLE_KEY must be a Supabase secret key or legacy service_role key, not a publishable/anon key.');
}

const storage = createClient(env.supabaseUrl, key, {
	auth: { autoRefreshToken: false, persistSession: false },
}).storage.from(bucket);
const pool = new pg.Pool({ connectionString: env.databaseUrl });

function digest(content) {
	return createHash('sha256').update(content, 'utf8').digest('hex');
}

async function migrateRows({ select, update, label }) {
	const { rows } = await pool.query(select);
	let migrated = 0;
	for (const row of rows) {
		const existing = row.content;
		if (/^[a-f0-9]{64}$/.test(existing)) {
			const { data, error } = await storage.download(`${row.owner_id}/${existing}.md`);
			if (!error && data && digest(await data.text()) === existing) continue;
		}

		const hash = digest(existing);
		const { error } = await storage.upload(
			`${row.owner_id}/${hash}.md`,
			Buffer.from(existing, 'utf8'),
			{ contentType: 'text/markdown; charset=utf-8', upsert: true },
		);
		if (error) throw new Error(`${label} ${row.id}: upload failed: ${error.message}`);

		const { data: stored, error: downloadError } = await storage.download(`${row.owner_id}/${hash}.md`);
		if (downloadError || !stored || digest(await stored.text()) !== hash) {
			throw new Error(`${label} ${row.id}: uploaded file did not pass SHA-256 verification.`);
		}
		await pool.query(update, [hash, row.id]);
		migrated += 1;
	}
	console.log(`${label}: ${migrated} row(s) migrated; ${rows.length - migrated} already migrated.`);
}

async function migrateCommitRows() {
	const { rows } = await pool.query(`
		SELECT c.id, p.owner_id, c.content
		FROM commits c
		JOIN branches b ON b.id = c.branch_id
		JOIN documents d ON d.id = b.document_id
		JOIN projects p ON p.id = d.project_id
		ORDER BY c.id
	`);
	const hashes = [];
	for (const row of rows) {
		if (/^[a-f0-9]{64}$/.test(row.content)) {
			const { data, error } = await storage.download(`${row.owner_id}/${row.content}.md`);
			if (!error && data && digest(await data.text()) === row.content) {
				hashes.push({ id: row.id, hash: row.content });
				continue;
			}
		}
		const hash = digest(row.content);
		const path = `${row.owner_id}/${hash}.md`;
		const { error } = await storage.upload(path, Buffer.from(row.content, 'utf8'), {
			contentType: 'text/markdown; charset=utf-8',
			upsert: true,
		});
		if (error) throw new Error(`Commit ${row.id}: upload failed: ${error.message}`);
		const { data, error: downloadError } = await storage.download(path);
		if (downloadError || !data || digest(await data.text()) !== hash) {
			throw new Error(`Commit ${row.id}: uploaded file did not pass SHA-256 verification.`);
		}
		hashes.push({ id: row.id, hash });
	}

	const connection = await pool.connect();
	try {
		await connection.query('BEGIN');
		await connection.query('ALTER TABLE commits DISABLE TRIGGER commits_immutable');
		for (const { id, hash } of hashes) {
			await connection.query('UPDATE commits SET content = $1 WHERE id = $2', [hash, id]);
		}
		await connection.query('ALTER TABLE commits ENABLE TRIGGER commits_immutable');
		await connection.query('COMMIT');
	} catch (error) {
		await connection.query('ROLLBACK');
		throw new Error(`Commit snapshots were uploaded but not switched to hashes in Postgres: ${error.message}`);
	} finally {
		connection.release();
	}

	const migrated = rows.filter((row) => !/^[a-f0-9]{64}$/.test(row.content)).length;
	console.log(`Commit snapshots: ${migrated} row(s) migrated; ${rows.length - migrated} already migrated.`);
}

try {
	await migrateRows({
		label: 'Document drafts',
		select: `SELECT d.id, p.owner_id, d.draft_content AS content FROM documents d JOIN projects p ON p.id = d.project_id ORDER BY d.id`,
		update: 'UPDATE documents SET draft_content = $1 WHERE id = $2',
	});
	await migrateRows({
		label: 'Branch drafts',
		select: `SELECT b.id, p.owner_id, b.draft_content AS content FROM branches b JOIN documents d ON d.id = b.document_id JOIN projects p ON p.id = d.project_id ORDER BY b.id`,
		update: 'UPDATE branches SET draft_content = $1 WHERE id = $2',
	});
	await migrateCommitRows();
	console.log('Backfill complete. Database content columns now contain SHA-256 hashes, not document text.');
} finally {
	await pool.end();
}
