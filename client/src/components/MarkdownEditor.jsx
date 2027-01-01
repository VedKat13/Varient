import { useCallback, useEffect, useRef, useState } from 'react';
import { EditorContent, ReactNodeViewRenderer, useEditor } from '@tiptap/react';
import { DragHandle } from '@tiptap/extension-drag-handle-react';
import { StarterKit } from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { Placeholder } from '@tiptap/extension-placeholder';
import { Highlight } from '@tiptap/extension-highlight';
import { Image } from '@tiptap/extension-image';
import { Link } from '@tiptap/extension-link';
import { TableKit } from '@tiptap/extension-table';
import { TaskItem } from '@tiptap/extension-task-item';
import { TaskList } from '@tiptap/extension-task-list';
import ActionIconButton from './ui/ActionIconButton.jsx';
import MediaBlockView from './editor/MediaBlockView.jsx';
import { CalloutBlockView, ToggleBlockView } from './editor/ContainerBlockView.jsx';
import { CalloutBlock, MediaBlock, ToggleBlock, UnderlineMarkdown } from './editor/extensions.js';
import { uploadMediaFile } from '../lib/mediaStorage.js';

const extensions = [
	StarterKit.configure({ link: false, underline: false }),
	Markdown.configure({ markedOptions: { gfm: true } }),
	Link.configure({ openOnClick: false, markdownLinks: true }),
	UnderlineMarkdown,
	Highlight,
	Placeholder.configure({ placeholder: 'Type / for commands' }),
	MediaBlock.extend({ addNodeView: () => ReactNodeViewRenderer(MediaBlockView) }),
	Image.configure({ resize: { enabled: true, minWidth: 100, minHeight: 80, alwaysPreserveAspectRatio: true } }),
	TableKit.configure({ table: { resizable: true } }),
	TaskList,
	TaskItem.configure({ nested: true }),
	CalloutBlock.extend({ addNodeView: () => ReactNodeViewRenderer(CalloutBlockView) }),
	ToggleBlock.extend({ addNodeView: () => ReactNodeViewRenderer(ToggleBlockView) }),
];

const mediaAccept = { image: 'image/*', audio: 'audio/*', video: 'video/*' };

