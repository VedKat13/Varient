import { useEffect, useRef, useState } from 'react';
import { NodeViewWrapper } from '@tiptap/react';
import ActionIconButton from '../ui/ActionIconButton.jsx';
import MediaPreviewDialog from '../MediaPreviewDialog.jsx';
import { createMediaSignedUrl } from '../../lib/mediaStorage.js';

export default function MediaBlockView({ node, updateAttributes, deleteNode, selected }) {
	const { path, mimeType, kind, alt, caption = '', width = 100 } = node.attrs;
	const blockRef = useRef(null);
	const resizeStart = useRef(null);
	const [url, setUrl] = useState('');
	const [error, setError] = useState('');
	const [previewOpen, setPreviewOpen] = useState(false);

	useEffect(() => {
		let active = true;
		async function refreshMediaUrl() {
			try {
				const signedUrl = await createMediaSignedUrl(path);
				if (active) {
					setUrl(signedUrl);
					setError('');
				}
			} catch (loadError) {
				if (active) setError(loadError.message || 'Media could not be loaded.');
			}
		}
		void refreshMediaUrl();
		const timer = window.setInterval(() => void refreshMediaUrl(), 45 * 60 * 1000);
		return () => {
			active = false;
			window.clearInterval(timer);
		};
	}, [path]);

	function startResize(event) {
		event.preventDefault();
		event.stopPropagation();
		const block = blockRef.current;
		if (!block?.parentElement) return;
		const area = block.parentElement.getBoundingClientRect();
		const bounds = block.getBoundingClientRect();
		resizeStart.current = {
			pointerId: event.pointerId,
			startX: event.clientX,
			startWidth: bounds.width,
			areaWidth: area.width,
		};
		event.currentTarget.setPointerCapture(event.pointerId);
	}

	function moveResize(event) {
		const start = resizeStart.current;
		if (!start || event.pointerId !== start.pointerId || start.areaWidth <= 0) return;
		const nextWidth = Math.min(100, Math.max(20, ((start.startWidth + event.clientX - start.startX) / start.areaWidth) * 100));
		updateAttributes({ width: Math.round(nextWidth) });
	}

	function endResize(event) {
		if (resizeStart.current?.pointerId === event.pointerId) resizeStart.current = null;
	}

	return (
		<NodeViewWrapper className={`rich-media-node${selected ? ' is-selected' : ''}`} draggable="true">
			<figure ref={blockRef} className="rich-media-block" style={{ width: `${Math.min(100, Math.max(20, Number(width) || 100))}%` }} contentEditable={false}>
				{error ? (
					<p className="error" role="status">{error}</p>
				) : !url ? (
					<p className="muted" role="status">Loading media…</p>
				) : kind === 'image' ? (
					<button className="rich-media-preview-trigger" type="button" aria-label={`Preview ${alt}`} onClick={() => setPreviewOpen(true)}>
						<img className="rich-media-image" src={url} alt={alt} draggable="false" />
					</button>
				) : kind === 'audio' ? (
					<audio controls preload="metadata" aria-label={alt}>
						<source src={url} type={mimeType} />
					</audio>
				) : (
					<video controls preload="metadata" aria-label={alt}>
						<source src={url} type={mimeType} />
					</video>
				)}
				<label className="rich-media-caption">
					<span className="sr-only">Media caption</span>
					<input
						value={caption}
						placeholder="Add a caption…"
						onChange={(event) => updateAttributes({ caption: event.target.value })}
						onMouseDown={(event) => event.stopPropagation()}
					/>
				</label>
				{(kind === 'image' || kind === 'video') && (
					<ActionIconButton
						icon="resize"
						label={`Resize ${alt}`}
						className="btn-flat rich-media-resize-handle"
						onPointerDown={startResize}
						onPointerMove={moveResize}
						onPointerUp={endResize}
						onPointerCancel={endResize}
						onClick={(event) => event.stopPropagation()}
					/>
				)}
			</figure>
			<MediaPreviewDialog
				media={url ? { url, path, mimeType, kind, alt, caption } : null}
				open={previewOpen && Boolean(url)}
				onClose={() => setPreviewOpen(false)}
			/>
		</NodeViewWrapper>
	);
}