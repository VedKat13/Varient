import CodeMirror, { EditorView } from '@uiw/react-codemirror';
import { markdown } from '@codemirror/lang-markdown';

const varientEditorTheme = EditorView.theme({
	'&': {
		backgroundColor: 'var(--bg-editor)',
		color: 'var(--text-primary)',
		fontSize: '16px',
		lineHeight: '1.72',
		fontFamily: 'var(--font-ui)',
	},
	'.cm-scroller': {
		fontFamily: 'var(--font-ui)',
		overflow: 'auto',
	},
	'.cm-content': {
		padding: '20px 24px 64px',
		maxWidth: '78ch',
		caretColor: 'var(--accent)',
	},
	'.cm-line': {
		padding: '0 2px',
	},
	'.cm-cursor, .cm-dropCursor': {
		borderLeftColor: 'var(--accent)',
		borderLeftWidth: '2px',
	},
	'&.cm-focused': {
		outline: '2px solid var(--accent)',
		outlineOffset: '-2px',
	},
	'&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
		backgroundColor: 'rgba(239, 255, 82, 0.22)',
	},
	'.cm-activeLine': {
		backgroundColor: 'rgba(255, 255, 255, 0.03)',
	},
	'.cm-gutters': {
		backgroundColor: 'var(--bg-editor)',
		color: 'var(--text-muted)',
		border: 'none',
		borderRight: '1px solid var(--border)',
		fontFamily: 'var(--font-mono)',
		fontSize: '12px',
		paddingRight: '8px',
	},
	'.cm-activeLineGutter': {
		backgroundColor: 'rgba(255, 255, 255, 0.04)',
		color: 'var(--text-primary)',
	},
	'.cm-foldGutter': {
		width: '14px',
	},
	'.cm-tooltip': {
		backgroundColor: 'var(--bg-surface)',
		border: '1px solid var(--border-strong)',
		borderRadius: '0',
		color: 'var(--text-primary)',
	},
	'.cm-tooltip-autocomplete > ul > li[aria-selected]': {
		backgroundColor: 'var(--accent)',
		color: 'var(--accent-ink)',
	},
	'.cm-panels': {
		backgroundColor: 'var(--bg-surface)',
		color: 'var(--text-primary)',
		borderColor: 'var(--border)',
	},
}, { dark: true });

export default function MarkdownEditor({ value, onChange, editable = true, height = '100%' }) {
	return (
		<CodeMirror
			value={value}
			height={height}
			theme={varientEditorTheme}
			extensions={[markdown(), EditorView.lineWrapping]}
			onChange={onChange}
			editable={editable}
			aria-label="Markdown content editor"
			basicSetup={{ lineNumbers: true, foldGutter: true, autocompletion: true }}
		/>
	);
}
