import { useEffect, useId, useState } from 'react';
import ActionIconButton from './ui/ActionIconButton.jsx';
import Dialog from './ui/Dialog.jsx';
import { createMediaSignedUrl } from '../lib/mediaStorage.js';
import { getMediaReferences } from '../lib/mediaFormatting.js';
import { downloadBlob } from '../lib/download.js';

export default function MediaAttachments({ content, className = '' }) {
	const dialogId = useId();
	const references = getMediaReferences(content);
	const referenceKey = references.map(({ path, mimeType, alt }) => `${path}:${mimeType}:${alt}`).join('|');
	const [resolvedMedia, setResolvedMedia] = useState([]);
	const [downloadingPath, setDownloadingPath] = useState(null);
	const [copyingPath, setCopyingPath] = useState(null);
	const [downloadError, setDownloadError] = useState('');
	const [previewMedia, setPreviewMedia] = useState(null);
	const [copyStatus, setCopyStatus] = useState('');
	const [copyError, setCopyError] = useState('');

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

	async function copyPhoto(media) {
		setCopyError('');
		setCopyStatus('');
		if (media.kind !== 'image') return;
		if (!navigator.clipboard?.write || !window.ClipboardItem) {
			setCopyError('Photo copy requires HTTPS or localhost and clipboard permission. Download the file instead.');
			return;
		}
		setCopyingPath(media.path);
		try {
			const response = await fetch(media.url, { cache: 'no-store' });
			if (!response.ok) throw new Error('The photo could not be loaded for copying.');
			const sourceBlob = await response.blob();
			const bitmap = await createImageBitmap(sourceBlob);
			const canvas = window.document.createElement('canvas');
			canvas.width = bitmap.width;
			canvas.height = bitmap.height;
			const context = canvas.getContext('2d');
			if (!context) throw new Error('This browser could not prepare the photo for copying.');
			context.drawImage(bitmap, 0, 0);
			bitmap.close();
			const pngBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
			if (!pngBlob) throw new Error('This browser could not convert the photo for copying.');
			await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': pngBlob })]);
			setCopyStatus('Photo copied to the device clipboard.');
		} catch (error) {
			setCopyError(error.message || 'Could not copy the photo. Check clipboard permission or download it instead.');
		} finally {
			setCopyingPath(null);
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
							onClick={() => {
								setCopyStatus('');
								setCopyError('');
								setPreviewMedia(media);
							}}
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
								onClick={() => {
									setCopyStatus('');
									setCopyError('');
									setPreviewMedia(media);
								}}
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
			<Dialog
				open={Boolean(previewMedia)}
				title={previewMedia?.alt ?? 'Media preview'}
				titleId={`media-preview-${dialogId}`}
				wide
				onClose={() => setPreviewMedia(null)}
				footer={previewMedia && (
					<>
						{previewMedia.kind === 'image' && (
							<ActionIconButton
								icon="copy"
								label={copyingPath === previewMedia.path ? 'Copying photo to clipboard' : 'Copy photo to clipboard'}
								className="button-secondary"
								onClick={() => void copyPhoto(previewMedia)}
								disabled={copyingPath === previewMedia.path}
							/>
						)}
						<ActionIconButton
							icon="download"
							label={downloadingPath === previewMedia.path ? `Downloading ${previewMedia.alt}` : `Download ${previewMedia.alt}`}
							className="button-secondary"
							onClick={() => void downloadMedia(previewMedia)}
							disabled={downloadingPath === previewMedia.path}
						/>
					</>
				)}
			>
				{previewMedia && (
					<div className="media-preview-dialog-content">
						{previewMedia.kind === 'image' ? (
							<img src={previewMedia.url} alt={previewMedia.alt} />
						) : previewMedia.kind === 'audio' ? (
							<audio controls preload="metadata" aria-label={previewMedia.alt}>
								<source src={previewMedia.url} type={previewMedia.mimeType} />
							</audio>
						) : (
							<video controls preload="metadata" aria-label={previewMedia.alt}>
								<source src={previewMedia.url} type={previewMedia.mimeType} />
							</video>
						)}
						{copyStatus && <p className="success" role="status">{copyStatus}</p>}
						{copyError && <p className="error" role="alert">{copyError}</p>}
						{downloadError && <p className="error" role="alert">{downloadError}</p>}
					</div>
				)}
			</Dialog>
		</div>
	);
}