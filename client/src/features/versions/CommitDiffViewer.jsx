import { useState } from 'react';
import CopyHashButton from '../../components/ui/CopyHashButton.jsx';
import { shortHash } from '../../lib/formatTime.js';

function renderTokens(tokens, fallbackText, highlightKind) {
	if (!tokens) return fallbackText || '\u00a0';
	return tokens.map((token, idx) => {
		if (token.kind === highlightKind) {
			return (
				<mark
					key={idx}
					className={highlightKind === 'added' ? 'diff-word-added' : 'diff-word-removed'}
				>
					{token.value}
				</mark>
			);
		}
		return <span key={idx}>{token.value}</span>;
	});
}

export default function CommitDiffViewer({ comparison }) {
	const [viewMode, setViewMode] = useState('unified');
	const rows = comparison.rows ?? [];

	return (
		<div className="diff-viewer" aria-label="Commit comparison">
			<div className="diff-summary">
				<strong>{comparison.from.branchName}: {comparison.from.message}</strong>
				<span aria-hidden="true">→</span>
				<strong>{comparison.to.branchName}: {comparison.to.message}</strong>
				<span className="diff-counts">
					<span className="diff-added-count">+{comparison.addedLines}</span>
					<span className="diff-removed-count">−{comparison.removedLines}</span>
				</span>
				{rows.length > 0 && (
					<div className="diff-toggle" role="group" aria-label="Diff layout">
						<button
							type="button"
							className={`btn-flat${viewMode === 'unified' ? ' is-active' : ''}`}
							aria-pressed={viewMode === 'unified'}
							onClick={() => setViewMode('unified')}
						>
							Unified
						</button>
						<button
							type="button"
							className={`btn-flat${viewMode === 'split' ? ' is-active' : ''}`}
							aria-pressed={viewMode === 'split'}
							onClick={() => setViewMode('split')}
						>
							Side by side
						</button>
					</div>
				)}
			</div>

			<div className="diff-commits">
				<span>
					From{' '}
					{comparison.from.hash ? (
						<><span className="hash-chip">{shortHash(comparison.from.hash)}</span> <CopyHashButton hash={comparison.from.hash} /></>
					) : (
						<span className="hash-chip">empty</span>
					)}
				</span>
				<span>
					To{' '}
					{comparison.to.isDraft ? (
						<span className="tag-inherited">draft</span>
					) : comparison.to.hash ? (
						<><span className="hash-chip">{shortHash(comparison.to.hash)}</span> <CopyHashButton hash={comparison.to.hash} /></>
					) : (
						<span className="hash-chip">empty</span>
					)}
				</span>
			</div>

			{comparison.parts.length === 0 ? (
				<p className="empty-state">The snapshots are identical.</p>
			) : rows.length === 0 ? (
				<pre className="diff-content">{comparison.parts.flatMap((part, partIndex) => {
					const lines = part.value.match(/[^\n]*\n|[^\n]+$/g) ?? [];
					return lines.map((line, lineIndex) => (
						<span
							className={`diff-line ${part.added ? 'diff-added' : ''} ${part.removed ? 'diff-removed' : ''}`}
							key={`${partIndex}-${lineIndex}`}
						>
							<span className="diff-mark">{part.added ? '+' : part.removed ? '−' : ' '}</span>
							<span>{line.replace(/\n$/, '') || '\u00a0'}</span>
						</span>
					));
				})}</pre>
			) : viewMode === 'unified' ? (
				<div className="diff-content">
					{rows.flatMap((row, idx) => {
						if (row.type === 'equal') {
							return (
								<div className="diff-row" key={idx}>
									<span className="diff-linenum">{row.oldLine}</span>
									<span className="diff-linenum">{row.newLine}</span>
									<span className="diff-mark"> </span>
									<span className="diff-text">{row.leftText || '\u00a0'}</span>
								</div>
							);
						}
						if (row.type === 'remove') {
							return (
								<div className="diff-row diff-removed" key={idx}>
									<span className="diff-linenum">{row.oldLine}</span>
									<span className="diff-linenum" />
									<span className="diff-mark">−</span>
									<span className="diff-text">{row.leftText || '\u00a0'}</span>
								</div>
							);
						}
						if (row.type === 'add') {
							return (
								<div className="diff-row diff-added" key={idx}>
									<span className="diff-linenum" />
									<span className="diff-linenum">{row.newLine}</span>
									<span className="diff-mark">+</span>
									<span className="diff-text">{row.rightText || '\u00a0'}</span>
								</div>
							);
						}
						return [
							<div className="diff-row diff-removed" key={`${idx}-l`}>
								<span className="diff-linenum">{row.oldLine}</span>
								<span className="diff-linenum" />
								<span className="diff-mark">−</span>
								<span className="diff-text">{renderTokens(row.leftTokens, row.leftText, 'removed')}</span>
							</div>,
							<div className="diff-row diff-added" key={`${idx}-r`}>
								<span className="diff-linenum" />
								<span className="diff-linenum">{row.newLine}</span>
								<span className="diff-mark">+</span>
								<span className="diff-text">{renderTokens(row.rightTokens, row.rightText, 'added')}</span>
							</div>,
						];
					})}
				</div>
			) : (
				<div className="diff-side-by-side">
					{rows.map((row, idx) => (
						<div className="diff-split-row" key={idx}>
							<div className={`diff-split-cell${row.type === 'remove' || row.type === 'replace' ? ' diff-removed' : row.type === 'add' ? ' diff-empty-cell' : ''}`}>
								<span className="diff-linenum">{row.oldLine ?? ''}</span>
								<span className="diff-text">
									{row.type === 'replace'
										? renderTokens(row.leftTokens, row.leftText, 'removed')
										: row.type === 'add'
											? '\u00a0'
											: (row.leftText || '\u00a0')}
								</span>
							</div>
							<div className={`diff-split-cell${row.type === 'add' || row.type === 'replace' ? ' diff-added' : row.type === 'remove' ? ' diff-empty-cell' : ''}`}>
								<span className="diff-linenum">{row.newLine ?? ''}</span>
								<span className="diff-text">
									{row.type === 'replace'
										? renderTokens(row.rightTokens, row.rightText, 'added')
										: row.type === 'remove'
											? '\u00a0'
											: (row.rightText || '\u00a0')}
								</span>
							</div>
						</div>
					))}
				</div>
			)}
		</div>
	);
}
