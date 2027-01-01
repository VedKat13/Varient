import { parseMarkdownPreview, sanitizeMarkdownHref } from './markdownPreview.js';
import { getMediaReferences } from './mediaFormatting.js';
import { createMediaSignedUrl } from './mediaStorage.js';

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

export async function downloadPdf(name, content) {
	const safeName = name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'document';
	const printWindow = window.open('', '_blank');
	if (!printWindow) return false;
	const objectUrls = [];
	const mediaHtml = new Map();
	const mediaReferences = getMediaReferences(content ?? '');
	for (const media of mediaReferences) {
		try {
			const signedUrl = await createMediaSignedUrl(media.path);
			const response = await fetch(signedUrl, { cache: 'no-store' });
			if (!response.ok) throw new Error('Media could not be loaded.');
			const objectUrl = URL.createObjectURL(await response.blob());
			objectUrls.push(objectUrl);
			const caption = escapeHtml(media.caption || media.alt);
			let output;
			if (media.kind === 'image') {
				output = `<figure class="document-media"><img src="${objectUrl}" alt="${escapeHtml(media.alt)}" style="width:${media.width}%"><figcaption>${caption}</figcaption></figure>`;
			} else if (media.kind === 'video') {
				output = `<figure class="document-media"><video controls preload="metadata" style="width:${media.width}%"><source src="${objectUrl}" type="${escapeHtml(media.mimeType)}"></video><figcaption>${caption}</figcaption></figure>`;
			} else {
				output = `<figure class="document-media"><audio controls preload="metadata"><source src="${objectUrl}" type="${escapeHtml(media.mimeType)}"></audio><figcaption>${caption}</figcaption></figure>`;
			}
			mediaHtml.set(escapeHtml(media.source), output);
		} catch {
			mediaHtml.set(escapeHtml(media.source), `<span class="media-error">Media unavailable: ${escapeHtml(media.alt)}</span>`);
		}
	}
	function renderTextWithMedia(text) {
		let preparedText = text;
		const replacements = [];
		mediaReferences.forEach((media, index) => {
			const source = escapeHtml(media.source);
			if (!mediaHtml.has(source)) return;
			const marker = `\uE000MEDIA${index}\uE001`;
			const position = preparedText.indexOf(media.source);
			if (position < 0) return;
			preparedText = `${preparedText.slice(0, position)}${marker}${preparedText.slice(position + media.source.length)}`;
			replacements.push({ marker, html: mediaHtml.get(source) });
		});
		let output = renderInlineForPrint(preparedText);
		for (const { marker, html } of replacements) output = output.replaceAll(marker, html);
		return output;
	}
	const blocks = parseMarkdownPreview(content ?? '').map((block) => {
		if (block.type === 'heading') return `<h${block.level}>${renderTextWithMedia(block.text)}</h${block.level}>`;
		if (block.type === 'code') return `<pre><code>${escapeHtml(block.text)}</code></pre>`;
		if (block.type === 'list') return `<ul>${block.items.map((item) => `<li>${renderTextWithMedia(item)}</li>`).join('')}</ul>`;
		return `<p>${renderTextWithMedia(block.text)}</p>`;
	}).join('\n');
	printWindow.document.open();
	printWindow.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(safeName)}.pdf</title><style>
		@page{margin:20mm}body{max-width:760px;margin:0 auto;color:#171717;font:11pt/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;overflow-wrap:anywhere}
		h1,h2,h3,h4,h5,h6{line-height:1.25;margin:1.5em 0 .5em}p,ul,pre,figure{margin:.8em 0}pre{padding:12px;background:#f2f2f2;white-space:pre-wrap;font:9pt/1.5 ui-monospace,monospace}code{font-family:ui-monospace,monospace}a{color:#174ea6;text-decoration:underline}.document-media img,.document-media video{display:block;max-width:100%;height:auto}.document-media figcaption{font-size:9pt;color:#444}.document-media audio{max-width:100%}.media-error{color:#900}
	</style></head><body>${blocks}</body></html>`);
	printWindow.document.close();
	const revokeUrls = () => objectUrls.forEach((url) => URL.revokeObjectURL(url));
	printWindow.addEventListener('afterprint', revokeUrls, { once: true });
	window.setTimeout(async () => {
		if (printWindow.closed) return;
		await Promise.all(Array.from(printWindow.document.images, (image) => image.decode().catch(() => {})));
		printWindow.focus();
		printWindow.print();
	}, 250);
	window.setTimeout(revokeUrls, 10 * 60 * 1000);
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
