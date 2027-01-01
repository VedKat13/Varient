import ActionIconButton from '../ui/ActionIconButton.jsx';
import { NodeViewContent, NodeViewWrapper } from '@tiptap/react';

export function CalloutBlockView({ node, updateAttributes, deleteNode }) {
	return (
		<NodeViewWrapper as="aside" className="rich-callout-block">
			<div className="rich-container-heading">
				<input
					aria-label="Callout title"
					value={node.attrs.title}
					onChange={(event) => updateAttributes({ title: event.target.value })}
				/>
				<ActionIconButton icon="delete" label="Delete callout" className="btn-flat" onClick={deleteNode} />
			</div>
			<NodeViewContent className="rich-container-content" />
		</NodeViewWrapper>
	);
}

export function ToggleBlockView({ node, updateAttributes, deleteNode }) {
	return (
		<NodeViewWrapper as="details" className="rich-toggle-block" open>
			<summary>
				<input
					aria-label="Toggle title"
					value={node.attrs.title}
					onClick={(event) => event.stopPropagation()}
					onChange={(event) => updateAttributes({ title: event.target.value })}
				/>
				<ActionIconButton icon="delete" label="Delete toggle" className="btn-flat" onClick={(event) => { event.preventDefault(); deleteNode(); }} />
			</summary>
			<NodeViewContent className="rich-container-content" />
		</NodeViewWrapper>
	);
}