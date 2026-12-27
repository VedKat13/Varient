import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiRequest } from '../../services/api.js';
import { formatCatchCountdown, splitCatchLinks } from '../../lib/catchFormatting.js';

const MAX_CHARACTERS = 10000;
const REFRESH_INTERVAL_MS = 10000;

function CatchContent({ content }) {
	return splitCatchLinks(content).map((part, index) => part.type === 'link'
		? <a key={`${part.href}-${index}`} href={part.href} target="_blank" rel="noopener noreferrer">{part.value}</a>
		: <span key={`text-${index}`}>{part.value}</span>);
}

export default function CatchPanel() {
	const [searchParams, setSearchParams] = useSearchParams();
	const [items, setItems] = useState([]);
	const [draft, setDraft] = useState('');
	const [sharePending, setSharePending] = useState(false);
	const [now, setNow] = useState(Date.now());
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [pasting, setPasting] = useState(false);
	const [deletingId, setDeletingId] = useState(null);
	const [copiedId, setCopiedId] = useState(null);
	const [error, setError] = useState('');
	const [notice, setNotice] = useState('');
	const requestInFlight = useRef(false);
	const mounted = useRef(true);
	const textareaRef = useRef(null);

	const refresh = useCallback(async () => {
		if (requestInFlight.current) return;
		requestInFlight.current = true;
		try {
			const { items: result } = await apiRequest('/api/v1/catch');
			if (mounted.current) {
				setItems(result);
				setError('');
			}
		} catch (loadError) {
			if (mounted.current) setError(loadError.message);
		} finally {
			requestInFlight.current = false;
			if (mounted.current) setLoading(false);
		}
	}, []);

	useEffect(() => {
		mounted.current = true;
		void refresh();
		const refreshOnFocus = () => void refresh();
		const refreshOnVisibility = () => {
			if (document.visibilityState === 'visible') void refresh();
		};
		const refreshTimer = window.setInterval(() => {
			if (document.visibilityState === 'visible') void refresh();
		}, REFRESH_INTERVAL_MS);
		const clockTimer = window.setInterval(() => setNow(Date.now()), 1000);
		window.addEventListener('focus', refreshOnFocus);
		document.addEventListener('visibilitychange', refreshOnVisibility);
		return () => {
			mounted.current = false;
			window.clearInterval(refreshTimer);
			window.clearInterval(clockTimer);
			window.removeEventListener('focus', refreshOnFocus);
			document.removeEventListener('visibilitychange', refreshOnVisibility);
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
			await navigator.clipboard.writeText(item.content);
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
				<label className="catch-input-label" htmlFor="catch-draft">Text or link</label>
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
				<div className="catch-compose-footer">
					<p id="catch-compose-help" className="muted">Enter saves · Shift+Enter adds a line</p>
					<span id="catch-character-count" className={tooLong ? 'error catch-character-count' : 'muted catch-character-count'}>{characterCount.toLocaleString()} / 10,000</span>
					<div className="catch-actions">
						<button className="button-secondary" type="button" onClick={() => void pasteFromClipboard()} disabled={pasting || saving}>
							{pasting ? 'Pasting…' : 'Paste'}
						</button>
						<button type="submit" disabled={saving || !draft.length || tooLong || activeItems.length >= 20}>
							{saving ? 'Saving…' : sharePending ? 'Confirm and save' : 'Save'}
						</button>
					</div>
				</div>
			</form>
			{sharePending && (
				<div className="catch-share-confirm" role="status">
					<p>Shared content is ready. Review it above, then confirm to save it to Catch.</p>
					<button className="button-secondary" type="button" onClick={discardSharedContent}>Discard shared content</button>
				</div>
			)}
			{error && <p className="error catch-feedback" role="alert">{error}</p>}
			{notice && <p className="success catch-feedback" role="status">{notice}</p>}
			{loading ? (
				<p className="muted catch-empty">Loading Catch…</p>
			) : activeItems.length === 0 ? (
				<p className="muted catch-empty">Nothing caught yet.</p>
			) : (
				<ul className="catch-list" aria-label="Active Catch items">
					{activeItems.map((item) => (
						<li className="catch-item" key={item.id}>
							<div className="catch-item-content"><CatchContent content={item.content} /></div>
							<div className="catch-item-footer">
								<time dateTime={item.expiresAt} className="catch-countdown">Expires in {formatCatchCountdown(item.expiresAt, now)}</time>
								<div className="catch-actions">
									<button className="button-secondary" type="button" onClick={() => void copyItem(item)}>{copiedId === item.id ? 'Copied' : 'Copy'}</button>
									<button className="button-danger" type="button" onClick={() => void deleteItem(item)} disabled={deletingId === item.id}>
										{deletingId === item.id ? 'Deleting…' : 'Delete'}
									</button>
								</div>
							</div>
						</li>
					))}
				</ul>
			)}
		</section>
	);
}
