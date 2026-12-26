import { useEffect, useRef, useState } from 'react';

export default function CopyHashButton({ hash, label = 'Copy' }) {
	const [copied, setCopied] = useState(false);
	const [error, setError] = useState('');
	const resetTimer = useRef(null);

	useEffect(() => () => window.clearTimeout(resetTimer.current), []);

	async function copyHash() {
		setError('');
		setCopied(false);
		window.clearTimeout(resetTimer.current);
		try {
			await navigator.clipboard.writeText(hash.trim());
			setCopied(true);
			resetTimer.current = window.setTimeout(() => setCopied(false), 1500);
		} catch {
			setError('Clipboard failed.');
		}
	}

	return (
		<span className="copy-hash-control">
			<button
				className="btn-flat"
				type="button"
				onClick={() => void copyHash()}
				aria-label={`Copy commit hash ${hash.trim()}`}
			>
				{copied ? 'Copied' : label}
			</button>
			{error && <span className="copy-hash-error" role="alert">{error}</span>}
		</span>
	);
}
