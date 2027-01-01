import CodeMirror, { EditorView } from '@uiw/react-codemirror';
import { markdown } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';

const SANS = 'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif';

const pageTheme = EditorView.theme({
	'&': { backgroundColor: 'var(--bg-editor)', color: 'var(--text-primary)', fontSize: '16px' },
	'&.cm-focused': { outline: 'none' },
	'.cm-scroller': { fontFamily: SANS, lineHeight: '1.6', overflow: 'auto' },
	'.cm-content': {
		width: '100%',
		maxWidth: 'var(--editor-content-width, 1000px)',
		margin: '0 auto',
		padding: '32px 20px 30vh',
		borderLeft: '1px solid var(--border)',
		borderRight: '1px solid var(--border)',
		caretColor: 'var(--text-primary)',
	},
	'.cm-line': { padding: '3px 2px' },
	'.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--text-primary)', borderLeftWidth: '2px' },
	'&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
		backgroundColor: 'rgba(35, 131, 226, 0.28)',
	},
	'.cm-placeholder': { color: 'var(--text-muted)' },
	'.cm-tooltip': {
		backgroundColor: 'var(--bg-surface)',
		border: '1px solid var(--border)',
		borderRadius: '6px',
		color: 'var(--text-primary)',
	},
	'.cm-tooltip-autocomplete > ul > li[aria-selected]': {
		backgroundColor: 'var(--accent)',
		color: 'var(--accent-ink)',
	},
	'.cm-panels': { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', borderColor: 'var(--border)' },
}, { dark: true });

const pageHighlight = HighlightStyle.define([
	{ tag: t.heading1, fontSize: '1.875em', fontWeight: '700', lineHeight: '1.3' },
	{ tag: t.heading2, fontSize: '1.5em', fontWeight: '600', lineHeight: '1.3' },
	{ tag: t.heading3, fontSize: '1.25em', fontWeight: '600', lineHeight: '1.3' },
	{ tag: [t.heading4, t.heading5, t.heading6], fontWeight: '600' },
	{ tag: t.strong, fontWeight: '700' },
	{ tag: t.emphasis, fontStyle: 'italic' },
	{ tag: t.link, textDecoration: 'underline' },
	{ tag: t.quote, color: 'var(--text-muted)' },
	{ tag: t.monospace, fontFamily: 'var(--font-mono)', fontSize: '0.875em', color: '#eb7a72' },
	{ tag: [t.processingInstruction, t.url, t.contentSeparator], color: 'var(--text-muted)' },
]);

export default function MarkdownEditor({ value, onChange, editable = true, height = '100%' }) {
	return (
		<CodeMirror
			value={value}
			height={height}
			theme={pageTheme}
			extensions={[markdown(), EditorView.lineWrapping, syntaxHighlighting(pageHighlight)]}
			placeholder="Start writing…"
			onChange={onChange}
			editable={editable}
			aria-label="Markdown content editor"
			basicSetup={{ lineNumbers: false, foldGutter: false, highlightActiveLine: false, highlightActiveLineGutter: false, autocompletion: true }}
		/>
	);
}
