import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import AppShell from '../../components/layout/AppShell.jsx';
import BranchMenu from '../../components/ui/BranchMenu.jsx';
import CopyHashButton from '../../components/ui/CopyHashButton.jsx';
import RestoreDialog from '../../components/versions/RestoreDialog.jsx';
import { getBranchHistory } from '../../lib/branchHistory.js';
import { buildHistoryGraph } from '../../lib/historyGraph.js';
import { formatRelativeTime, shortHash } from '../../lib/formatTime.js';
import { apiRequest } from '../../services/api.js';

export default function HistoryPage() {
	const { projectId, documentId } = useParams();
	const navigate = useNavigate();
	const [searchParams, setSearchParams] = useSearchParams();
	const branchName = searchParams.get('branch') || 'main';
	const [projectName, setProjectName] = useState('');
	const [document, setDocument] = useState(null);
	const [branches, setBranches] = useState([]);
	const [branchDraft, setBranchDraft] = useState(null);
	const [allCommits, setAllCommits] = useState([]);
	const [selectedCommit, setSelectedCommit] = useState(null);
	const [snapshotLoading, setSnapshotLoading] = useState(false);
	const [restoreCandidate, setRestoreCandidate] = useState(null);
	const [restoreCommitMessage, setRestoreCommitMessage] = useState('Save changes before restore');
	const [restoreBlockedDirty, setRestoreBlockedDirty] = useState(false);
	const [restoreError, setRestoreError] = useState('');
	const [restoring, setRestoring] = useState(false);
	const [notice, setNotice] = useState('');
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState('');

	const activeBranch = branches.find((entry) => entry.name === branchName);
	const commits = getBranchHistory(activeBranch, allCommits);
	const historyGraph = buildHistoryGraph(commits);
	const docBase = `/projects/${projectId}/documents/${documentId}`;
	const branchQuery = branchName !== 'main' ? `?branch=${encodeURIComponent(branchName)}` : '';

	async function loadData() {
		const [projectRes, docRes, branchRes, draftRes, commitRes] = await Promise.all([
			apiRequest(`/api/v1/projects/${projectId}`),
			apiRequest(`/api/v1/documents/${documentId}`),
			apiRequest(`/api/v1/documents/${documentId}/branches`),
			apiRequest(`/api/v1/documents/${documentId}/branches/${encodeURIComponent(branchName)}`),
			apiRequest(`/api/v1/documents/${documentId}/commits`),
		]);
		setProjectName(projectRes.project.name);
		setDocument(docRes.document);
		setBranches(branchRes.branches);
		setBranchDraft(draftRes.document);
		setAllCommits(commitRes.commits);
	}

	useEffect(() => {
		let active = true;
		setLoading(true);
		setError('');
		setSelectedCommit(null);
		loadData()
			.catch((loadError) => {
				if (active) setError(loadError.message);
			})
			.finally(() => {
				if (active) setLoading(false);
			});
		return () => { active = false; };
	}, [projectId, documentId, branchName]);

	async function inspectCommit(commitId) {
		setSnapshotLoading(true);
		setError('');
		try {
			const { commit } = await apiRequest(`/api/v1/documents/${documentId}/commits/${commitId}`);
			setSelectedCommit(commit);
			return commit;
		} catch (loadError) {
			setError(loadError.message);
			return null;
		} finally {
			setSnapshotLoading(false);
		}
	}

	async function openRestore(commit) {
		const snapshot = selectedCommit?.id === commit.id
			? selectedCommit
			: await inspectCommit(commit.id);
		if (!snapshot) return;
		setRestoreCommitMessage('Save changes before restore');
		setRestoreBlockedDirty(Boolean(branchDraft?.hasUncommittedChanges));
		setRestoreError('');
		setRestoreCandidate(snapshot);
	}

	async function performRestore(commit, expectedUpdatedAt) {
		const result = await apiRequest(
			`/api/v1/documents/${documentId}/commits/${commit.id}/restore`,
			{
				method: 'POST',
				body: { expectedUpdatedAt, branchName },
			},
		);
		setRestoreCandidate(null);
		setNotice(`Restored “${commit.message}” as a new commit on ${branchName}.`);
		await loadData();
		setSelectedCommit(result.commit);
	}

	async function handleRestore() {
		if (!restoreCandidate || !branchDraft) return;
		setRestoring(true);
		setRestoreError('');
		try {
			await performRestore(restoreCandidate, branchDraft.updatedAt);
		} catch (submitError) {
			const code = submitError.body?.error?.code;
			setRestoreError(submitError.message);
			if (code === 'RESTORE_DIRTY_DRAFT') {
				setRestoreBlockedDirty(true);
			}
		} finally {
			setRestoring(false);
		}
	}

	async function handleCommitThenRestore() {
		if (!restoreCandidate || !branchDraft) return;
		setRestoring(true);
		setRestoreError('');
		try {
			const committed = await apiRequest(`/api/v1/documents/${documentId}/commits`, {
				method: 'POST',
				body: {
					message: restoreCommitMessage.trim(),
					expectedUpdatedAt: branchDraft.updatedAt,
					branchName,
				},
			});
			setRestoreBlockedDirty(false);
			await performRestore(restoreCandidate, committed.document.updatedAt);
		} catch (submitError) {
			const code = submitError.body?.error?.code;
			setRestoreError(submitError.message);
			if (code === 'EMPTY_COMMIT') {
				setRestoreBlockedDirty(false);
				await performRestore(restoreCandidate, branchDraft.updatedAt);
			}
		} finally {
			setRestoring(false);
		}
	}

	return (
		<AppShell
			projectId={projectId}
			documentId={documentId}
			branchName={branchName}
			historyCount={commits.length}
			breadcrumbs={[
				{ label: projectName || 'Project', to: `/projects/${projectId}` },
				{ label: document?.name || 'Document', to: `${docBase}${branchQuery}` },
				{ label: 'History' },
			]}
			branchMenu={
				<BranchMenu
					branches={branches}
					currentBranch={branchName}
					hasUncommittedChanges={Boolean(branchDraft?.hasUncommittedChanges)}
					onSelectBranch={(next) => setSearchParams(next === 'main' ? {} : { branch: next })}
					newBranchPath={`${docBase}/branches${branchQuery}`}
					managePath={`${docBase}/branches${branchQuery}`}
				/>
			}
			topBarActions={
				<button className="button-secondary" type="button" onClick={() => navigate(`${docBase}${branchQuery}`)}>
					Back to editor
				</button>
			}
		>
			<main className="page-body">
				<div className="page-intro">
					<div>
						<h1>History</h1>
						<p>Every commit reachable from <strong>{branchName}</strong>, including inherited and merged commits.</p>
					</div>
					<span className="hash-chip">{commits.length} commit{commits.length === 1 ? '' : 's'}</span>
				</div>

				{error && <p className="error" role="alert">{error}</p>}
				{notice && <p className="success" role="status">{notice}</p>}

				{loading ? (
					<p className="muted">Loading history…</p>
				) : commits.length === 0 ? (
					<p className="empty-state">No commits on this branch yet.</p>
				) : (
					<div className="history-grid">
						<ul className="commit-list">
							{commits.map((commit, index) => {
								const prev = commits[index + 1];
								const graphNode = historyGraph.nodes[index];
								const isSelected = selectedCommit?.id === commit.id;
								return (
									<li
										key={commit.id}
										className={`commit-item${isSelected ? ' is-selected' : index === 0 ? ' is-head' : ''}`}
									>
										<svg
										className="history-graph"
										viewBox={`0 0 ${historyGraph.laneCount * 18} 36`}
										width={historyGraph.laneCount * 18}
										height="36"
										aria-hidden="true"
									>
										{graphNode.firstParentLane !== null && (
											<path
												d={`M ${graphNode.lane * 18 + 9} 12 C ${graphNode.lane * 18 + 9} 24 ${graphNode.firstParentLane * 18 + 9} 20 ${graphNode.firstParentLane * 18 + 9} 36`}
												stroke={graphNode.color}
												className="history-graph-edge"
											/>
										)}
										{graphNode.secondParentLane !== null && (
											<path
												d={`M 9 12 C 9 28 ${graphNode.secondParentLane * 18 + 9} 20 ${graphNode.secondParentLane * 18 + 9} 36`}
												stroke={graphNode.color}
												className="history-graph-edge is-merge-edge"
											/>
										)}
										<circle cx={graphNode.lane * 18 + 9} cy="12" r="5" fill={graphNode.color} />
										{graphNode.isMerge && <circle cx={graphNode.lane * 18 + 9} cy="12" r="8" className="history-graph-merge-ring" />}
									</svg>
									<div className="commit-summary">
											<strong>{commit.message}</strong>
											<div className="commit-meta">
												{index === 0 && <span className="tag-head">HEAD</span>}
												{commit.isInherited && <span className="tag-inherited">from {commit.branchName}</span>}
												<span>{commit.authorName}</span>
												<span>·</span>
												<span title={new Date(commit.createdAt).toLocaleString()}>{formatRelativeTime(commit.createdAt)}</span>
												<span className="hash-chip">{shortHash(commit.hash)}</span>
											</div>
										</div>
										<div className="actions-row">
											<button className="btn-flat" type="button" onClick={() => void inspectCommit(commit.id)}>
												Inspect
											</button>
											{prev && (
												<Link
													className="btn-flat"
													to={`${docBase}/compare?branch=${encodeURIComponent(branchName)}&from=${encodeURIComponent(prev.id)}&to=${encodeURIComponent(commit.id)}`}
												>
													Diff vs prev
												</Link>
											)}
											<button className="btn-flat" type="button" onClick={() => void openRestore(commit)}>
												Restore
											</button>
										</div>
									</li>
								);
							})}
						</ul>

						<section className="snapshot-preview" aria-label="Snapshot preview">
							{snapshotLoading ? (
								<p className="muted">Loading snapshot…</p>
							) : !selectedCommit ? (
								<p className="muted" style={{ margin: 0 }}>Select any commit on the left to inspect its full Markdown snapshot.</p>
							) : (
								<>
									<div className="section-heading">
										<h3 style={{ margin: 0 }}>{selectedCommit.message}</h3>
										<button className="btn-flat" type="button" onClick={() => void openRestore(selectedCommit)}>
											Restore
										</button>
									</div>
									<div className="commit-meta">
										<span>{selectedCommit.authorName}</span>
										<span>·</span>
										<span>{new Date(selectedCommit.createdAt).toLocaleString()}</span>
										<span className="hash-chip">{shortHash(selectedCommit.hash)}</span>
										<CopyHashButton hash={selectedCommit.hash} label="Copy full hash" />
									</div>
									<pre>{selectedCommit.content || '(empty document)'}</pre>
								</>
							)}
						</section>
					</div>
				)}
			</main>

			<RestoreDialog
				commit={restoreCandidate}
				branchName={branchName}
				currentContent={branchDraft?.content ?? ''}
				isDirtyDraft={restoreBlockedDirty || Boolean(branchDraft?.hasUncommittedChanges)}
				commitMessage={restoreCommitMessage}
				onCommitMessageChange={setRestoreCommitMessage}
				restoring={restoring}
				error={restoreError}
				onClose={() => setRestoreCandidate(null)}
				onRestore={() => void handleRestore()}
				onCommitThenRestore={() => void handleCommitThenRestore()}
			/>
		</AppShell>
	);
}
