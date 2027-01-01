import { useId, useState } from 'react';
import ActionIconButton from './ui/ActionIconButton.jsx';
import Dialog from './ui/Dialog.jsx';
import { downloadBlob } from '../lib/download.js';

export default function MediaPreviewDialog({ media, open, onClose }) {
	const titleId = useId();
	const [downloading, setDownloading] = useState(false);
	const [copying, setCopying] = useState(false);
	const [status, setStatus] = useState('');
	const [error, setError] = useState('');

	async function download() {
		if (!media?.url) return;
		setDownloading(true);
		setError('');
		try {
			const response = await fetch(media.url, { cache: 'no-store' });
			if (!response.ok) throw new Error('The media file could not be downloaded.');
			const safeName = media.alt.replace(/[\\/:*?"<>|]/g, '_').trim() || 'media';
			downloadBlob(safeName, await response.blob());
		} catch (downloadError) {
			setError(downloadError.message || 'The media file could not be downloaded.');
		} finally {
			setDownloading(false);
		}
	}

	async function copyPhoto() {
		if (!media?.url || media.kind !== 'image') return;
		setCopying(true);
		setError('');
		setStatus('');
		try {
			if (!navigator.clipboard?.write || !window.ClipboardItem) {
				throw new Error('Photo copy requires HTTPS or localhost and clipboard permission. Download the file instead.');
			}
			const response = await fetch(media.url, { cache: 'no-store' });
			if (!response.ok) throw new Error('The photo could not be loaded for copying.');
			const bitmap = await createImageBitmap(await response.blob());
			const canvas = window.document.createElement('canvas');
			canvas.width = bitmap.width;
			canvas.height = bitmap.height;
			const context = canvas.getContext('2d');
			if (!context) throw new Error('This browser could not prepare the photo for copying.');
			context.drawImage(bitmap, 0, 0);
			bitmap.close();
			const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
			if (!png) throw new Error('This browser could not convert the photo for copying.');
			await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': png })]);
			setStatus('Photo copied to the device clipboard.');
		} catch (copyError) {
			setError(copyError.message || 'Could not copy the photo.');
		} finally {
			setCopying(false);
		}
	}

	return (
		<Dialog
			open={open}
			title={media?.caption || media?.alt || 'Media preview'}
			titleId={`media-preview-${titleId}`}
			wide
			onClose={onClose}
			footer={media && (
				<>
					{media.kind === 'image' && (
						<ActionIconButton icon="copy" label={copying ? 'Copying photo to clipboard' : 'Copy photo to clipboard'} className="button-secondary" onClick={() => void copyPhoto()} disabled={copying} />
					)}
					<ActionIconButton icon="download" label={downloading ? `Downloading ${media.alt}` : `Download ${media.alt}`} className="button-secondary" onClick={() => void download()} disabled={downloading} />
				</>
			)}
		>
			{media && (
				<div className="media-preview-dialog-content">
					{media.kind === 'image' ? (
						<img src={media.url} alt={media.alt} />
					) : media.kind === 'audio' ? (
						<audio controls preload="metadata" aria-label={media.alt}>
							<source src={media.url} type={media.mimeType} />
						</audio>
					) : (
						<video controls preload="metadata" aria-label={media.alt}>
							<source src={media.url} type={media.mimeType} />
						</video>
					)}
					{status && <p className="success" role="status">{status}</p>}
					{error && <p className="error" role="alert">{error}</p>}
				</div>
			)}
		</Dialog>
	);
}