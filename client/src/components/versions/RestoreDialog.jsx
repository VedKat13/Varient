import Dialog from '../ui/Dialog.jsx';
import { shortHash } from '../../lib/formatTime.js';

export default function RestoreDialog({
	commit,
	branchName,
	currentContent,
	isDirtyDraft,
	commitMessage,
	onCommitMessageChange,
	restoring,
	error,
	onClose,
	onRestore,
	onCommitThenRestore,
}) {
	return (
		<Dialog
			open={Boolean(commit)}
			title={commit ? `Restore “${commit.message}”?` : 'Restore snapshot'}
			titleId="restore-preview-title"
			wide
			onClose={() => !restoring && onClose()}
			footer={
				<>
					<button className="button-secondary" type="button" onClick={onClose} disabled={restoring}>
						Cancel
					</button>
					{isDirtyDraft ? (
						<button
							type="button"
							onClick={onCommitThenRestore}
							disabled={restoring || !commitMessage.trim()}
						>
							{restoring ? 'Committing & restoring…' : 'Commit my changes, then restore'}
						</button>
					) : (
						<button type="button" onClick={onRestore} disabled={restoring}>
							{restoring ? 'Restoring…' : 'Create restore commit'}
						</button>
					)}
				</>
			}
		>
			{commit && (
				<>
					<p className="commit-meta" style={{ margin: 0 }}>
						<span>{commit.authorName}</span>
						<span>·</span>
						<span>{new Date(commit.createdAt).toLocaleString()}</span>
						<span className="hash-chip">{shortHash(commit.hash)}</span>
					</p>
					<p style={{ margin: 0 }}>
						Restoring creates a new commit on <strong>{branchName}</strong>. Existing history stays untouched.
					</p>
					{error && <p className="error" role="alert">{error}</p>}
					{isDirtyDraft && (
						<div className="warning" role="alert">
							<p>
								You have saved changes on <strong>{branchName}</strong> that have not been committed yet.
								Direct restore is blocked so those changes are not lost.
							</p>
							<label>
								Commit message for current changes
								<input
									value={commitMessage}
									onChange={(event) => onCommitMessageChange(event.target.value)}
									maxLength={500}
									disabled={restoring}
								/>
							</label>
						</div>
					)}
					<div className="restore-preview-content">
						<div>
							<strong>Current saved draft</strong>
							<pre>{currentContent ?? ''}</pre>
						</div>
						<div>
							<strong>Selected snapshot</strong>
							<pre>{commit.content}</pre>
						</div>
					</div>
				</>
			)}
		</Dialog>
	);
}
