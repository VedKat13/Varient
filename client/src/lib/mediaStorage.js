import { supabase } from './supabase.js';
import {
	createMediaObjectId,
	getMediaKind,
	getMediaReferences,
	MAX_MEDIA_FILE_BYTES,
	shouldPruneCatchMedia,
} from './mediaFormatting.js';

const MEDIA_BUCKET = import.meta.env.VITE_SUPABASE_STORAGE_BUCKET || 'varient-content';
const SIGNED_URL_LIFETIME_SECONDS = 60 * 60;
const STORAGE_PAGE_SIZE = 1000;

export async function uploadMediaFile(file, ownerId, folder) {
	if (!ownerId) throw new Error('Sign in before adding media.');
	if (!getMediaKind(file.type)) throw new Error('Choose an image, audio, or video file.');
	if (file.size > MAX_MEDIA_FILE_BYTES) throw new Error('Media files must be 20 MB or smaller.');
	if (folder !== 'catch' && !/^documents\/[0-9a-f-]{36}$/i.test(folder)) {
		throw new Error('Invalid media folder.');
	}
	const extension = file.name.match(/\.[a-z0-9]{1,10}$/i)?.[0].toLowerCase() || '';
	const path = `${ownerId}/${folder}/${createMediaObjectId()}${extension}`;
	const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, file, {
		cacheControl: '3600',
		contentType: file.type,
		upsert: false,
	});
	if (error) throw new Error(`Unable to upload media: ${error.message}`);
	return path;
}

export async function createMediaSignedUrl(path) {
	const { data, error } = await supabase.storage.from(MEDIA_BUCKET).createSignedUrl(path, SIGNED_URL_LIFETIME_SECONDS);
	if (error) throw new Error(`Unable to open media: ${error.message}`);
	return data.signedUrl;
}

export async function removeCatchMediaReferences(content, ownerId) {
	if (!ownerId) return;
	const catchPrefix = `${ownerId}/catch/`;
	const paths = [...new Set(getMediaReferences(content)
		.map(({ path }) => path)
		.filter((path) => path.startsWith(catchPrefix) && path.slice(catchPrefix.length).length > 0 && !path.slice(catchPrefix.length).includes('/')))];
	if (!paths.length) return;
	const { error } = await supabase.storage.from(MEDIA_BUCKET).remove(paths);
	if (error) throw new Error(`Unable to remove media: ${error.message}`);
}

export async function pruneExpiredCatchMedia(ownerId, activeItems) {
	if (!ownerId) return;
	const activePaths = new Set(activeItems.flatMap((item) => getMediaReferences(item.content).map(({ path }) => path)));
	const storage = supabase.storage.from(MEDIA_BUCKET);
	const orphanedPaths = [];
	for (let offset = 0; ; offset += STORAGE_PAGE_SIZE) {
		const { data, error } = await storage.list(`${ownerId}/catch`, { limit: STORAGE_PAGE_SIZE, offset });
		if (error) throw new Error(`Unable to check expired Catch media: ${error.message}`);
		for (const object of data) {
			if (shouldPruneCatchMedia(object, ownerId, activePaths)) {
				orphanedPaths.push(`${ownerId}/catch/${object.name}`);
			}
		}
		if (data.length < STORAGE_PAGE_SIZE) break;
	}
	for (let index = 0; index < orphanedPaths.length; index += 100) {
		const { error } = await storage.remove(orphanedPaths.slice(index, index + 100));
		if (error) throw new Error(`Unable to remove expired Catch media: ${error.message}`);
	}
}