import { useEffect, useState } from 'react';
import ActionIconButton from './ui/ActionIconButton.jsx';
import MediaPreviewDialog from './MediaPreviewDialog.jsx';
import { createMediaSignedUrl } from '../lib/mediaStorage.js';
import { getMediaReferences } from '../lib/mediaFormatting.js';
import { downloadBlob } from '../lib/download.js';

export default function MediaAttachments({ content, className = '' }) {
	const references = getMediaReferences(content);
	const referenceKey = references.map(({ path, mimeType, alt }) => `${path}:${mimeType}:${alt}`).join('|');
	const [resolvedMedia, setResolvedMedia] = useState([]);
	const [downloadingPath, setDownloadingPath] = useState(null);
	const [downloadError, setDownloadError] = useState('');
	const [previewMedia, setPreviewMedia] = useState(null);

	useEffect(() => {
		let active = true;
		if (!references.length) {
			setResolvedMedia([]);
			return () => { active = false; };
		}
		setResolvedMedia([]);
		const resolveMedia = async () => {
			const result = await Promise.all(references.map(async (reference) => {
				try {
					return { ...reference, url: await createMediaSignedUrl(reference.path) };
				} catch (error) {
					return { ...reference, error: error.message || 'Media could not be loaded.' };
				}
			}));
			if (active) setResolvedMedia(result);
		};
		void resolveMedia();
		const refreshTimer = window.setInterval(() => void resolveMedia(), 45 * 60 * 1000);
		return () => {
			active = false;
			window.clearInterval(refreshTimer);
		};
	}, [referenceKey]);

	async function downloadMedia(media) {
		setDownloadingPath(media.path);
		setDownloadError('');
		try {
			const response = await fetch(media.url, { cache: 'no-store' });
			if (!response.ok) throw new Error('The media file could not be downloaded.');
			const safeName = media.alt.replace(/[\\/:*?"<>|]/g, '_').trim() || 'media';
			downloadBlob(safeName, await response.blob());
		} catch (error) {
			setDownloadError(error.message || 'The media file could not be downloaded.');
		} finally {
			setDownloadingPath(null);
		}
	}

	if (!references.length) return null;
	return (
		<div className={`media-attachments${className ? ` ${className}` : ''}`} aria-label="Attached media">
			{resolvedMedia.map((media) => (
				<figure className="media-attachment" key={media.path}>
					{media.error ? (
						<p className="error" role="status">{media.error}</p>
					) : !media.url ? (
						<p className="muted" role="status">Loading media…</p>
					) : media.kind === 'image' ? (
						<button
							className="media-preview-trigger"
							type="button"
							aria-label={`Preview ${media.alt}`}
							onClick={() => setPreviewMedia(media)}
						>
							<img src={media.url} alt={media.alt} loading="lazy" />
						</button>
					) : media.kind === 'audio' ? (
						<audio controls preload="metadata" aria-label={media.alt}>
							<source src={media.url} type={media.mimeType} />
						</audio>
					) : (
						<video controls preload="metadata" aria-label={media.alt}>
							<source src={media.url} type={media.mimeType} />
						</video>
					)}
					<div className="media-attachment-controls">
						<figcaption>{media.alt}</figcaption>
						{media.url && media.kind !== 'image' && (
							<ActionIconButton
								icon="view"
								label={`Preview ${media.alt}`}
								className="button-secondary media-attachment-preview"
								onClick={() => setPreviewMedia(media)}
							/>
						)}
						{media.url && (
							<ActionIconButton
								icon="download"
								label={downloadingPath === media.path ? `Downloading ${media.alt}` : `Download ${media.alt}`}
								className="button-secondary media-attachment-download"
								onClick={() => void downloadMedia(media)}
								disabled={downloadingPath === media.path}
							/>
						)}
					</div>
					{downloadError && downloadingPath === null && <p className="error" role="alert">{downloadError}</p>}
				</figure>
			))}
			<MediaPreviewDialog media={previewMedia} open={Boolean(previewMedia)} onClose={() => setPreviewMedia(null)} />
		</div>
	);
}