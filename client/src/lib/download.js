import { parseMarkdownPreview, sanitizeMarkdownHref } from './markdownPreview.js';

export function downloadMarkdown(name, content) {
	const blob = new Blob([content ?? ''], { type: 'text/markdown;charset=utf-8' });
	const url = URL.createObjectURL(blob);
	const link = window.document.createElement('a');
	link.href = url;
	link.download = `${name.replace(/[\\/:*?"<>|]/g, '_') || 'document'}.md`;
	link.click();
	window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeHtml(value) {
	return String(value)
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&#39;');
}

function renderInlineForPrint(text) {
	const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
	return text.split(pattern).map((part) => {
		if (part.startsWith('**') && part.endsWith('**')) return `<strong>${escapeHtml(part.slice(2, -2))}</strong>`;
		if (part.startsWith('*') && part.endsWith('*')) return `<em>${escapeHtml(part.slice(1, -1))}</em>`;
		if (part.startsWith('`') && part.endsWith('`')) return `<code>${escapeHtml(part.slice(1, -1))}</code>`;
		const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
		if (link) {
			const href = sanitizeMarkdownHref(link[2]);
			return href
				? `<a href="${escapeHtml(href)}">${escapeHtml(link[1])}</a>`
				: escapeHtml(link[1]);
		}
		return escapeHtml(part);
	}).join('');
}

export function downloadPdf(name, content) {
	const safeName = name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'document';
	const blocks = parseMarkdownPreview(content ?? '').map((block) => {
		if (block.type === 'heading') return `<h${block.level}>${renderInlineForPrint(block.text)}</h${block.level}>`;
		if (block.type === 'code') return `<pre><code>${escapeHtml(block.text)}</code></pre>`;
		if (block.type === 'list') return `<ul>${block.items.map((item) => `<li>${renderInlineForPrint(item)}</li>`).join('')}</ul>`;
		return `<p>${renderInlineForPrint(block.text)}</p>`;
	}).join('\n');
	const printWindow = window.open('', '_blank');
	if (!printWindow) return false;
	printWindow.document.open();
	printWindow.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(safeName)}.pdf</title><style>
		@page{margin:20mm}body{max-width:760px;margin:0 auto;color:#171717;font:11pt/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;overflow-wrap:anywhere}
		h1,h2,h3,h4,h5,h6{line-height:1.25;margin:1.5em 0 .5em}p,ul,pre{margin:.8em 0}pre{padding:12px;background:#f2f2f2;white-space:pre-wrap;font:9pt/1.5 ui-monospace,monospace}code{font-family:ui-monospace,monospace}a{color:#174ea6;text-decoration:underline}
	</style></head><body>${blocks}</body></html>`);
	printWindow.document.close();
	window.setTimeout(() => {
		if (printWindow.closed) return;
		printWindow.focus();
		printWindow.print();
	}, 250);
	return true;
}

export function downloadBlob(filename, blob) {
	const url = URL.createObjectURL(blob);
	const link = window.document.createElement('a');
	link.href = url;
	link.download = filename;
	link.click();
	window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
