import { useEffect, useState } from 'react';
import { NodeViewWrapper } from '@tiptap/react';
import ActionIconButton from '../ui/ActionIconButton.jsx';
import { createMediaSignedUrl } from '../../lib/mediaStorage.js';

export default function MediaBlockView({ node, updateAttributes, deleteNode, selected }) {
	const { path, mimeType, kind, alt, caption = '', width = 100 } = node.attrs;
	const [url, setUrl] = useState('');
	const [error, setError] = useState('');
	const [downloading, setDownloading] = useState(false);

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

	async function downloadMedia() {
		if (!url) return;
		setDownloading(true);
		setError('');
		try {
			const response = await fetch(url, { cache: 'no-store' });
			if (!response.ok) throw new Error('The media file could not be downloaded.');
			const objectUrl = URL.createObjectURL(await response.blob());
			const link = window.document.createElement('a');
			link.href = objectUrl;
			link.download = alt.replace(/[\\/:*?"<>|]/g, '_').trim() || 'media';
			link.click();
			window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
		} catch (downloadError) {
			setError(downloadError.message || 'The media file could not be downloaded.');
		} finally {
			setDownloading(false);
		}
	}

	return (
		<NodeViewWrapper className={`rich-media-node${selected ? ' is-selected' : ''}`} draggable="true">
			<figure className="rich-media-block" style={{ width: `${Math.min(100, Math.max(20, Number(width) || 100))}%` }} contentEditable={false}>
				{error ? (
					<p className="error" role="status">{error}</p>
				) : !url ? (
					<p className="muted" role="status">Loading media…</p>
				) : kind === 'image' ? (
					<img className="rich-media-image" src={url} alt={alt} draggable="false" />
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
				<div className="rich-media-actions">
					{(kind === 'image' || kind === 'video') && (
						<label className="rich-media-resize">
							Width
							<input
								type="range"
								min="20"
								max="100"
								step="5"
								value={width}
								aria-label={`Resize ${alt}`}
								onChange={(event) => updateAttributes({ width: Number(event.target.value) })}
							/>
						</label>
					)}
					<ActionIconButton icon="download" label={`Download ${alt}`} className="button-secondary" onClick={() => void downloadMedia()} disabled={!url || downloading} />
					<ActionIconButton icon="delete" label={`Delete ${alt}`} className="button-secondary" onClick={deleteNode} />
				</div>
			</figure>
		</NodeViewWrapper>
	);
}