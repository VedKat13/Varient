import { hashContent } from '../../src/services/contentStore.js';

export function createMemoryContentStorage() {
	const objects = new Map();
	return {
		adapter: {
			async storeContent(ownerId, content) {
				const hash = hashContent(content);
				objects.set(`${ownerId}:${hash}`, content);
				return hash;
			},
			async readContent(ownerId, hash) {
				const content = objects.get(`${ownerId}:${hash}`);
				if (content === undefined) throw new Error('Test content was not stored.');
				return content;
			},
		},
		store(ownerId, content) {
			const hash = hashContent(content);
			objects.set(`${ownerId}:${hash}`, content);
			return hash;
		},
	};
}