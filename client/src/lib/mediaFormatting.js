export const MAX_MEDIA_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_CATCH_MEDIA_PER_ITEM = 5;
export const CATCH_MEDIA_PRUNE_GRACE_MS = 2 * 60 * 60 * 1000;

const MEDIA_REFERENCE_PATTERN = /!\[([^\]]*)\]\(varient-media:([^\s)]+)\)/g;

export function getMediaKind(mimeType = '') {
	if (mimeType.startsWith('image/')) return 'image';
	if (mimeType.startsWith('audio/')) return 'audio';
	if (mimeType.startsWith('video/')) return 'video';
	return null;
}

export function createMediaObjectId(cryptoApi = globalThis.crypto) {
	if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID();
	const bytes = new Uint8Array(16);
	if (typeof cryptoApi?.getRandomValues === 'function') {
		cryptoApi.getRandomValues(bytes);
	} else {
		for (let index = 0; index < bytes.length; index += 1) {
			bytes[index] = Math.floor(Math.random() * 256);
		}
	}
	bytes[6] = (bytes[6] & 0x0f) | 0x40;
	bytes[8] = (bytes[8] & 0x3f) | 0x80;
	const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function shouldPruneCatchMedia(object, ownerId, activePaths, now = Date.now()) {
	if (!object || object.id === null || activePaths.has(`${ownerId}/catch/${object.name}`)) return false;
	const createdAt = Date.parse(object.created_at ?? '');
	return Number.isFinite(createdAt) && now - createdAt >= CATCH_MEDIA_PRUNE_GRACE_MS;
}

export function createMediaReference(fileName, path, mimeType, options = {}) {
	const kind = getMediaKind(mimeType);
	if (!kind || !path) throw new Error('Unsupported media file.');
	const alt = fileName.replace(/[\[\]()\\\r\n]/g, ' ').trim() || 'Media attachment';
	const params = new URLSearchParams({ type: mimeType });
	const width = Number(options.width);
	if (Number.isFinite(width) && width >= 20 && width <= 100 && width !== 100) {
		params.set('width', String(Math.round(width)));
	}
	if (typeof options.caption === 'string' && options.caption.trim()) {
		params.set('caption', options.caption.trim());
	}
	return `![${alt}](varient-media:${encodeURIComponent(path)}?${params.toString()})`;
}

export function getMediaReferences(content = '') {
	const references = [];
	for (const match of content.matchAll(MEDIA_REFERENCE_PATTERN)) {
		const [encodedPath, query = ''] = match[2].split('?', 2);
		let path;
		try {
			path = decodeURIComponent(encodedPath);
		} catch {
			continue;
		}
		if (!path || path.startsWith('/') || path.split('/').includes('..')) continue;
		const mimeType = new URLSearchParams(query).get('type') || '';
		const kind = getMediaKind(mimeType);
		const params = new URLSearchParams(query);
		const parsedWidth = Number(params.get('width'));
		const width = Number.isFinite(parsedWidth) && parsedWidth >= 20 && parsedWidth <= 100 ? parsedWidth : 100;
		const caption = params.get('caption') || '';
		if (kind) references.push({ alt: match[1], path, mimeType, kind, width, caption, source: match[0] });
	}
	return references;
}

export function removeMediaReferences(content = '') {
	return content.replace(MEDIA_REFERENCE_PATTERN, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}