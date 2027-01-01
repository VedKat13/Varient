import { mergeAttributes, Node } from '@tiptap/core';
import { Underline } from '@tiptap/extension-underline';
import { createMediaReference, getMediaReferences } from '../../lib/mediaFormatting.js';

function parseDirective(raw, name) {
	const pattern = new RegExp(`^:::${name}[ \\t]*([^\\r\\n]*)\\r?\\n([\\s\\S]*?)\\r?\\n:::(?:\\r?\\n|$)`);
	return raw.match(pattern);
}

function directiveTokenizer(name, tokenName) {
	return {
		name: tokenName,
		level: 'block',
		start: (source) => source.indexOf(`:::${name}`),
		tokenize(source, _tokens, helpers) {
			const match = parseDirective(source, name);
			if (!match) return undefined;
			return {
				type: tokenName,
				raw: match[0],
				title: match[1].trim(),
				tokens: helpers.blockTokens(match[2]),
			};
		},
	};
}

export const MediaBlock = Node.create({
	name: 'mediaBlock',
	group: 'block',
	atom: true,
	draggable: true,
	selectable: true,
	markdownTokenName: 'image',
	addAttributes() {
		return {
			path: { default: '' },
			mimeType: { default: 'image/png' },
			kind: { default: 'image' },
			alt: { default: 'Media attachment' },
			caption: { default: '' },
			width: { default: 100 },
		};
	},
	parseHTML() {
		return [{ tag: 'figure[data-varient-media-block]' }];
	},
	renderHTML({ node, HTMLAttributes }) {
		const media = node.attrs.kind === 'image'
			? ['img', { src: `varient-media:${encodeURIComponent(node.attrs.path)}?type=${encodeURIComponent(node.attrs.mimeType)}`, alt: node.attrs.alt }]
			: ['span', {}, node.attrs.alt];
		return ['figure', mergeAttributes(HTMLAttributes, { 'data-varient-media-block': '' }), media, ['figcaption', {}, node.attrs.caption || '']];
	},
	parseMarkdown(token, helpers) {
		if (typeof token.href !== 'string' || !token.href.startsWith('varient-media:')) return null;
		const reference = getMediaReferences(`![${token.text || ''}](${token.href})`)[0];
		if (!reference) return null;
		return helpers.createNode('mediaBlock', {
			path: reference.path,
			mimeType: reference.mimeType,
			kind: reference.kind,
			alt: reference.alt,
			caption: reference.caption,
			width: reference.width,
		});
	},
	renderMarkdown(node) {
		return createMediaReference(node.attrs.alt, node.attrs.path, node.attrs.mimeType, {
			caption: node.attrs.caption,
			width: node.attrs.width,
		});
	},
});

export const CalloutBlock = Node.create({
	name: 'calloutBlock',
	group: 'block',
	content: 'block+',
	defining: true,
	markdownTokenName: 'varientCallout',
	markdownTokenizer: directiveTokenizer('callout', 'varientCallout'),
	addAttributes() {
		return { title: { default: 'Note' } };
	},
	parseHTML() {
		return [{ tag: 'aside[data-varient-callout]', contentElement: '[data-callout-content]' }];
	},
	renderHTML({ node }) {
		return ['aside', { 'data-varient-callout': '' }, ['strong', { class: 'callout-title' }, node.attrs.title], ['div', { 'data-callout-content': '' }, 0]];
	},
	parseMarkdown(token, helpers) {
		return helpers.createNode('calloutBlock', { title: token.title || 'Note' }, helpers.parseChildren(token.tokens || []));
	},
	renderMarkdown(node, helpers) {
		const title = String(node.attrs.title || 'Note').replace(/[\\\r\n]/g, ' ').trim();
		return `:::callout ${title}\n${helpers.renderChildren(node.content)}\n:::`;
	},
});

export const ToggleBlock = Node.create({
	name: 'toggleBlock',
	group: 'block',
	content: 'block+',
	defining: true,
	markdownTokenName: 'varientToggle',
	markdownTokenizer: directiveTokenizer('toggle', 'varientToggle'),
	addAttributes() {
		return { title: { default: 'Toggle' } };
	},
	parseHTML() {
		return [{ tag: 'details[data-varient-toggle]', contentElement: '[data-toggle-content]' }];
	},
	renderHTML({ node }) {
		return ['details', { 'data-varient-toggle': '' }, ['summary', {}, node.attrs.title], ['div', { 'data-toggle-content': '' }, 0]];
	},
	parseMarkdown(token, helpers) {
		return helpers.createNode('toggleBlock', { title: token.title || 'Toggle' }, helpers.parseChildren(token.tokens || []));
	},
	renderMarkdown(node, helpers) {
		const title = String(node.attrs.title || 'Toggle').replace(/[\\\r\n]/g, ' ').trim();
		return `:::toggle ${title}\n${helpers.renderChildren(node.content)}\n:::`;
	},
});

export const UnderlineMarkdown = Underline.extend({
	markdownTokenName: 'underline',
	parseMarkdown(token, helpers) {
		return helpers.applyMark('underline', helpers.parseInline(token.tokens || []));
	},
	renderMarkdown(node, helpers) {
		return `++${helpers.renderChildren(node)}++`;
	},
	markdownTokenizer: {
		name: 'underline',
		level: 'inline',
		start: (source) => source.indexOf('++'),
		tokenize(source, _tokens, helpers) {
			const match = /^\+\+(.+?)\+\+/.exec(source);
			if (!match) return undefined;
			return {
				type: 'underline',
				raw: match[0],
				text: match[1],
				tokens: helpers.inlineTokens(match[1]),
			};
		},
	},
});