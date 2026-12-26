export function parseMarkdownPreview(markdownText) {
	const lines = markdownText.split(/\r\n|\n|\r/);
	const blocks = [];
	let paragraph = [];
	let listItems = [];
	let codeLines = [];
	let codeLanguage = '';
	let inCode = false;
	const headingCounts = new Map();

	function flushParagraph() {
		if (paragraph.length) blocks.push({ type: 'paragraph', text: paragraph.join(' ') });
		paragraph = [];
	}
	function flushList() {
		if (listItems.length) blocks.push({ type: 'list', items: listItems });
		listItems = [];
	}

	for (const line of lines) {
		const fence = line.match(/^\s*```([^`]*)\s*$/);
		if (fence) {
			flushParagraph();
			flushList();
			if (inCode) {
				blocks.push({ type: 'code', text: codeLines.join('\n'), language: codeLanguage });
				codeLines = [];
				codeLanguage = '';
			} else {
				codeLanguage = fence[1].trim();
			}
			inCode = !inCode;
			continue;
		}
		if (inCode) {
			codeLines.push(line);
			continue;
		}
		const heading = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
		if (heading) {
			flushParagraph();
			flushList();
			const text = heading[2];
			const base = slugify(text);
			const count = headingCounts.get(base) ?? 0;
			headingCounts.set(base, count + 1);
			blocks.push({ type: 'heading', level: heading[1].length, text, id: count ? `${base}-${count + 1}` : base });
			continue;
		}
		const item = line.match(/^\s*(?:[-*+]\s+|\d+[.)]\s+)(.*)$/);
		if (item) {
			flushParagraph();
			listItems.push(item[1]);
			continue;
		}
		if (!line.trim()) {
			flushParagraph();
			flushList();
		} else {
			flushList();
			paragraph.push(line.trim());
		}
	}
	flushParagraph();
	flushList();
	if (inCode) blocks.push({ type: 'code', text: codeLines.join('\n'), language: codeLanguage });
	return blocks;
}

export function slugify(text) {
	return text.toLocaleLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s+/g, '-');
}

export function sanitizeMarkdownHref(href) {
	const value = href.trim();
	return /^(https?:|mailto:|\/|#)/i.test(value) && !value.startsWith('//') ? value : null;
}
