import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import AppShell from '../../components/layout/AppShell.jsx';
import ActionIconButton from '../../components/ui/ActionIconButton.jsx';
import BranchMenu from '../../components/ui/BranchMenu.jsx';
import CopyHashButton from '../../components/ui/CopyHashButton.jsx';
import Dialog from '../../components/ui/Dialog.jsx';
import { getBranchHistory, getBranchStatus, getUnmergedCommits } from '../../lib/branchHistory.js';
import { shortHash } from '../../lib/formatTime.js';
import { apiRequest } from '../../services/api.js';

export default function BranchesPage() {
	const { projectId, documentId } = useParams();
	const navigate = useNavigate();
	const [searchParams] = useSearchParams();
	const basePath = `/projects/${projectId}/documents/${documentId}`;
	const returnBranch = searchParams.get('branch') || 'main';
	const branchQuery = returnBranch !== 'main' ? `?branch=${encodeURIComponent(returnBranch)}` : '';
	const [projectName, setProjectName] = useState('');
	const [document, setDocument] = useState(null);
	const [branches, setBranches] = useState([]);
	const [archivedBranches, setArchivedBranches] = useState([]);
	const [commits, setCommits] = useState([]);
	const [createOpen, setCreateOpen] = useState(false);
	const [sourceBranchName, setSourceBranchName] = useState(returnBranch);
	const [sourceCommitId, setSourceCommitId] = useState('');
	const [newBranchName, setNewBranchName] = useState('');
	const [editingBranchId, setEditingBranchId] = useState(null);
	const [branchRenameName, setBranchRenameName] = useState('');
	const [savingBranchId, setSavingBranchId] = useState(null);
	const [deleteCandidate, setDeleteCandidate] = useState(null);
	const [deletingBranchId, setDeletingBranchId] = useState(null);
	const [archivingBranchId, setArchivingBranchId] = useState(null);
	const [loading, setLoading] = useState(true);
	const [creating, setCreating] = useState(false);
	const [createError, setCreateError] = useState('');
	const [error, setError] = useState('');

	useEffect(() => {
		let active = true;
		setLoading(true);
		setError('');
		Promise.all([
			apiRequest(`/api/v1/projects/${projectId}`),
			apiRequest(`/api/v1/documents/${documentId}`),
			apiRequest(`/api/v1/documents/${documentId}/branches`),
			apiRequest(`/api/v1/documents/${documentId}/branches/archived`),
			apiRequest(`/api/v1/documents/${documentId}/commits`),
		])
			.then(([projectRes, documentResult, branchResult, archivedResult, commitResult]) => {
				if (!active) return;
				setProjectName(projectRes.project.name);
				setDocument(documentResult.document);
				setBranches(branchResult.branches);
				setArchivedBranches(archivedResult.branches);
				setCommits(commitResult.commits);
			})
			.catch((loadError) => {
				if (active) setError(loadError.message);
			})
			.finally(() => {
				if (active) setLoading(false);
			});
		return () => { active = false; };
	}, [projectId, documentId]);

	useEffect(() => {
		if (!branches.length) return;
		const initial = branches.find(({ name }) => name === returnBranch) ?? branches[0];
		setSourceBranchName((name) => branches.some((b) => b.name === name) ? name : initial.name);
	}, [branches, returnBranch]);

	const activeBranch = branches.find(({ name }) => name === returnBranch);
	const sourceBranch = branches.find(({ name }) => name === sourceBranchName);
	const sourceCommits = getBranchHistory(sourceBranch, commits);

	useEffect(() => {
		setSourceCommitId((current) => sourceCommits.some(({ id }) => id === current)
			? current
			: sourceBranch?.headCommitId ?? sourceCommits[0]?.id ?? '');
	}, [sourceBranch?.headCommitId, sourceBranchName, commits]);

	async function refreshBranchData() {
		const [branchResult, archivedResult, commitResult] = await Promise.all([
			apiRequest(`/api/v1/documents/${documentId}/branches`),
			apiRequest(`/api/v1/documents/${documentId}/branches/archived`),
			apiRequest(`/api/v1/documents/${documentId}/commits`),
		]);
		setBranches(branchResult.branches);
		setArchivedBranches(archivedResult.branches);
		setCommits(commitResult.commits);
	}

	async function archiveBranch(branch) {
		setArchivingBranchId(branch.id);
		setError('');
		try {
			await apiRequest(`/api/v1/documents/${documentId}/branches/${encodeURIComponent(branch.name)}/archive`, { method: 'POST' });
			await refreshBranchData();
			if (returnBranch === branch.name) navigate(`${basePath}?branch=main`, { replace: true });
		} catch (archiveError) {
			setError(archiveError.message);
		} finally {
			setArchivingBranchId(null);
		}
	}

	async function restoreArchivedBranch(branch) {
		setArchivingBranchId(branch.id);
		setError('');
		try {
			await apiRequest(`/api/v1/documents/${documentId}/branches/${encodeURIComponent(branch.name)}/restore`, { method: 'POST' });
			await refreshBranchData();
		} catch (restoreError) {
			setError(restoreError.message);
		} finally {
			setArchivingBranchId(null);
		}
	}

	async function createBranch(event) {
		event.preventDefault();
		if (!sourceBranch || !sourceCommitId) return;
		setCreating(true);
		setCreateError('');
		try {
			const { branch } = await apiRequest(`/api/v1/documents/${documentId}/branches`, {
				method: 'POST',
				body: {
					name: newBranchName,
					fromBranchName: sourceBranchName,
					fromCommitId: sourceCommitId,
				},
			});
			setNewBranchName('');
			setCreateOpen(false);
			await refreshBranchData();
			navigate(`${basePath}?branch=${encodeURIComponent(branch.name)}`);
		} catch (submitError) {
			setCreateError(submitError.message);
		} finally {
			setCreating(false);
		}
	}

	async function saveBranchRename(event, branch) {
		event.preventDefault();
		setSavingBranchId(branch.id);
		setError('');
		try {
			const { branch: renamed } = await apiRequest(
				`/api/v1/documents/${documentId}/branches/${encodeURIComponent(branch.name)}/name`,
				{ method: 'PATCH', body: { name: branchRenameName } },
			);
			setEditingBranchId(null);
			setBranchRenameName('');
			await refreshBranchData();
			if (returnBranch === branch.name) {
				navigate(`${basePath}/branches?branch=${encodeURIComponent(renamed.name)}`, { replace: true });
			}
		} catch (renameError) {
			setError(renameError.message);
		} finally {
			setSavingBranchId(null);
		}
	}

	function requestDeleteBranch(branch) {
		if (branch.name === 'main') return;
		const unmergedCommits = getUnmergedCommits(branch, branches, commits);
		setDeleteCandidate({ branch, unmergedCommits });
	}

	async function confirmDeleteBranch() {
		if (!deleteCandidate) return;
		const { branch } = deleteCandidate;
		setDeletingBranchId(branch.id);
		setError('');
		try {
			await apiRequest(`/api/v1/documents/${documentId}/branches/${encodeURIComponent(branch.name)}`, {
				method: 'DELETE',
			});
			setDeleteCandidate(null);
			await refreshBranchData();
			if (returnBranch === branch.name) {
				navigate(`${basePath}?branch=main`, { replace: true });
			}
		} catch (deleteError) {
			setError(deleteError.message);
			setDeleteCandidate(null);
		} finally {
			setDeletingBranchId(null);
		}
	}

	return (
		<AppShell
			projectId={projectId}
			documentId={documentId}
			branchName={returnBranch}
			historyCount={getBranchHistory(activeBranch, commits).length}
			breadcrumbs={[
				{ label: projectName || 'Project', to: `/projects/${projectId}` },
				{ label: document?.name || 'Document', to: `${basePath}${branchQuery}` },
				{ label: 'Branches' },
			]}
			branchMenu={
				<BranchMenu
					branches={branches}
					currentBranch={returnBranch}
					onSelectBranch={(next) => navigate(`${basePath}/branches?branch=${encodeURIComponent(next)}`, { replace: true })}
					managePath={`${basePath}/branches${branchQuery}`}
				/>
			}
			topBarActions={
				<>
					<Link className="button-secondary" to={`${basePath}/merge${branchQuery}`}>Merge</Link>
					<button type="button" onClick={() => { setCreateError(''); setCreateOpen(true); }}>
						New branch
					</button>
				</>
			}
		>
			<main className="page-body">
				<div className="page-intro">
					<div>
						<h1>Branches</h1>
						<p>Develop parallel versions of this document without copying files.</p>
					</div>
					<span className="hash-chip">{branches.length} branch{branches.length === 1 ? '' : 'es'}</span>
				</div>

				{error && <p className="error" role="alert">{error}</p>}

				{loading ? (
					<p className="muted">Loading branches…</p>
				) : branches.length === 0 ? (
					<p className="empty-state">No branches found.</p>
				) : (
					<div className="branch-list">
						{branches.map((branch) => {
							const origin = branch.createdFromCommit;
							const mainBranch = branches.find((entry) => entry.name === 'main');
							const status = getBranchStatus(branch, mainBranch, commits);
							return (
								<article className="panel branch-card" key={branch.id}>
									<div className="branch-card-heading">
										<div style={{ display: 'grid', gap: 4 }}>
											<div className="branch-card-title">
												<h3 style={{ margin: 0 }}>{branch.name}</h3>
												{branch.name === returnBranch && <span className="tag-head">ACTIVE</span>}
												{status.hasUncommittedChanges && <span className="tag-inherited">uncommitted</span>}
												{!status.isMain && status.isMerged && <span className="tag-merged">merged</span>}
												{!status.isMain && status.ahead > 0 && (
													<span className="tag-inherited">{status.ahead} ahead</span>
												)}
												{!status.isMain && status.behind > 0 && (
													<span className="tag-neutral">{status.behind} behind</span>
												)}
											</div>
											<div className="commit-meta">
												<span>Head: {branch.headCommit?.message ?? 'No commit'}</span>
												{branch.headCommit && (
													<>
														<span className="hash-chip">{shortHash(branch.headCommit.hash)}</span>
														<CopyHashButton hash={branch.headCommit.hash} />
													</>
												)}
											</div>
											{origin && (
												<div className="commit-meta">
													<span>From {branch.createdFromBranch?.name ?? origin.branch.name}: {origin.message}</span>
													<span className="hash-chip">{shortHash(origin.hash)}</span>
												</div>
											)}
										</div>
										<div className="actions-row">
											<button
												className="button-secondary"
												type="button"
												onClick={() => navigate(`${basePath}?branch=${encodeURIComponent(branch.name)}`)}
											>
												Open in editor
											</button>
											{branch.name !== 'main' && (
												<Link
													className="btn-flat"
													to={`${basePath}/merge?source=${encodeURIComponent(branch.name)}&target=main`}
												>
													Merge → main
												</Link>
											)}
										</div>
									</div>

									{branch.name !== 'main' && (
										<div className="branch-management-actions">
											{editingBranchId === branch.id ? (
												<form className="inline-edit-form" style={{ borderTop: 'none', paddingTop: 0, width: '100%' }} onSubmit={(event) => void saveBranchRename(event, branch)}>
													<label>
														New branch name
														<input
															value={branchRenameName}
															onChange={(event) => setBranchRenameName(event.target.value)}
															required
															maxLength={100}
															autoFocus
														/>
													</label>
													<ActionIconButton icon="save" label={savingBranchId === branch.id ? 'Saving branch name' : `Save branch name ${branchRenameName}`} type="submit" disabled={savingBranchId === branch.id} />
													<button className="button-secondary" type="button" onClick={() => setEditingBranchId(null)} disabled={savingBranchId === branch.id}>
														Cancel
													</button>
												</form>
											) : (
												<>
													<ActionIconButton
														icon="edit"
														className="btn-flat"
														label={`Rename branch ${branch.name}`}
														onClick={() => {
															setBranchRenameName(branch.name);
															setEditingBranchId(branch.id);
															setError('');
														}}
													/>
													<ActionIconButton icon="archive" className="btn-flat" label={archivingBranchId === branch.id ? `Archiving branch ${branch.name}` : `Archive branch ${branch.name}`} onClick={() => void archiveBranch(branch)} disabled={archivingBranchId === branch.id} />
													<ActionIconButton
														icon="delete"
														className="btn-flat btn-flat--danger"
														label={deletingBranchId === branch.id ? `Deleting branch ${branch.name}` : `Delete branch ${branch.name}`}
														onClick={() => requestDeleteBranch(branch)}
														disabled={deletingBranchId === branch.id}
													/>
												</>
											)}
										</div>
									)}
								</article>
							);
						})}
					</div>
				)}
					{archivedBranches.length > 0 && (
						<section className="section" aria-label="Archived branches">
							<h2>Archived branches</h2>
							<div className="branch-list">
								{archivedBranches.map((branch) => (
									<article className="panel branch-card" key={branch.id}>
										<div className="branch-card-heading">
											<strong>{branch.name}</strong>
											<ActionIconButton icon="restore" label={archivingBranchId === branch.id ? `Restoring branch ${branch.name}` : `Restore branch ${branch.name}`} className="button-secondary" onClick={() => void restoreArchivedBranch(branch)} disabled={archivingBranchId === branch.id} />
										</div>
									</article>
								))}
							</div>
						</section>
					)}
			</main>

			<Dialog
				open={createOpen}
				title="New branch"
				titleId="new-branch-title"
				onClose={() => !creating && setCreateOpen(false)}
				footer={
					<>
						<button className="button-secondary" type="button" onClick={() => setCreateOpen(false)} disabled={creating}>Cancel</button>
						<button type="submit" form="create-branch-form" disabled={creating || !newBranchName.trim() || !sourceCommitId}>
							{creating ? 'Creating…' : 'Create branch'}
						</button>
					</>
				}
			>
				<form id="create-branch-form" className="stack" style={{ marginTop: 0 }} onSubmit={(event) => void createBranch(event)}>
					<label>
						Branch name
						<input
							value={newBranchName}
							onChange={(event) => setNewBranchName(event.target.value)}
							required
							maxLength={100}
							autoFocus
							placeholder="e.g. stronger-intro"
						/>
					</label>
					<label>
						Source branch
						<select value={sourceBranchName} onChange={(event) => setSourceBranchName(event.target.value)}>
							{branches.map((branch) => <option key={branch.id} value={branch.name}>{branch.name}</option>)}
						</select>
					</label>
					<label>
						Starting commit
						<select value={sourceCommitId} onChange={(event) => setSourceCommitId(event.target.value)} required>
							{sourceCommits.map((commit) => (
								<option key={commit.id} value={commit.id}>
									{commit.message} · {shortHash(commit.hash)}
								</option>
							))}
						</select>
					</label>
					{createError && <p className="error" role="alert">{createError}</p>}
				</form>
			</Dialog>

			<Dialog
				open={Boolean(deleteCandidate)}
				title={`Delete branch “${deleteCandidate?.branch.name ?? ''}”?`}
				titleId="delete-branch-title"
				onClose={() => deletingBranchId === null && setDeleteCandidate(null)}
				footer={
					deleteCandidate && (
						<>
							<button className="button-secondary" type="button" onClick={() => setDeleteCandidate(null)} disabled={deletingBranchId !== null}>
								Cancel
							</button>
							<ActionIconButton
								icon="delete"
								className="button-danger"
								label={deletingBranchId === deleteCandidate.branch.id
									? `Deleting branch ${deleteCandidate.branch.name}`
									: deleteCandidate.unmergedCommits.length > 0
										? `Delete unmerged branch ${deleteCandidate.branch.name}`
										: `Delete branch ${deleteCandidate.branch.name}`}
								onClick={() => void confirmDeleteBranch()}
								disabled={deletingBranchId !== null}
							/>
						</>
					)
				}
			>
				{deleteCandidate && (
					<>
						{deleteCandidate.unmergedCommits.length > 0 ? (
							<div className="warning" role="alert">
								<p>
									This branch has <strong>{deleteCandidate.unmergedCommits.length} unmerged commit{deleteCandidate.unmergedCommits.length === 1 ? '' : 's'}</strong> not in <strong>main</strong>. Deleting it will permanently lose:
								</p>
								<ul>
									{deleteCandidate.unmergedCommits.slice(0, 5).map((commit) => (
										<li key={commit.id}>{commit.message}</li>
									))}
									{deleteCandidate.unmergedCommits.length > 5 && (
										<li>…and {deleteCandidate.unmergedCommits.length - 5} more</li>
									)}
								</ul>
							</div>
						) : (
							<p>This branch has no unmerged commits relative to <strong>main</strong>. Shared history will remain intact.</p>
						)}
						{deleteCandidate.branch.hasUncommittedChanges && (
							<div className="warning" role="alert">
								<p>
									Uncommitted draft changes on <strong>{deleteCandidate.branch.name}</strong> will also be permanently deleted.
								</p>
							</div>
						)}
						<p style={{ margin: 0 }}>This action cannot be undone.</p>
					</>
				)}
			</Dialog>
		</AppShell>
	);
}
