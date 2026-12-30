import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AppShell from '../../components/layout/AppShell.jsx';
import DocumentBranchStory from '../../components/DocumentBranchStory.jsx';
import CatchPanel from './CatchPanel.jsx';
import Dialog from '../../components/ui/Dialog.jsx';
import { formatRelativeTime } from '../../lib/formatTime.js';
import { apiRequest } from '../../services/api.js';

export default function ProjectsPage() {
	const [projects, setProjects] = useState([]);
	const [trashedProjects, setTrashedProjects] = useState([]);
	const [showTrash, setShowTrash] = useState(false);
	const [name, setName] = useState('');
	const [description, setDescription] = useState('');
	const [createOpen, setCreateOpen] = useState(false);
	const [error, setError] = useState('');
	const [createError, setCreateError] = useState('');
	const [loading, setLoading] = useState(true);
	const [creating, setCreating] = useState(false);
	const [restoringProjectId, setRestoringProjectId] = useState(null);
	const [projectToDeleteForever, setProjectToDeleteForever] = useState(null);
	const [deletingForever, setDeletingForever] = useState(false);
	const [deleteForeverError, setDeleteForeverError] = useState('');
	const shownProjects = showTrash ? trashedProjects : projects;

	useEffect(() => {
		let active = true;
		apiRequest('/api/v1/projects')
			.then(({ projects: result }) => {
				if (active) setProjects(result);
			})
			.catch((loadError) => {
				if (active) setError(loadError.message);
			})
			.finally(() => {
				if (active) setLoading(false);
			});
		return () => { active = false; };
	}, []);

	async function toggleTrash() {
		if (!showTrash && trashedProjects.length === 0) {
			try {
				const { projects: result } = await apiRequest('/api/v1/projects/trash');
				setTrashedProjects(result);
			} catch (loadError) {
				setError(loadError.message);
				return;
			}
		}
		setShowTrash((current) => !current);
	}

	async function restoreProject(project) {
		setRestoringProjectId(project.id);
		setError('');
		try {
			const { project: restored } = await apiRequest(`/api/v1/projects/${project.id}/restore`, { method: 'POST' });
			setTrashedProjects((current) => current.filter((entry) => entry.id !== project.id));
			setProjects((current) => [restored, ...current]);
		} catch (restoreError) {
			setError(restoreError.message);
		} finally {
			setRestoringProjectId(null);
		}
	}

	async function deleteProjectForever() {
		if (!projectToDeleteForever) return;
		setDeletingForever(true);
		setDeleteForeverError('');
		setError('');
		try {
			await apiRequest(`/api/v1/projects/${projectToDeleteForever.id}/permanent`, { method: 'DELETE' });
			setTrashedProjects((current) => current.filter(({ id }) => id !== projectToDeleteForever.id));
			setProjectToDeleteForever(null);
		} catch (deleteError) {
			setDeleteForeverError(deleteError.message);
		} finally {
			setDeletingForever(false);
		}
	}

	async function createProject(event) {
		event.preventDefault();
		setCreating(true);
		setCreateError('');
		try {
			const { project } = await apiRequest('/api/v1/projects', {
				method: 'POST',
				body: { name, description: description || undefined },
			});
			setProjects((current) => [project, ...current]);
			setName('');
			setDescription('');
			setCreateOpen(false);
		} catch (submitError) {
			setCreateError(submitError.message);
		} finally {
			setCreating(false);
		}
	}

	function openCreateDialog() {
		setCreateError('');
		setCreateOpen(true);
	}

	return (
		<AppShell
			breadcrumbs={[{ label: 'Dashboard' }]}
			sidebarActions={(
				<button
					className={`sidebar-rail-button${showTrash ? ' is-active' : ''}`}
					type="button"
					onClick={() => void toggleTrash()}
					aria-label={showTrash ? 'Return to projects' : 'Open trash'}
					aria-pressed={showTrash}
				>
					<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
						<path d="M4 7h16M9 7V4h6v3m3 0-.8 13H6.8L6 7m4 4v5m4-5v5" strokeLinecap="round" strokeLinejoin="round" />
					</svg>
					<span>{showTrash ? 'Projects' : 'Trash'}</span>
				</button>
			)}
			topBarActions={
				<button type="button" onClick={openCreateDialog}>
					New project
				</button>
			}
		>
			<main className="page-body">
				{!showTrash && (
					<>
						<h1 className="dashboard-title">Variant</h1>
						<CatchPanel />
					</>
				)}

				{error && <p className="error" role="alert">{error}</p>}

				<section className={`projects-card${showTrash ? ' projects-card--trash' : ''}`}>
					<header className="projects-card-header">
						{!showTrash && <div className="projects-story-background"><DocumentBranchStory compact /></div>}
						<div className="projects-card-heading">
							<h2>{showTrash ? 'Trash' : 'Projects'}</h2>
							{!showTrash && <p>Organize Markdown documents and experiment across named branches.</p>}
						</div>
						{!showTrash && <span className="hash-chip projects-count">{projects.length} project{projects.length === 1 ? '' : 's'}</span>}
					</header>
					<section className="section projects-card-content">
						{loading ? (
							<p className="muted">Loading projects…</p>
						) : shownProjects.length === 0 ? (
							<div className="empty-state">
								<p>{showTrash ? 'Trash is empty.' : 'No projects yet. Create one to get started.'}</p>
								{!showTrash && <button type="button" onClick={openCreateDialog}>Create project</button>}
							</div>
						) : (
							<ul className="card-list">
								{shownProjects.map((project) => (
									<li className="list-card" key={project.id}>
										<div className="list-card-row">
											{showTrash ? (
												<div className="list-card-link">
													<strong>{project.name}</strong>
													{project.description && <span className="muted">{project.description}</span>}
												</div>
											) : (
												<Link className="list-card-link" to={`/projects/${project.id}`}>
													<strong>{project.name}</strong>
													{project.description && <span className="muted">{project.description}</span>}
												</Link>
											)}
											{!showTrash && project.updatedAt && <span className="muted">Edited {formatRelativeTime(project.updatedAt)}</span>}
											{showTrash && (
												<>
													<span className="muted">Scheduled for permanent deletion {new Date(project.deleteAt).toLocaleDateString()}</span>
													<button type="button" className="button-secondary" onClick={() => void restoreProject(project)} disabled={restoringProjectId === project.id || deletingForever}>
														{restoringProjectId === project.id ? 'Restoring…' : 'Restore'}
													</button>
													<button type="button" className="button-danger" onClick={() => {
														setDeleteForeverError('');
														setProjectToDeleteForever(project);
													}} disabled={deletingForever || restoringProjectId === project.id}>
														Delete forever
													</button>
												</>
											)}
										</div>
									</li>
								))}
							</ul>
						)}
					</section>
				</section>
			</main>

			<Dialog
				open={createOpen}
				title="New project"
				titleId="new-project-dialog-title"
				onClose={() => !creating && setCreateOpen(false)}
				footer={
					<>
						<button className="button-secondary" type="button" onClick={() => setCreateOpen(false)} disabled={creating}>
							Cancel
						</button>
						<button type="submit" form="create-project-form" disabled={creating || !name.trim()}>
							{creating ? 'Creating…' : 'Create project'}
						</button>
					</>
				}
			>
				<form id="create-project-form" className="stack" style={{ marginTop: 0 }} onSubmit={(event) => void createProject(event)}>
					<label>
						Project name
						<input
							value={name}
							onChange={(event) => setName(event.target.value)}
							required
							maxLength={100}
							autoFocus
							placeholder="e.g. Thesis, Product Specs"
						/>
					</label>
					<label>
						Description (optional)
						<input
							value={description}
							onChange={(event) => setDescription(event.target.value)}
							maxLength={500}
							placeholder="Short summary of what lives here"
						/>
					</label>
					{createError && <p className="error" role="alert">{createError}</p>}
				</form>
			</Dialog>
			<Dialog
				open={Boolean(projectToDeleteForever)}
				title="Delete project forever?"
				titleId="delete-project-forever-title"
				onClose={() => !deletingForever && setProjectToDeleteForever(null)}
				footer={
					<>
						<button
							className="button-secondary"
							type="button"
							onClick={() => setProjectToDeleteForever(null)}
							disabled={deletingForever}
						>
							Cancel
						</button>
						<button
							className="button-danger"
							type="button"
							onClick={() => void deleteProjectForever()}
							disabled={deletingForever}
						>
							{deletingForever ? 'Deleting…' : 'Delete forever'}
						</button>
					</>
				}
			>
				<p>
					<strong>{projectToDeleteForever?.name}</strong> and all its documents, branches, and history will be
					permanently deleted. This cannot be undone.
				</p>
				{deleteForeverError && <p className="error" role="alert">{deleteForeverError}</p>}
			</Dialog>
		</AppShell>
	);
}
