export function downloadMarkdown(name, content) {
	const blob = new Blob([content ?? ''], { type: 'text/markdown;charset=utf-8' });
	const url = URL.createObjectURL(blob);
	const link = window.document.createElement('a');
	link.href = url;
	link.download = `${name.replace(/[\\/:*?"<>|]/g, '_') || 'document'}.md`;
	link.click();
	window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadBlob(filename, blob) {
	const url = URL.createObjectURL(blob);
	const link = window.document.createElement('a');
	link.href = url;
	link.download = filename;
	link.click();
	window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
