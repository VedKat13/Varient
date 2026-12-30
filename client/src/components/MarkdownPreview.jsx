import { parseMarkdownPreview, sanitizeMarkdownHref } from '../lib/markdownPreview.js';
import './MarkdownPreview.css';

function renderInline(text) {
	const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
	return text.split(pattern).map((part, index) => {
		if (part.startsWith('**') && part.endsWith('**')) return <strong key={index}>{part.slice(2, -2)}</strong>;
		if (part.startsWith('*') && part.endsWith('*')) return <em key={index}>{part.slice(1, -1)}</em>;
		if (part.startsWith('`') && part.endsWith('`')) return <code key={index}>{part.slice(1, -1)}</code>;
		const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
		if (link) {
			const href = sanitizeMarkdownHref(link[2]);
			if (href) {
				return <a key={index} href={href} rel="noreferrer">{link[1]}</a>;
			}
			return <span key={index}>{link[1]}</span>;
		}
		return <span key={index}>{part}</span>;
	});
}

export default function MarkdownPreview({ content }) {
	const blocks = parseMarkdownPreview(content);
	const headings = blocks.filter((block) => block.type === 'heading');
	return (
		<div className="markdown-preview-layout">
			<aside className="markdown-outline" aria-label="Heading outline">
				<strong>Outline</strong>
				{headings.length ? headings.map((heading, index) => (
					<a key={`${heading.id}-${index}`} className={`markdown-outline-level-${heading.level}`} href={`#preview-${heading.id}`}>
						{heading.text}
					</a>
				)) : <span className="muted">No headings</span>}
			</aside>
			<article className="markdown-preview" aria-label="Sanitised Markdown preview">
				{blocks.map((block, index) => {
					if (block.type === 'heading') {
						const Tag = `h${block.level}`;
						return <Tag id={`preview-${block.id}`} key={index}>{renderInline(block.text)}</Tag>;
					}
					if (block.type === 'code') return <pre key={index}><code>{block.text}</code></pre>;
					if (block.type === 'list') return <ul key={index}>{block.items.map((item, itemIndex) => <li key={itemIndex}>{renderInline(item)}</li>)}</ul>;
					return <p key={index}>{renderInline(block.text)}</p>;
				})}
			</article>
		</div>
	);
}
