import { useEffect, useRef, useState } from 'react';
import ActionIconButton from './ActionIconButton.jsx';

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
			<ActionIconButton
				icon="copy"
				className="btn-flat"
				label={copied ? 'Commit hash copied' : `${label} commit hash ${hash.trim()}`}
				onClick={() => void copyHash()}
			/>
			{error && <span className="copy-hash-error" role="alert">{error}</span>}
		</span>
	);
}
