export function draftKey(userId, documentId, branchName = 'main') {
	return `varient:draft:${userId}:${documentId}:${branchName}`;
}

export function readLocalDraft(key) {
	const stored = window.localStorage.getItem(key);
	return stored ? JSON.parse(stored) : null;
}

export function writeLocalDraft(key, draft) {
	window.localStorage.setItem(key, JSON.stringify(draft));
}

export function clearLocalDraft(key) {
	window.localStorage.removeItem(key);
}

export function readEditorSettings(userId) {
	const stored = window.localStorage.getItem(`varient:editor-settings:${userId}`);
	const settings = stored ? JSON.parse(stored) : {};
	if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
		throw new Error('Stored editor settings are invalid.');
	}
	return settings;
}

export function writeEditorSettings(userId, settings) {
	window.localStorage.setItem(`varient:editor-settings:${userId}`, JSON.stringify(settings));
}
