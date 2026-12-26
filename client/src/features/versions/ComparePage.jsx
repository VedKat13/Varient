import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import AppShell from '../../components/layout/AppShell.jsx';
import BranchMenu from '../../components/ui/BranchMenu.jsx';
import { getBranchHistory } from '../../lib/branchHistory.js';
import { shortHash } from '../../lib/formatTime.js';
import { apiRequest } from '../../services/api.js';
import CommitDiffViewer from './CommitDiffViewer.jsx';

export default function ComparePage() {
	const { projectId, documentId } = useParams();
	const navigate = useNavigate();
	const [searchParams, setSearchParams] = useSearchParams();
	const branchName = searchParams.get('branch') || 'main';
	const [projectName, setProjectName] = useState('');
	const [document, setDocument] = useState(null);
	const [branches, setBranches] = useState([]);
	const [commits, setCommits] = useState([]);
	const [fromBranchName, setFromBranchName] = useState(branchName);
	const [fromCommitId, setFromCommitId] = useState(() => searchParams.get('from') || '');
	const [toBranchName, setToBranchName] = useState(branchName);
	const [toCommitId, setToCommitId] = useState(() => searchParams.get('to') || '');
	const [comparison, setComparison] = useState(null);
	const [comparing, setComparing] = useState(false);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState('');

	const docBase = `/projects/${projectId}/documents/${documentId}`;
	const branchQuery = branchName !== 'main' ? `?branch=${encodeURIComponent(branchName)}` : '';
	const activeBranch = branches.find(({ name }) => name === branchName);
	const fromBranch = branches.find(({ name }) => name === fromBranchName);
	const fromCommits = getBranchHistory(fromBranch, commits);
	const toBranch = branches.find(({ name }) => name === toBranchName);
	const toCommits = getBranchHistory(toBranch, commits);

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
		const fallback = branches.find(({ name }) => name === branchName) ?? branches[0];
		setFromBranchName((cur) => branches.some((b) => b.name === cur) ? cur : fallback.name);
		setToBranchName((cur) => branches.some((b) => b.name === cur) ? cur : fallback.name);
	}, [branches, branchName]);

	useEffect(() => {
		setFromCommitId((current) => fromCommits.some(({ id }) => id === current)
			? current
			: fromCommits[1]?.id ?? fromCommits[0]?.id ?? '');
	}, [fromBranch?.headCommitId, fromBranchName, commits]);

	useEffect(() => {
		setToCommitId((current) => toCommits.some(({ id }) => id === current)
			? current
			: toBranch?.headCommitId ?? toCommits[0]?.id ?? '');
	}, [toBranch?.headCommitId, toBranchName, commits]);

	useEffect(() => {
		const fromParam = searchParams.get('from');
		const toParam = searchParams.get('to');
		if (toParam === 'draft' && branches.length > 0 && !comparison) {
			void runDraftPreset();
		} else if (fromParam && toParam && commits.length > 0 && !comparison) {
			void runCompare(fromParam, toParam);
		}
	}, [commits.length, branches.length]);

	async function runCompare(fromId = fromCommitId, toId = toCommitId) {
		if (!fromId || !toId) return;
		setComparing(true);
		setError('');
		setComparison(null);
		try {
			const query = new URLSearchParams({ fromCommitId: fromId, toCommitId: toId });
			const { comparison: result } = await apiRequest(`/api/v1/documents/${documentId}/compare?${query}`);
			setComparison(result);
			const nextParams = new URLSearchParams(searchParams);
			nextParams.set('from', fromId);
			nextParams.set('to', toId);
			setSearchParams(nextParams, { replace: true });
		} catch (compareError) {
			setError(compareError.message);
		} finally {
			setComparing(false);
		}
	}

	async function runDraftPreset() {
		setComparing(true);
		setError('');
		setComparison(null);
		try {
			const query = new URLSearchParams({ toDraft: 'true', branchName });
			const { comparison: result } = await apiRequest(`/api/v1/documents/${documentId}/compare?${query}`);
			setComparison(result);
			const nextParams = new URLSearchParams(searchParams);
			nextParams.set('to', 'draft');
			nextParams.delete('from');
			setSearchParams(nextParams, { replace: true });
		} catch (compareError) {
			setError(compareError.message);
		} finally {
			setComparing(false);
		}
	}

	async function runAgainstMainPreset() {
		const mainBranch = branches.find(({ name }) => name === 'main');
		if (!mainBranch?.headCommitId || !activeBranch?.headCommitId) return;
		setFromBranchName('main');
		setToBranchName(branchName);
		setFromCommitId(mainBranch.headCommitId);
		setToCommitId(activeBranch.headCommitId);
		await runCompare(mainBranch.headCommitId, activeBranch.headCommitId);
	}

	function swapSides() {
		setFromBranchName(toBranchName);
		setToBranchName(fromBranchName);
		setFromCommitId(toCommitId);
		setToCommitId(fromCommitId);
		setComparison(null);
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
				{ label: 'Compare' },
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
						<h1>Compare</h1>
						<p>Inspect line-by-line differences between any two commits or against the current draft.</p>
					</div>
					<div className="actions-row">
						<button className="btn-flat btn-flat--accent" type="button" onClick={() => void runDraftPreset()} disabled={comparing || loading}>
							Since last commit
						</button>
						{branchName !== 'main' && (
							<button className="btn-flat" type="button" onClick={() => void runAgainstMainPreset()} disabled={comparing || loading}>
								Against main
							</button>
						)}
						<button className="button-secondary" type="button" onClick={swapSides} disabled={!fromCommitId || !toCommitId}>
							Swap sides
						</button>
					</div>
				</div>

				{error && <p className="error" role="alert">{error}</p>}

				{loading ? (
					<p className="muted">Loading commits…</p>
				) : (
					<>
						<section className="panel compare-controls">
							<label>
								From branch
								<select value={fromBranchName} onChange={(event) => { setFromBranchName(event.target.value); setComparison(null); }}>
									{branches.map((b) => <option key={b.id} value={b.name}>{b.name}</option>)}
								</select>
							</label>
							<label>
								From commit
								<select value={fromCommitId} onChange={(event) => { setFromCommitId(event.target.value); setComparison(null); }}>
									{fromCommits.map((c) => (
										<option key={c.id} value={c.id}>{c.message} · {shortHash(c.hash)}</option>
									))}
								</select>
							</label>
							<label>
								To branch
								<select value={toBranchName} onChange={(event) => { setToBranchName(event.target.value); setComparison(null); }}>
									{branches.map((b) => <option key={b.id} value={b.name}>{b.name}</option>)}
								</select>
							</label>
							<label>
								To commit
								<select value={toCommitId} onChange={(event) => { setToCommitId(event.target.value); setComparison(null); }}>
									{toCommits.map((c) => (
										<option key={c.id} value={c.id}>{c.message} · {shortHash(c.hash)}</option>
									))}
								</select>
							</label>
							<button type="button" onClick={() => void runCompare()} disabled={comparing || !fromCommitId || !toCommitId}>
								{comparing ? 'Comparing…' : 'Compare'}
							</button>
						</section>

						{comparing && <p className="muted">Comparing snapshots…</p>}
						{comparison ? (
							<CommitDiffViewer comparison={comparison} />
						) : !comparing && (
							<p className="empty-state">Choose two commits above and click Compare.</p>
						)}
					</>
				)}
			</main>
		</AppShell>
	);
}
