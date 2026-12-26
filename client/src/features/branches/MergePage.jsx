import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import AppShell from '../../components/layout/AppShell.jsx';
import BranchMenu from '../../components/ui/BranchMenu.jsx';
import { getBranchHistory } from '../../lib/branchHistory.js';
import { assembleMergePreview, getMergePreviewContent, getMergePreviewDraft } from '../../lib/mergePreview.js';
import { apiRequest } from '../../services/api.js';

export default function MergePage() {
	const { projectId, documentId } = useParams();
	const navigate = useNavigate();
	const [searchParams, setSearchParams] = useSearchParams();
	const branchName = searchParams.get('branch') || 'main';
	const [projectName, setProjectName] = useState('');
	const [document, setDocument] = useState(null);
	const [branches, setBranches] = useState([]);
	const [commits, setCommits] = useState([]);
	const [mergeSourceName, setMergeSourceName] = useState(() => searchParams.get('source') || '');
	const [mergeTargetName, setMergeTargetName] = useState(() => searchParams.get('target') || 'main');
	const [mergePreview, setMergePreview] = useState(null);
	const [mergeChoices, setMergeChoices] = useState({});
	const [mergeMessage, setMergeMessage] = useState('');
	const [loading, setLoading] = useState(true);
	const [previewingMerge, setPreviewingMerge] = useState(false);
	const [merging, setMerging] = useState(false);
	const [mergeNotice, setMergeNotice] = useState('');
	const [error, setError] = useState('');

	const docBase = `/projects/${projectId}/documents/${documentId}`;
	const branchQuery = branchName !== 'main' ? `?branch=${encodeURIComponent(branchName)}` : '';
	const activeBranch = branches.find(({ name }) => name === branchName);
	const mergeResultContent = getMergePreviewContent(mergePreview, mergeChoices);
	const mergeDraftContent = getMergePreviewDraft(mergePreview, mergeChoices);
	const unresolvedConflicts = mergePreview?.regions.filter((region, index) =>
		region.type === 'conflict' && !mergeChoices[index]?.type).length ?? 0;

	useEffect(() => {
		let active = true;
		setLoading(true);
		setError('');
		Promise.all([
			apiRequest(`/api/v1/projects/${projectId}`),
			apiRequest(`/api/v1/documents/${documentId}`),
			apiRequest(`/api/v1/documents/${documentId}/branches`),
			apiRequest(`/api/v1/documents/${documentId}/commits`),
		])
			.then(([projectRes, docRes, branchRes, commitRes]) => {
				if (!active) return;
				setProjectName(projectRes.project.name);
				setDocument(docRes.document);
				setBranches(branchRes.branches);
				setCommits(commitRes.commits);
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
		const main = branches.find(({ name }) => name === 'main') ?? branches[0];
		setMergeTargetName((name) => branches.some((b) => b.name === name) ? name : main.name);
		setMergeSourceName((name) => branches.some((b) => b.name === name && b.name !== mergeTargetName)
			? name
			: branches.find((b) => b.name !== mergeTargetName)?.name ?? '');
	}, [branches]);

	async function refreshBranchData() {
		const [branchResult, commitResult] = await Promise.all([
			apiRequest(`/api/v1/documents/${documentId}/branches`),
			apiRequest(`/api/v1/documents/${documentId}/commits`),
		]);
		setBranches(branchResult.branches);
		setCommits(commitResult.commits);
	}

	async function previewBranchMerge() {
		if (!mergeSourceName || !mergeTargetName) return;
		setPreviewingMerge(true);
		setMergeNotice('');
		setError('');
		try {
			const { merge } = await apiRequest(`/api/v1/documents/${documentId}/merge-preview`, {
				method: 'POST',
				body: { sourceBranchName: mergeSourceName, targetBranchName: mergeTargetName },
			});
			setMergePreview(merge);
			setMergeChoices({});
			setMergeMessage(`Merge ${mergeSourceName} into ${mergeTargetName}`);
		} catch (previewError) {
			setError(previewError.message);
			setMergePreview(null);
		} finally {
			setPreviewingMerge(false);
		}
	}

	async function applyBranchMerge() {
		if (!mergePreview || mergePreview.status === 'UP_TO_DATE' || mergePreview.tooLarge || mergePreview.targetDirty) return;
		const choices = {};
		for (const [index, choice] of Object.entries(mergeChoices)) {
			if (choice.type) choices[index] = choice;
		}
		let content = mergePreview.content;
		try {
			if (!mergePreview.clean) content = assembleMergePreview(mergePreview, choices);
		} catch (resolveError) {
			setError(resolveError.message);
			return;
		}
		setMerging(true);
		setMergeNotice('');
		setError('');
		try {
			const result = await apiRequest(`/api/v1/documents/${documentId}/merges`, {
				method: 'POST',
				body: {
					sourceBranchName: mergePreview.source.name,
					targetBranchName: mergePreview.target.name,
					expectedSourceHeadId: mergePreview.source.headCommitId,
					expectedTargetHeadId: mergePreview.target.headCommitId,
					expectedTargetUpdatedAt: mergePreview.target.updatedAt,
					message: mergeMessage,
					content,
				},
			});
			setMergeNotice(`Merged ${mergePreview.source.name} into ${mergePreview.target.name} (${result.commit.hash.trim().slice(0, 7)}).`);
			setMergePreview(null);
			await refreshBranchData();
		} catch (mergeError) {
			setError(mergeError.message);
		} finally {
			setMerging(false);
		}
	}

	return (
		<AppShell
			solidBackground
			projectId={projectId}
			documentId={documentId}
			branchName={branchName}
			historyCount={getBranchHistory(activeBranch, commits).length}
			breadcrumbs={[
				{ label: projectName || 'Project', to: `/projects/${projectId}` },
				{ label: document?.name || 'Document', to: `${docBase}${branchQuery}` },
				{ label: 'Merge' },
			]}
			branchMenu={
				<BranchMenu
					branches={branches}
					currentBranch={branchName}
					onSelectBranch={(next) => {
						const nextParams = new URLSearchParams(searchParams);
						if (next === 'main') nextParams.delete('branch');
						else nextParams.set('branch', next);
						setSearchParams(nextParams);
					}}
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
						<h1>Merge</h1>
						<p>Combine changes from one branch into another with a three-way common-base preview.</p>
					</div>
				</div>

				{error && <p className="error" role="alert">{error}</p>}
				{mergeNotice && <p className="success" role="status">{mergeNotice}</p>}

				{loading ? (
					<p className="muted">Loading branches…</p>
				) : branches.length < 2 ? (
					<div className="empty-state">
						<p>Create a second branch before merging.</p>
						<Link className="button-secondary" to={`${docBase}/branches${branchQuery}`}>Go to branches</Link>
					</div>
				) : (
					<section className="panel">
						<div className="compare-controls">
							<label>
								Source branch (bring changes from)
								<select value={mergeSourceName} onChange={(event) => { setMergeSourceName(event.target.value); setMergePreview(null); }}>
									{branches.filter((b) => b.name !== mergeTargetName)
										.map((b) => <option key={b.id} value={b.name}>{b.name}</option>)}
								</select>
							</label>
							<label>
								Target branch (merge into)
								<select value={mergeTargetName} onChange={(event) => { setMergeTargetName(event.target.value); setMergePreview(null); }}>
									{branches.filter((b) => b.name !== mergeSourceName)
										.map((b) => <option key={b.id} value={b.name}>{b.name}</option>)}
								</select>
							</label>
							<button type="button" onClick={() => void previewBranchMerge()} disabled={previewingMerge || !mergeSourceName || !mergeTargetName}>
								{previewingMerge ? 'Preparing…' : 'Preview merge'}
							</button>
						</div>

						{mergePreview && (
							<div className="merge-preview">
								<p style={{ margin: 0 }}>
									<strong>{mergePreview.source.name}</strong> → <strong>{mergePreview.target.name}</strong>
									{' · '}
									{mergePreview.status === 'UP_TO_DATE'
										? 'Already up to date'
										: mergePreview.baseCommitIds.length
											? `${mergePreview.baseCommitIds.length} common base${mergePreview.baseCommitIds.length === 1 ? '' : 's'}`
											: 'No common ancestor (using empty base)'}
								</p>

								{mergePreview.degradedBase && (
									<p className="error">Multiple common ancestors required a conservative virtual-base fallback.</p>
								)}
								{mergePreview.targetDirty && (
									<div className="warning" role="alert">
										<p>
											Target branch <strong>{mergePreview.target.name}</strong> has uncommitted changes. Commit or discard them before merging.{' '}
											<Link to={`${docBase}?branch=${encodeURIComponent(mergePreview.target.name)}`}>Open {mergePreview.target.name}</Link>
										</p>
									</div>
								)}
								{mergePreview.sourceDirty && (
									<div className="warning" role="status">
										<p>
											Source branch <strong>{mergePreview.source.name}</strong> has uncommitted changes that will not be included in this merge.{' '}
											<Link to={`${docBase}?branch=${encodeURIComponent(mergePreview.source.name)}`}>Open {mergePreview.source.name} to commit them</Link>
										</p>
									</div>
								)}

								{mergePreview.status === 'UP_TO_DATE' ? (
									<p className="muted">All commits from <strong>{mergePreview.source.name}</strong> are already in <strong>{mergePreview.target.name}</strong>.</p>
								) : !mergePreview.target.headCommitId || !mergePreview.source.headCommitId ? (
									<p className="error">Both branches need a commit before they can be merged.</p>
								) : mergePreview.tooLarge ? (
									<p className="error">This document or its changes exceed the safe merge limits.</p>
								) : mergePreview.clean ? (
									<p className="success">No conflicting edits. Ready to merge cleanly.</p>
								) : mergePreview.regions.length === 0 ? (
									<p className="error">Both branches need a commit before they can be merged.</p>
								) : (
									<>
										<p className="muted" style={{ margin: 0 }}>
											Resolve each conflict below between <strong>{mergePreview.target.name}</strong> and <strong>{mergePreview.source.name}</strong>.
										</p>
										{mergePreview.regions.map((region, index) => region.type !== 'conflict' ? null : (
											<fieldset className="merge-conflict" key={index}>
												<legend>Conflict {index + 1}</legend>
												<div className="merge-conflict-sides">
												<div><strong>Common base</strong><pre>{region.base.join('') || '(empty)'}</pre></div>
												<div><strong>On {mergePreview.target.name}</strong><pre>{region.ours.join('') || '(empty)'}</pre></div>
												<div><strong>On {mergePreview.source.name}</strong><pre>{region.theirs.join('') || '(empty)'}</pre></div>
												</div>
												<div className="merge-resolution-actions" role="group" aria-label={`Resolution for conflict ${index + 1}`}>
													{[
														['OURS', `Use ${mergePreview.target.name}`],
														['THEIRS', `Use ${mergePreview.source.name}`],
														['BOTH', 'Keep both'],
														['BASE', 'Use common base'],
														['CUSTOM', 'Edit custom text'],
													].map(([type, label]) => (
														<button
															className="button-secondary"
															type="button"
															key={type}
															aria-pressed={mergeChoices[index]?.type === type}
															onClick={() => setMergeChoices((current) => ({
																...current,
																[index]: type === 'CUSTOM'
																	? { ...current[index], type, text: current[index]?.text ?? '' }
																	: { type },
																}))}
															>
																{label}
															</button>
														))}
												</div>
												{mergeChoices[index]?.type === 'CUSTOM' && (
													<label>
														Custom resolution
														<textarea
															value={mergeChoices[index]?.text ?? ''}
															onChange={(event) => setMergeChoices((current) => ({
																...current,
																[index]: { ...current[index], text: event.target.value },
															}))}
															rows={4}
														/>
													</label>
												)}
											</fieldset>
										))}
									</>
								)}

								{mergeDraftContent !== null && (
									<section className="merge-result-preview" aria-label="Proposed merged result">
										<h3 style={{ margin: 0 }}>{unresolvedConflicts ? 'Live merge result' : 'Proposed merged result'}</h3>
										<p className="muted" style={{ margin: 0 }}>
											{unresolvedConflicts
												? `${unresolvedConflicts} conflict${unresolvedConflicts === 1 ? '' : 's'} still need a choice. Placeholders are shown below.`
												: 'Exact text that will be saved in the merge commit.'}
										</p>
										<pre>{mergeDraftContent || '(empty document)'}</pre>
									</section>
								)}

								{mergePreview.status !== 'UP_TO_DATE'
									&& mergePreview.target.headCommitId && mergePreview.source.headCommitId
									&& !mergePreview.tooLarge
									&& (mergePreview.clean || mergePreview.regions.some((region) => region.type === 'conflict')) && (
										<div className="stack" style={{ marginTop: 0 }}>
											<label>
												Merge commit message
												<input value={mergeMessage} onChange={(event) => setMergeMessage(event.target.value)} maxLength={500} required />
											</label>
											<div className="actions-row">
												<button type="button" onClick={() => void applyBranchMerge()} disabled={merging || mergeResultContent === null || mergePreview.targetDirty}>
													{merging ? 'Merging…' : 'Create merge commit'}
												</button>
											</div>
										</div>
									)}
							</div>
						)}
					</section>
				)}
			</main>
		</AppShell>
	);
}
