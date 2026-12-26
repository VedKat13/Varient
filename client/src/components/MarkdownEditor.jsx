import CodeMirror from '@uiw/react-codemirror';
import { markdown } from '@codemirror/lang-markdown';

export default function MarkdownEditor({ value, onChange }) {
	return (
		<CodeMirror
			value={value}
			height="min(65vh, 680px)"
			extensions={[markdown()]}
			onChange={onChange}
			aria-label="Markdown content editor"
			basicSetup={{ lineNumbers: true, foldGutter: true, autocompletion: true }}
		/>
	);
}
