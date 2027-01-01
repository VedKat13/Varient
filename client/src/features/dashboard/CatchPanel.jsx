import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import MediaAttachments from '../../components/MediaAttachments.jsx';
import ActionIconButton from '../../components/ui/ActionIconButton.jsx';
import { useSupabaseSession } from '../../hooks/useSupabaseSession.js';
import { apiRequest } from '../../services/api.js';
import { formatCatchCountdown, splitCatchLinks } from '../../lib/catchFormatting.js';
import {
	createMediaReference,
	getMediaReferences,
	MAX_CATCH_MEDIA_PER_ITEM,
	removeMediaReferences as stripMediaReferences,
} from '../../lib/mediaFormatting.js';
import { pruneExpiredCatchMedia, removeCatchMediaReferences, uploadMediaFile } from '../../lib/mediaStorage.js';

const MAX_CHARACTERS = 10000;

function CatchContent({ content }) {
	return splitCatchLinks(content).map((part, index) => part.type === 'link'
		? <a key={`${part.href}-${index}`} href={part.href} target="_blank" rel="noopener noreferrer">{part.value}</a>
		: <span key={`text-${index}`}>{part.value}</span>);
}

export default function CatchPanel() {
	const [searchParams, setSearchParams] = useSearchParams();
	const { session } = useSupabaseSession();
	const [items, setItems] = useState([]);
	const [draft, setDraft] = useState('');
	const [sharePending, setSharePending] = useState(false);
	const [now, setNow] = useState(Date.now());
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [pasting, setPasting] = useState(false);
	const [uploadingMedia, setUploadingMedia] = useState(false);
	const [deletingId, setDeletingId] = useState(null);
	const [copiedId, setCopiedId] = useState(null);
	const [error, setError] = useState('');
	const [notice, setNotice] = useState('');
	const requestInFlight = useRef(false);
	const mounted = useRef(true);
	const textareaRef = useRef(null);
	const mediaInputRef = useRef(null);

	const refresh = useCallback(async () => {
		if (requestInFlight.current) return;
		requestInFlight.current = true;
		try {
			const { items: result } = await apiRequest('/api/v1/catch', { cacheResponse: false });
			if (mounted.current) {
				setItems(result);
				setError('');
				try {
					await pruneExpiredCatchMedia(session?.user?.id, result);
				} catch {
					setNotice('Some expired media could not be removed yet.');
				}
			}
		} catch (loadError) {
			if (mounted.current) setError(loadError.message);
		} finally {
			requestInFlight.current = false;
			if (mounted.current) setLoading(false);
		}
	}, [session?.user?.id]);

	useEffect(() => {
		mounted.current = true;
		void refresh();
		const clockTimer = window.setInterval(() => setNow(Date.now()), 1000);
		return () => {
			mounted.current = false;
			window.clearInterval(clockTimer);
		};
	}, [refresh]);

	useEffect(() => {
		const catchOpen = searchParams.get('catchOpen') === '1';
		const catchShare = searchParams.get('catchShare') === '1';
		if (!catchOpen && !catchShare) return;

		if (catchShare) {
			const title = searchParams.get('title')?.trim() ?? '';
			const text = searchParams.get('text') ?? '';
			const url = searchParams.get('url')?.trim() ?? '';
			const sharedContent = [title && !text && !url ? title : '', text, url && !text.includes(url) ? url : '']
				.filter(Boolean)
				.join('\n');
			setDraft(sharedContent);
			setSharePending(Boolean(sharedContent));
			setNotice(sharedContent ? 'Review the shared content. It will not be saved until you confirm.' : 'No text or link was received.');
		}
		window.requestAnimationFrame(() => textareaRef.current?.focus());
		const cleanParams = new URLSearchParams(searchParams);
		['catchOpen', 'catchShare', 'title', 'text', 'url'].forEach((key) => cleanParams.delete(key));
		setSearchParams(cleanParams, { replace: true });
	}, [searchParams, setSearchParams]);

	const activeItems = items.filter((item) => new Date(item.expiresAt).getTime() > now);
	const nextExpiryAt = activeItems.length
		? Math.min(...activeItems.map((item) => new Date(item.expiresAt).getTime()))
		: null;

	useEffect(() => {
		if (nextExpiryAt === null) return undefined;
		const timer = window.setTimeout(() => void refresh(), Math.max(0, nextExpiryAt - Date.now()) + 1000);
		return () => window.clearTimeout(timer);
	}, [nextExpiryAt, refresh]);

	async function pasteFromClipboard() {
		setError('');
		setNotice('');
		if (!navigator.clipboard?.readText) {
			setError('Clipboard access is unavailable. Paste directly into the text box.');
			return;
		}
		setPasting(true);
		try {
			setDraft(await navigator.clipboard.readText());
		} catch {
			setError('Clipboard access was blocked. Paste directly into the text box.');
		} finally {
			setPasting(false);
		}
	}

	async function addMediaFiles(event) {
		const files = Array.from(event.target.files ?? []);
		event.target.value = '';
		if (!files.length) return;
		const existingMediaCount = getMediaReferences(draft).length;
		if (existingMediaCount + files.length > MAX_CATCH_MEDIA_PER_ITEM) {
			setError(`Catch items can include up to ${MAX_CATCH_MEDIA_PER_ITEM} media files.`);
			return;
		}
		setUploadingMedia(true);
		setError('');
		setNotice('');
		try {
			for (const mediaFile of files) {
				const path = await uploadMediaFile(mediaFile, session?.user?.id, 'catch');
				const reference = createMediaReference(mediaFile.name, path, mediaFile.type);
				setDraft((current) => `${current}${current.trim() ? '\n\n' : ''}${reference}`);
			}
			setNotice(`${files.length} media file${files.length === 1 ? '' : 's'} added. Save the Catch item to keep them for one hour.`);
		} catch (uploadError) {
			setError(uploadError.message || 'Unable to add media.');
		} finally {
			setUploadingMedia(false);
		}
	}

	async function saveCatch(event) {
		event?.preventDefault?.();
		if (!draft.length || [...draft].length > MAX_CHARACTERS || saving) return;
		setSaving(true);
		setError('');
		setNotice('');
		try {
			const { item } = await apiRequest('/api/v1/catch', { method: 'POST', body: { content: draft } });
			setItems((current) => [item, ...current.filter(({ id }) => id !== item.id)]);
			setDraft('');
			setSharePending(false);
			setNow(Date.now());
			setNotice(sharePending ? 'Shared content saved for one hour.' : 'Saved for one hour.');
		} catch (saveError) {
			setError(saveError.message);
		} finally {
			setSaving(false);
		}
	}

	function handleDraftKeyDown(event) {
		if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
			event.preventDefault();
			void saveCatch();
		}
	}

	async function copyItem(item) {
		setError('');
		setNotice('');
		try {
			await navigator.clipboard.writeText(stripMediaReferences(item.content));
			setCopiedId(item.id);
			window.setTimeout(() => setCopiedId((current) => current === item.id ? null : current), 1800);
		} catch {
			setError('Could not copy this item. Check clipboard access and try again.');
		}
	}

	async function deleteItem(item) {
		setDeletingId(item.id);
		setError('');
		setNotice('');
		try {
			await apiRequest(`/api/v1/catch/${item.id}`, { method: 'DELETE' });
			setItems((current) => current.filter(({ id }) => id !== item.id));
			try {
				await removeCatchMediaReferences(item.content, session?.user?.id);
			} catch {
				setNotice('Catch item deleted. Its media will be cleaned up on the next Catch load.');
			}
		} catch (deleteError) {
			setError(deleteError.message);
		} finally {
			setDeletingId(null);
		}
	}

	const characterCount = [...draft].length;
	const tooLong = characterCount > MAX_CHARACTERS;
	function discardSharedContent() {
		setDraft('');
		setSharePending(false);
		setNotice('Shared content discarded.');
	}

	return (
		<section className="catch-panel" aria-labelledby="catch-title">
			<div className="catch-heading">
				<div>
					<h2 id="catch-title">Catch</h2>
					<p>Quick notes that stay available for one hour.</p>
				</div>
				<span className="catch-capacity">{activeItems.length} / 20 active</span>
			</div>
			<form className="catch-compose" onSubmit={(event) => void saveCatch(event)}>
				<label className="catch-input-label" htmlFor="catch-draft">Text, link, or media</label>
				<textarea
					id="catch-draft"
					ref={textareaRef}
					className="catch-input"
					value={draft}
					onChange={(event) => setDraft(event.target.value)}
					onKeyDown={handleDraftKeyDown}
					maxLength={20000}
					rows={3}
					placeholder="Paste a link or write a quick note…"
					aria-describedby="catch-compose-help catch-character-count"
				/>
				<MediaAttachments content={draft} className="catch-media-preview" />
				<input
					ref={mediaInputRef}
					className="media-file-input"
					type="file"
					accept="image/*,audio/*,video/*"
					multiple
					aria-label="Choose images, audio, or video"
					tabIndex={-1}
					onChange={(event) => void addMediaFiles(event)}
				/>
				<div className="catch-compose-footer">
					<p id="catch-compose-help" className="muted">Enter saves · Shift+Enter adds a line · Up to 20 MB per media file</p>
					<span id="catch-character-count" className={tooLong ? 'error catch-character-count' : 'muted catch-character-count'}>{characterCount.toLocaleString()} / 10,000</span>
					<div className="catch-actions">
						<ActionIconButton icon="paste" label={pasting ? 'Pasting from clipboard' : 'Paste from clipboard'} className="button-secondary" onClick={() => void pasteFromClipboard()} disabled={pasting || saving} />
						<ActionIconButton icon="media" label={uploadingMedia ? 'Adding media' : 'Add media'} className="button-secondary" onClick={() => mediaInputRef.current?.click()} disabled={uploadingMedia || saving || activeItems.length >= 20} />
						<ActionIconButton icon="save" label={saving ? 'Saving catch item' : sharePending ? 'Confirm and save shared content' : 'Save catch item'} type="submit" disabled={saving || !draft.length || tooLong || activeItems.length >= 20} />
					</div>
				</div>
			</form>
			{sharePending && (
				<div className="catch-share-confirm" role="status">
					<p>Shared content is ready. Review it above, then confirm to save it to Catch.</p>
					<ActionIconButton icon="delete" label="Discard shared content" className="button-secondary" onClick={discardSharedContent} />
				</div>
			)}
			{error && <p className="error catch-feedback" role="alert">{error}</p>}
			{notice && <p className="success catch-feedback" role="status">{notice}</p>}
			{loading ? (
				<div className="catch-loading" role="status" aria-label="Loading Catch">
					<span />
					<span />
					<span />
				</div>
			) : activeItems.length === 0 ? (
				<p className="muted catch-empty">Nothing caught yet.</p>
			) : (
				<ul className="catch-list" aria-label="Active Catch items">
					{activeItems.map((item) => (
						<li className="catch-item" key={item.id}>
							<div className="catch-item-content">
								<CatchContent content={stripMediaReferences(item.content)} />
								<MediaAttachments content={item.content} />
							</div>
							<div className="catch-item-footer">
								<time dateTime={item.expiresAt} className="catch-countdown">Expires in {formatCatchCountdown(item.expiresAt, now)}</time>
								<div className="catch-actions">
									<ActionIconButton icon="copy" label={copiedId === item.id ? 'Catch item copied' : 'Copy catch item'} className="button-secondary" onClick={() => void copyItem(item)} />
									<ActionIconButton icon="delete" label={deletingId === item.id ? 'Deleting catch item' : 'Delete catch item'} className="button-danger" onClick={() => void deleteItem(item)} disabled={deletingId === item.id} />
								</div>
							</div>
						</li>
					))}
				</ul>
			)}
		</section>
	);
}
