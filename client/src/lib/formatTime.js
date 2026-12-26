export function formatRelativeTime(input) {
	const date = input instanceof Date ? input : new Date(input);
	const diffSeconds = Math.round((Date.now() - date.getTime()) / 1000);
	if (Number.isNaN(diffSeconds)) return '';
	if (diffSeconds < 45) return 'just now';
	const diffMinutes = Math.round(diffSeconds / 60);
	if (diffMinutes < 60) return `${diffMinutes}m ago`;
	const diffHours = Math.round(diffMinutes / 60);
	if (diffHours < 24) return `${diffHours}h ago`;
	const diffDays = Math.round(diffHours / 24);
	if (diffDays < 30) return `${diffDays}d ago`;
	return date.toLocaleDateString();
}

export function shortHash(hash) {
	return (hash ?? '').trim().slice(0, 7);
}