const slashCommands = [
	{ title: 'Text', detail: 'Start a paragraph', keywords: 'paragraph text', run: (editor) => editor.chain().focus().setParagraph().run() },
	{ title: 'Heading 1', detail: 'Large section heading', keywords: 'h1 heading', run: (editor) => editor.chain().focus().setNode('heading', { level: 1 }).run() },
	{ title: 'Heading 2', detail: 'Medium section heading', keywords: 'h2 heading', run: (editor) => editor.chain().focus().setNode('heading', { level: 2 }).run() },
	{ title: 'Heading 3', detail: 'Small section heading', keywords: 'h3 heading', run: (editor) => editor.chain().focus().setNode('heading', { level: 3 }).run() },
	{ title: 'Bulleted list', detail: 'Unordered list', keywords: 'bullet list', run: (editor) => editor.chain().focus().toggleBulletList().run() },
	{ title: 'Numbered list', detail: 'Ordered list', keywords: 'ordered number list', run: (editor) => editor.chain().focus().toggleOrderedList().run() },
	{ title: 'Checklist', detail: 'Tasks with checkboxes', keywords: 'task todo checklist', run: (editor) => editor.chain().focus().toggleTaskList().run() },
	{ title: 'Quote', detail: 'Quoted text block', keywords: 'quote blockquote', run: (editor) => editor.chain().focus().toggleBlockquote().run() },
	{ title: 'Divider', detail: 'Horizontal separator', keywords: 'rule divider line', run: (editor) => editor.chain().focus().setHorizontalRule().run() },
	{ title: 'Code block', detail: 'Monospaced code', keywords: 'code pre', run: (editor) => editor.chain().focus().toggleCodeBlock().run() },
	{ title: 'Callout', detail: 'Highlighted note block', keywords: 'callout note alert', run: (editor) => editor.chain().focus().insertContent({ type: 'calloutBlock', attrs: { title: 'Note' }, content: [{ type: 'paragraph' }] }).run() },
	{ title: 'Toggle', detail: 'Collapsible content', keywords: 'toggle details collapse', run: (editor) => editor.chain().focus().insertContent({ type: 'toggleBlock', attrs: { title: 'Toggle' }, content: [{ type: 'paragraph' }] }).run() },
	{ title: 'Table', detail: 'Insert a 3 by 3 table', keywords: 'table grid', run: (editor) => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
	{ title: 'Image', detail: 'Upload an image block', keywords: 'image photo picture', mediaKind: 'image' },
	{ title: 'Audio', detail: 'Upload an audio block', keywords: 'audio mp3 sound', mediaKind: 'audio' },
	{ title: 'Video', detail: 'Upload a video block', keywords: 'video movie', mediaKind: 'video' },
];

function safeRange(node, pos) {
	return { from: pos, to: pos + node.nodeSize };
}

export default function MarkdownEditor({ value, onChange, editable = true, ownerId, documentId }) {
	const mediaInputRef = useRef(null);
	const pendingInsertPosition = useRef(null);
	const slashMenuRef = useRef(null);
	const blockMenuRef = useRef(null);
	const slashCommandsRef = useRef([]);
	const activeSlashIndexRef = useRef(0);
	const [uploadProgress, setUploadProgress] = useState(null);
	const [uploadError, setUploadError] = useState('');
	const [slashMenu, setSlashMenu] = useState(null);
	const [activeSlashIndex, setActiveSlashIndex] = useState(0);
	const [blockTarget, setBlockTarget] = useState(null);
	const [blockMenuTarget, setBlockMenuTarget] = useState(null);
	const [blockMenuPosition, setBlockMenuPosition] = useState({ left: 12, top: 12 });
	const [turnIntoOpen, setTurnIntoOpen] = useState(false);

	const updateSlashMenu = useCallback((currentEditor) => {
		const selection = currentEditor.state.selection;
		if (!selection.empty || !selection.$from.parent.isTextblock) {
			setSlashMenu(null);
			return;
		}
		const textBefore = selection.$from.parent.textBetween(0, selection.$from.parentOffset, '\n', '\uFFFC');
		const match = /(^|\s)\/([\w -]*)$/u.exec(textBefore);
		if (!match) {
			setSlashMenu(null);
			return;
		}
		const slashOffset = match.index + match[1].length;
		const rect = currentEditor.view.coordsAtPos(selection.from);
		setSlashMenu({
			from: selection.$from.start() + slashOffset,
			to: selection.from,
			query: match[2].trim().toLowerCase(),
			left: Math.min(rect.left, window.innerWidth - 300),
			top: Math.min(rect.bottom + 8, window.innerHeight - 320),
		});
		setActiveSlashIndex(0);
	}, []);

	const editor = useEditor({
		extensions,
		content: value,
		contentType: 'markdown',
		editable,
		immediatelyRender: false,
		onUpdate: ({ editor: currentEditor }) => {
			onChange(currentEditor.getMarkdown());
			updateSlashMenu(currentEditor);
		},
		onSelectionUpdate: ({ editor: currentEditor }) => updateSlashMenu(currentEditor),
		editorProps: {
			attributes: { 'aria-label': 'Markdown document editor' },
			handleKeyDown: (_view, event) => {
				if (!slashMenuRef.current) return false;
				const commands = slashCommandsRef.current;
				const count = Math.max(commands.length, 1);
				if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
					event.preventDefault();
					const direction = event.key === 'ArrowDown' ? 1 : -1;
					activeSlashIndexRef.current = (activeSlashIndexRef.current + direction + count) % count;
					setActiveSlashIndex(activeSlashIndexRef.current);
					return true;
				}
				if (event.key === 'Escape') {
					event.preventDefault();
					setSlashMenu(null);
					return true;
				}
				if (event.key === 'Enter' && commands[activeSlashIndexRef.current]) {
					event.preventDefault();
					chooseSlashCommand(commands[activeSlashIndexRef.current]);
					return true;
				}
				return false;
			},
			handlePaste: (view, event) => {
				const files = Array.from(event.clipboardData?.items ?? [])
					.map((item) => item.getAsFile?.())
					.filter(Boolean);
				if (!files.length) return false;
				event.preventDefault();
				void uploadFiles(files, view.state.selection.from);
				return true;
			},
			handleDrop: (view, event) => {
				const files = Array.from(event.dataTransfer?.files ?? []);
				if (!files.length) return false;
				event.preventDefault();
				const position = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
					?? view.state.selection.from;
				void uploadFiles(files, position);
				return true;
			},
		},
	});

	const filteredSlashCommands = slashMenu
		? slashCommands.filter(({ title, keywords }) => `${title} ${keywords}`.toLowerCase().includes(slashMenu.query))
		: [];
	slashMenuRef.current = slashMenu;
	slashCommandsRef.current = filteredSlashCommands;
	activeSlashIndexRef.current = Math.min(activeSlashIndex, Math.max(filteredSlashCommands.length - 1, 0));

	useEffect(() => {
		if (!editor) return;
		editor.setEditable(editable && !uploadProgress);
	}, [editor, editable, uploadProgress]);

	useEffect(() => {
		if (!editor || value === editor.getMarkdown()) return;
		editor.commands.setContent(value, { contentType: 'markdown', emitUpdate: false });
	}, [editor, value]);

	useEffect(() => {
		if (!blockMenuTarget) return undefined;
		function closeOnOutsideClick(event) {
			if (!blockMenuRef.current?.contains(event.target)) setBlockMenuTarget(null);
		}
		function closeOnEscape(event) {
			if (event.key === 'Escape') setBlockMenuTarget(null);
		}
		window.document.addEventListener('pointerdown', closeOnOutsideClick);
		window.document.addEventListener('keydown', closeOnEscape);
		return () => {
			window.document.removeEventListener('pointerdown', closeOnOutsideClick);
			window.document.removeEventListener('keydown', closeOnEscape);
		};
	}, [blockMenuTarget]);

	function openMediaPicker(kind) {
		if (!editor || !mediaInputRef.current) return;
		pendingInsertPosition.current = editor.state.selection.from;
		mediaInputRef.current.value = '';
		mediaInputRef.current.accept = kind ? `${kind}/*` : 'image/*,audio/*,video/*';
		mediaInputRef.current.click();
	}

	async function uploadFiles(files, insertPosition) {
		if (!editor) return;
		const mediaFiles = files.filter((file) => file.type.startsWith('image/') || file.type.startsWith('audio/') || file.type.startsWith('video/'));
		if (!mediaFiles.length) {
			setUploadError('Choose image, audio, or video files.');
			return;
		}
		setUploadError('');
		setSlashMenu(null);
		setUploadProgress({ completed: 0, total: mediaFiles.length, name: mediaFiles[0].name });
		const nodes = [];
		for (let index = 0; index < mediaFiles.length; index += 1) {
			const file = mediaFiles[index];
			setUploadProgress({ completed: index, total: mediaFiles.length, name: file.name });
			try {
				const path = await uploadMediaFile(file, ownerId, `documents/${documentId}`);
				nodes.push({
					type: 'mediaBlock',
					attrs: {
						path,
						mimeType: file.type,
						kind: file.type.startsWith('image/') ? 'image' : file.type.startsWith('audio/') ? 'audio' : 'video',
						alt: file.name,
						caption: '',
						width: 100,
					},
				});
			} catch (error) {
				setUploadError(error.message || `Unable to upload ${file.name}.`);
			}
		}
		if (nodes.length) {
			const safePosition = Math.min(insertPosition, editor.state.doc.content.size);
			editor.chain().focus().insertContentAt(safePosition, nodes).run();
		}
		setUploadProgress(null);
	}

	function onMediaInputChange(event) {
		const files = Array.from(event.target.files ?? []);
		if (files.length) void uploadFiles(files, pendingInsertPosition.current ?? editor?.state.selection.from ?? 1);
	}

	function chooseSlashCommand(item) {
		if (!editor || !slashMenu) return;
		const insertPosition = slashMenu.from;
		editor.chain().focus().deleteRange({ from: slashMenu.from, to: slashMenu.to }).run();
		setSlashMenu(null);
		if (item.mediaKind) {
			pendingInsertPosition.current = insertPosition;
			openMediaPicker(item.mediaKind);
			pendingInsertPosition.current = insertPosition;
			return;
		}
		item.run(editor);
	}

	function duplicateBlock() {
		if (!editor || !blockMenuTarget) return;
		editor.chain().focus().insertContentAt(blockMenuTarget.pos + blockMenuTarget.node.nodeSize, blockMenuTarget.node.toJSON()).run();
		setBlockMenuTarget(null);
	}

	function deleteBlock() {
		if (!editor || !blockMenuTarget) return;
		editor.chain().focus().deleteRange(safeRange(blockMenuTarget.node, blockMenuTarget.pos)).run();
		setBlockMenuTarget(null);
	}

	function turnBlockInto(type, attrs = {}) {
		if (!editor || !blockMenuTarget) return;
		const { node, pos } = blockMenuTarget;
		if (['paragraph', 'heading', 'codeBlock'].includes(type)) {
			editor.chain().focus().setNodeSelection(pos).setNode(type, attrs).run();
		} else if (type === 'blockquote') {
			editor.chain().focus().setNodeSelection(pos).toggleBlockquote().run();
		} else if (type === 'calloutBlock' || type === 'toggleBlock') {
			const content = node.isTextblock
				? [{ type: 'paragraph', content: node.content.toJSON() }]
				: node.content.size ? node.content.toJSON() : [{ type: 'paragraph' }];
			const title = type === 'calloutBlock' ? 'Note' : 'Toggle';
			editor.chain().focus().deleteRange(safeRange(node, pos))
				.insertContentAt(pos, { type, attrs: { title }, content })
				.run();
		}
		setTurnIntoOpen(false);
		setBlockMenuTarget(null);
	}

	function openBlockMenu(event) {
		if (!blockTarget) return;
		const bounds = event.currentTarget.getBoundingClientRect();
		const width = Math.min(230, window.innerWidth - 24);
		setBlockMenuPosition({
			left: Math.max(12, Math.min(bounds.right + 8, window.innerWidth - width - 12)),
			top: Math.max(12, Math.min(bounds.top, window.innerHeight - 430)),
		});
		setTurnIntoOpen(false);
		setBlockMenuTarget(blockTarget);
	}

	function toolbarButton(label, title, action, active = false) {
		return (
			<button
				className={`editor-tool-button${active ? ' is-active' : ''}`}
				type="button"
				aria-label={title}
				title={title}
				aria-pressed={active}
				onMouseDown={(event) => event.preventDefault()}
				onClick={action}
			>
				{label}
			</button>
		);
	}

	if (!editor) return <div className="rich-editor-loading" role="status">Loading rich editor…</div>;

	return (
		<div className="rich-editor-shell">
			<div className="rich-editor-toolbar" role="toolbar" aria-label="Text formatting">
				<div className="rich-editor-toolbar-group">
					{toolbarButton(<strong>B</strong>, 'Bold', () => editor.chain().focus().toggleBold().run(), editor.isActive('bold'))}
					{toolbarButton(<em>I</em>, 'Italic', () => editor.chain().focus().toggleItalic().run(), editor.isActive('italic'))}
					{toolbarButton(<u>U</u>, 'Underline', () => editor.chain().focus().toggleUnderline().run(), editor.isActive('underline'))}
					{toolbarButton(<s>S</s>, 'Strikethrough', () => editor.chain().focus().toggleStrike().run(), editor.isActive('strike'))}
					{toolbarButton(<mark>H</mark>, 'Highlight', () => editor.chain().focus().toggleHighlight().run(), editor.isActive('highlight'))}
					{toolbarButton('Link', 'Add or edit link', () => {
						const href = window.prompt('Link URL', editor.getAttributes('link').href || 'https://');
						if (href === null) return;
						if (href.trim()) editor.chain().focus().setLink({ href: href.trim() }).run();
						else editor.chain().focus().unsetLink().run();
					}, editor.isActive('link'))}
				</div>
				<div className="rich-editor-toolbar-group">
					{toolbarButton('Undo', 'Undo', () => editor.chain().focus().undo().run())}
					{toolbarButton('Redo', 'Redo', () => editor.chain().focus().redo().run())}
					<ActionIconButton icon="media" label="Add media" className="button-secondary rich-editor-media-button" onClick={() => openMediaPicker(null)} disabled={!editable || Boolean(uploadProgress)} />
				</div>
				<input
					ref={mediaInputRef}
					className="media-file-input"
					type="file"
					accept="image/*,audio/*,video/*"
					multiple
					aria-label="Choose images, audio, or video"
					tabIndex={-1}
					onChange={onMediaInputChange}
				/>
			</div>

			{uploadProgress && (
				<div className="rich-editor-upload-status" role="status">
					<progress max={uploadProgress.total} value={uploadProgress.completed} />
					<span>Uploading {uploadProgress.name} ({uploadProgress.completed + 1} of {uploadProgress.total})…</span>
				</div>
			)}
			{uploadError && <p className="error rich-editor-upload-error" role="alert">{uploadError}</p>}

			<div className="rich-editor-surface">
				<EditorContent editor={editor} />
				<DragHandle
					editor={editor}
					nested
					onNodeChange={({ node, pos }) => {
						setBlockTarget(node ? { node, pos } : null);
					}}
				>
					<div className="rich-block-handle" contentEditable={false}>
						<ActionIconButton
							icon="drag"
							label="Open block actions or drag to reorder"
							className="btn-flat"
							onMouseDown={(event) => event.preventDefault()}
							onClick={openBlockMenu}
						/>
					</div>
				</DragHandle>
			</div>
			{blockMenuTarget && (
				<div
					ref={blockMenuRef}
					className="rich-block-menu"
					role="menu"
					aria-label="Block actions"
					style={{ left: blockMenuPosition.left, top: blockMenuPosition.top }}
				>
					<button type="button" role="menuitem" onClick={duplicateBlock}>Duplicate</button>
					<button type="button" role="menuitem" onClick={() => setTurnIntoOpen((open) => !open)}>Turn into</button>
					{turnIntoOpen && (
						<div className="rich-block-menu-submenu" role="group" aria-label="Turn block into">
							<button type="button" onClick={() => turnBlockInto('paragraph')}>Text</button>
							<button type="button" onClick={() => turnBlockInto('heading', { level: 1 })}>Heading 1</button>
							<button type="button" onClick={() => turnBlockInto('heading', { level: 2 })}>Heading 2</button>
							<button type="button" onClick={() => turnBlockInto('heading', { level: 3 })}>Heading 3</button>
							<button type="button" onClick={() => turnBlockInto('blockquote')}>Quote</button>
							<button type="button" onClick={() => turnBlockInto('codeBlock')}>Code</button>
							<button type="button" onClick={() => turnBlockInto('calloutBlock')}>Callout</button>
							<button type="button" onClick={() => turnBlockInto('toggleBlock')}>Toggle</button>
						</div>
					)}
					<button className="is-danger" type="button" role="menuitem" onClick={deleteBlock}>Delete</button>
				</div>
			)}

			{slashMenu && filteredSlashCommands.length > 0 && (
				<div className="rich-slash-menu" role="listbox" aria-label="Insert block" style={{ left: slashMenu.left, top: slashMenu.top }}>
					{filteredSlashCommands.map((item, index) => (
						<button
							className={index === activeSlashIndex ? 'is-active' : ''}
							key={item.title}
							type="button"
							role="option"
							aria-selected={index === activeSlashIndex}
							onMouseDown={(event) => event.preventDefault()}
							onClick={() => chooseSlashCommand(item)}
						>
							<span>{item.title}</span><small>{item.detail}</small>
						</button>
					))}
				</div>
			)}
		</div>
	);
}
