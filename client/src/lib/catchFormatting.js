const urlPattern = /https?:\/\/[^\s<>"']+/gi;
const trailingUrlPunctuation = /[.,!?;:]+$/;

export function splitCatchLinks(content) {
	const parts = [];
	let cursor = 0;
	for (const match of content.matchAll(urlPattern)) {
		const rawUrl = match[0];
		const trimmedUrl = rawUrl.replace(trailingUrlPunctuation, '');
		let safeUrl;
		try {
			const parsed = new URL(trimmedUrl);
			if (parsed.protocol === 'http:' || parsed.protocol === 'https:') safeUrl = parsed.href;
		} catch {
			// Invalid URL text stays plain text.
		}
		if (!safeUrl || !trimmedUrl) continue;
		const start = match.index;
		if (start > cursor) parts.push({ type: 'text', value: content.slice(cursor, start) });
		parts.push({ type: 'link', value: trimmedUrl, href: safeUrl });
		cursor = start + trimmedUrl.length;
	}
	if (cursor < content.length) parts.push({ type: 'text', value: content.slice(cursor) });
	return parts.length ? parts : [{ type: 'text', value: content }];
}

export function formatCatchCountdown(expiresAt, now = Date.now()) {
	const remainingSeconds = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 1000));
	const minutes = Math.floor(remainingSeconds / 60);
	const seconds = remainingSeconds % 60;
	return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
