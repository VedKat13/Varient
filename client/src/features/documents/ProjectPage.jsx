import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import AppShell from '../../components/layout/AppShell.jsx';
import Dialog from '../../components/ui/Dialog.jsx';
import { downloadBlob, downloadMarkdown } from '../../lib/download.js';
import { formatRelativeTime } from '../../lib/formatTime.js';
import { createZip } from '../../lib/zip.js';
import { apiRequest } from '../../services/api.js';

export default function ProjectPage() {
	const { projectId } = useParams();
	const navigate = useNavigate();
	const [project, setProject] = useState(null);
	const [documents, setDocuments] = useState([]);
	const [name, setName] = useState('');
	const [createDocOpen, setCreateDocOpen] = useState(false);
	const [createDocError, setCreateDocError] = useState('');
	const [documentSearch, setDocumentSearch] = useState('');
	const [documentSort, setDocumentSort] = useState('updated');
	const [editingDocumentId, setEditingDocumentId] = useState(null);
	const [documentRename, setDocumentRename] = useState('');
	const [documentActionId, setDocumentActionId] = useState(null);
	const [deleteDocCandidate, setDeleteDocCandidate] = useState(null);
	const [deleteProjectOpen, setDeleteProjectOpen] = useState(false);
	const [error, setError] = useState('');
	const [loading, setLoading] = useState(true);
	const [creating, setCreating] = useState(false);
	const [deletingProject, setDeletingProject] = useState(false);
	const [editingProject, setEditingProject] = useState(false);
	const [savingProject, setSavingProject] = useState(false);
	const [importing, setImporting] = useState(false);
	const [importError, setImportError] = useState('');
	const importInput = useRef(null);
	const [projectName, setProjectName] = useState('');
	const [projectDescription, setProjectDescription] = useState('');
	const normalizedDocumentSearch = documentSearch.trim().toLocaleLowerCase();
	const visibleDocuments = documents
		.filter((document) => !normalizedDocumentSearch
			|| document.name.toLocaleLowerCase().includes(normalizedDocumentSearch)
			|| (document.content ?? '').toLocaleLowerCase().includes(normalizedDocumentSearch))
		.sort((first, second) => documentSort === 'name'
			? first.name.localeCompare(second.name)
			: documentSort === 'name-desc'
				? second.name.localeCompare(first.name)
				: new Date(second.updatedAt) - new Date(first.updatedAt));

	useEffect(() => {
		let active = true;
		setLoading(true);
		setError('');
		Promise.all([
			apiRequest(`/api/v1/projects/${projectId}`),
			apiRequest(`/api/v1/projects/${projectId}/documents`),
		])
			.then(([projectResult, documentsResult]) => {
				if (!active) return;
				setProject(projectResult.project);
				setDocuments(documentsResult.documents);
			})
			.catch((loadError) => {
				if (active) setError(loadError.message);
			})
			.finally(() => {
				if (active) setLoading(false);
			});
		return () => { active = false; };
	}, [projectId]);

	async function createDocument(event) {
		event.preventDefault();
		setCreating(true);
		setCreateDocError('');
		try {
			const { document } = await apiRequest(`/api/v1/projects/${projectId}/documents`, {
				method: 'POST',
				body: { name },
			});
			setDocuments((current) => [document, ...current]);
			setName('');
			setCreateDocOpen(false);
			navigate(`/projects/${projectId}/documents/${document.id}`);
		} catch (createError) {
			setCreateDocError(createError.message);
		} finally {
			setCreating(false);
		}
	}

	async function renameDocument(event, document) {
		event.preventDefault();
		setDocumentActionId(document.id);
		setError('');
		try {
			const { document: renamed } = await apiRequest(`/api/v1/documents/${document.id}`, {
				method: 'PATCH',
				body: { name: documentRename, expectedUpdatedAt: document.updatedAt },
			});
			setDocuments((current) => current.map((entry) => entry.id === renamed.id ? { ...entry, ...renamed } : entry));
			setEditingDocumentId(null);
			setDocumentRename('');
		} catch (renameError) {
			setError(renameError.message);
		} finally {
			setDocumentActionId(null);
		}
	}

	async function confirmDeleteDocument() {
		if (!deleteDocCandidate) return;
		const document = deleteDocCandidate;
		setDocumentActionId(document.id);
		setError('');
		try {
			await apiRequest(`/api/v1/documents/${document.id}`, { method: 'DELETE' });
			setDocuments((current) => current.filter((entry) => entry.id !== document.id));
			setDeleteDocCandidate(null);
		} catch (deleteError) {
			setError(deleteError.message);
			setDeleteDocCandidate(null);
		} finally {
			setDocumentActionId(null);
		}
	}

	async function duplicateDocument(document) {
		const baseName = `${document.name} copy`;
		let duplicateName = baseName;
		let suffix = 2;
		while (documents.some((entry) => entry.name === duplicateName)) {
			duplicateName = `${baseName} ${suffix}`;
			suffix += 1;
		}
		setDocumentActionId(document.id);
		setError('');
		try {
			const { document: duplicate } = await apiRequest(`/api/v1/projects/${projectId}/documents`, {
				method: 'POST',
				body: { name: duplicateName, content: document.content ?? '' },
			});
			setDocuments((current) => [duplicate, ...current]);
		} catch (duplicateError) {
			setError(duplicateError.message);
		} finally {
			setDocumentActionId(null);
		}
	}

	function startProjectEdit() {
		setProjectName(project.name);
		setProjectDescription(project.description ?? '');
		setEditingProject(true);
		setError('');
	}

	async function saveProject(event) {
		event.preventDefault();
		setSavingProject(true);
		setError('');
		try {
			const { project: updated } = await apiRequest(`/api/v1/projects/${projectId}`, {
				method: 'PATCH',
				body: { name: projectName, description: projectDescription },
			});
			setProject(updated);
			setEditingProject(false);
		} catch (saveError) {
			setError(saveError.message);
		} finally {
			setSavingProject(false);
		}
	}

	async function confirmDeleteProject() {
		setDeletingProject(true);
		setError('');
		try {
			await apiRequest(`/api/v1/projects/${projectId}`, { method: 'DELETE' });
			navigate('/projects', { replace: true });
		} catch (deleteError) {
			setError(deleteError.message);
			setDeleteProjectOpen(false);
			setDeletingProject(false);
		}
	}

	async function importDocument(event) {
		const file = event.target.files?.[0];
		event.target.value = '';
		if (!file) return;
		if (!/\.(md|txt)$/i.test(file.name)) {
			setImportError('Choose a .md or .txt file.');
			return;
		}
		setImporting(true);
		setImportError('');
		try {
			const name = file.name.replace(/\.(md|txt)$/i, '').trim() || 'Imported document';
			const content = await file.text();
			const { document: imported } = await apiRequest(`/api/v1/projects/${projectId}/documents`, {
				method: 'POST',
				body: { name, content },
			});
			setDocuments((current) => [imported, ...current]);
		} catch (error) {
			setImportError(error.message);
		} finally {
			setImporting(false);
		}
	}

	function exportProjectZip() {
		const entries = documents.map((document) => ({
			name: `${document.name.replace(/[\\/:*?"<>|]/g, '_') || 'document'}.md`,
			content: document.content ?? '',
		}));
		downloadBlob(`${project?.name.replace(/[\\/:*?"<>|]/g, '_') || 'project'}.zip`, createZip(entries));
	}

	return (
		<AppShell
			projectId={projectId}
			breadcrumbs={[
				{ label: 'Projects', to: '/projects' },
				{ label: project?.name || 'Project' },
			]}
			topBarActions={
				project && (
					<>
						<details className="project-settings-menu">
							<summary aria-label="Project settings" title="Project settings">
								<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
									<path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" />
									<path d="m19.4 13.5 1.1.9-1.4 2.4-1.4-.5a7.9 7.9 0 0 1-1.5.9l-.3 1.5h-2.8l-.4-1.5a7.9 7.9 0 0 1-1.6-.9l-1.4.5-1.4-2.4 1.1-.9a7.4 7.4 0 0 1 0-1.8l-1.1-.9 1.4-2.4 1.4.5a7.9 7.9 0 0 1 1.6-.9l.4-1.5h2.8l.3 1.5a7.9 7.9 0 0 1 1.5.9l1.4-.5 1.4 2.4-1.1.9a7.4 7.4 0 0 1 0 1.8Z" />
								</svg>
							</summary>
							<div className="project-settings-options">
								<button className="button-secondary" type="button" onClick={(event) => { event.currentTarget.closest('details').open = false; importInput.current?.click(); }} disabled={importing}>
									{importing ? 'Importing…' : 'Import .md/.txt'}
								</button>
								<input ref={importInput} type="file" accept=".md,.txt,text/markdown,text/plain" hidden onChange={(event) => void importDocument(event)} />
								<button className="button-secondary" type="button" onClick={(event) => { event.currentTarget.closest('details').open = false; exportProjectZip(); }} disabled={documents.length === 0}>
									Export ZIP
								</button>
								<button className="button-secondary" type="button" onClick={(event) => { event.currentTarget.closest('details').open = false; startProjectEdit(); }}>
									Edit project
								</button>
							</div>
						</details>
						<button type="button" onClick={() => { setCreateDocError(''); setCreateDocOpen(true); }}>
							New document
						</button>
					</>
				)
			}
		>
			<main className="page-body">
				{loading ? (
					<p className="muted">Loading project…</p>
				) : error && !project ? (
					<p className="error" role="alert">{error}</p>
				) : (
					<>
						<div className="page-intro">
							<div>
								<h1>{project?.name}</h1>
								{project?.description && <p>{project.description}</p>}
							</div>
							<button
								className="btn-flat btn-flat--danger"
								type="button"
								onClick={() => setDeleteProjectOpen(true)}
								disabled={deletingProject}
							>
								Delete project
							</button>
						</div>

						{error && <p className="error" role="alert">{error}</p>}
						{importError && <p className="error" role="alert">{importError}</p>}

						<section className="section">
							<div className="section-heading">
								<h2>Documents</h2>
								<span className="hash-chip">{visibleDocuments.length} of {documents.length}</span>
							</div>

							{documents.length > 0 && (
								<div className="document-list-controls">
									<label>
										Search documents
										<input
											type="search"
											value={documentSearch}
											onChange={(event) => setDocumentSearch(event.target.value)}
											placeholder="Search names and main draft text"
										/>
									</label>
									<label>
										Sort by
										<select value={documentSort} onChange={(event) => setDocumentSort(event.target.value)}>
											<option value="updated">Recently updated</option>
											<option value="name">Name A–Z</option>
											<option value="name-desc">Name Z–A</option>
										</select>
									</label>
								</div>
							)}

							{documents.length === 0 ? (
								<div className="empty-state">
									<p>No documents yet. Create one to start writing.</p>
									<button type="button" onClick={() => { setCreateDocError(''); setCreateDocOpen(true); }}>
										Create document
									</button>
								</div>
							) : visibleDocuments.length === 0 ? (
								<div className="empty-state">
									<p>No documents match “{documentSearch}”.</p>
									<button className="button-secondary" type="button" onClick={() => setDocumentSearch('')}>
										Clear search
									</button>
								</div>
							) : (
								<ul className="card-list">
									{visibleDocuments.map((document) => (
										<li className="list-card" key={document.id}>
											<div className="list-card-row">
												<Link className="list-card-link" to={`/projects/${projectId}/documents/${document.id}`}>
													<strong>{document.name}</strong>
													<span className="muted">Updated {formatRelativeTime(document.updatedAt)}</span>
												</Link>
												<details className="document-actions-menu">
													<summary aria-label={`Actions for ${document.name}`}>Actions</summary>
													<div className="document-actions-options">
														<button
															className="btn-flat"
															type="button"
															onClick={() => {
																setDocumentRename(document.name);
																setEditingDocumentId(document.id);
																setError('');
															}}
														>
															Rename
														</button>
														<button
															className="btn-flat"
															type="button"
															onClick={() => void duplicateDocument(document)}
															disabled={documentActionId !== null}
														>
															Duplicate
														</button>
														<button
															className="btn-flat"
															type="button"
															onClick={() => downloadMarkdown(document.name, document.content)}
														>
															Download Markdown
														</button>
														<button
															className="btn-flat btn-flat--danger"
															type="button"
															onClick={() => setDeleteDocCandidate(document)}
															disabled={documentActionId !== null}
														>
															Delete
														</button>
													</div>
												</details>
											</div>
											{editingDocumentId === document.id && (
												<form className="inline-edit-form" onSubmit={(event) => void renameDocument(event, document)}>
													<label>
														Document name
														<input value={documentRename} onChange={(event) => setDocumentRename(event.target.value)} required maxLength={100} autoFocus />
													</label>
													<button type="submit" disabled={documentActionId === document.id}>
														{documentActionId === document.id ? 'Saving…' : 'Save name'}
													</button>
													<button className="button-secondary" type="button" onClick={() => setEditingDocumentId(null)} disabled={documentActionId === document.id}>
														Cancel
													</button>
												</form>
											)}
										</li>
									))}
								</ul>
							)}
						</section>
					</>
				)}
			</main>

			<Dialog
				open={createDocOpen}
				title="New document"
				titleId="new-document-title"
				onClose={() => !creating && setCreateDocOpen(false)}
				footer={
					<>
						<button className="button-secondary" type="button" onClick={() => setCreateDocOpen(false)} disabled={creating}>Cancel</button>
						<button type="submit" form="create-doc-form" disabled={creating || !name.trim()}>
							{creating ? 'Creating…' : 'Create & open'}
						</button>
					</>
				}
			>
				<form id="create-doc-form" className="stack" style={{ marginTop: 0 }} onSubmit={(event) => void createDocument(event)}>
					<label>
						Document name
						<input value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} autoFocus placeholder="e.g. Chapter 1" />
					</label>
					{createDocError && <p className="error" role="alert">{createDocError}</p>}
				</form>
			</Dialog>

			<Dialog
				open={editingProject}
				title="Edit project"
				titleId="edit-project-title"
				onClose={() => !savingProject && setEditingProject(false)}
				footer={
					<>
						<button className="button-secondary" type="button" onClick={() => setEditingProject(false)} disabled={savingProject}>Cancel</button>
						<button type="submit" form="edit-project-form" disabled={savingProject || !projectName.trim()}>
							{savingProject ? 'Saving…' : 'Save project'}
						</button>
					</>
				}
			>
				<form id="edit-project-form" className="stack" style={{ marginTop: 0 }} onSubmit={(event) => void saveProject(event)}>
					<label>
						Project name
						<input value={projectName} onChange={(event) => setProjectName(event.target.value)} required maxLength={100} autoFocus />
					</label>
					<label>
						Description (optional)
						<input value={projectDescription} onChange={(event) => setProjectDescription(event.target.value)} maxLength={500} />
					</label>
				</form>
			</Dialog>

			<Dialog
				open={Boolean(deleteDocCandidate)}
				title={`Delete “${deleteDocCandidate?.name ?? ''}”?`}
				titleId="delete-doc-title"
				onClose={() => documentActionId === null && setDeleteDocCandidate(null)}
				footer={
					<>
						<button className="button-secondary" type="button" onClick={() => setDeleteDocCandidate(null)} disabled={documentActionId !== null}>Cancel</button>
						<button className="button-danger" type="button" onClick={() => void confirmDeleteDocument()} disabled={documentActionId !== null}>
							{documentActionId !== null ? 'Deleting…' : 'Delete document'}
						</button>
					</>
				}
			>
				<p>This will permanently delete the document, all of its branches, and its commit history. This cannot be undone.</p>
			</Dialog>

			<Dialog
				open={deleteProjectOpen}
				title={`Delete “${project?.name ?? ''}”?`}
				titleId="delete-project-title"
				onClose={() => !deletingProject && setDeleteProjectOpen(false)}
				footer={
					<>
						<button className="button-secondary" type="button" onClick={() => setDeleteProjectOpen(false)} disabled={deletingProject}>Cancel</button>
						<button className="button-danger" type="button" onClick={() => void confirmDeleteProject()} disabled={deletingProject}>
							{deletingProject ? 'Moving…' : 'Move to trash'}
						</button>
					</>
				}
			>
				<p>This moves the project to Trash. You can restore it from the Projects screen.</p>
			</Dialog>
		</AppShell>
	);
}
