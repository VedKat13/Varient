import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
	BrowserRouter,
	Link,
	Navigate,
	Route,
	Routes,
	useNavigate,
	useParams,
} from 'react-router-dom';
import { authClient } from './lib/auth-client.js';
import './styles.css';

const MarkdownEditor = lazy(() => import('./components/MarkdownEditor.jsx'));

async function apiRequest(path, { method = 'GET', body } = {}) {
	let response;
	try {
		response = await fetch(path, {
			method,
			credentials: 'include',
			headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
			body: body === undefined ? undefined : JSON.stringify(body),
		});
	} catch {
		throw new Error('Unable to reach the server. Check your connection and try again.');
	}

	if (response.status === 204) return null;

	let result;
	try {
		result = await response.json();
	} catch {
		throw new Error('The server returned an invalid response.');
	}
	if (!response.ok) {
		const error = new Error(result.error?.message || 'The request could not be completed.');
		error.status = response.status;
		error.body = result;
		throw error;
	}
	return result;
}

function draftKey(userId, documentId) {
	return `varient:draft:${userId}:${documentId}`;
}

function readLocalDraft(key) {
	const stored = window.localStorage.getItem(key);
	return stored ? JSON.parse(stored) : null;
}

function writeLocalDraft(key, draft) {
	window.localStorage.setItem(key, JSON.stringify(draft));
}

function clearLocalDraft(key) {
	window.localStorage.removeItem(key);
}

function AuthForm({ mode }) {
	const navigate = useNavigate();
	const [name, setName] = useState('');
	const [email, setEmail] = useState('');
	const [password, setPassword] = useState('');
	const [error, setError] = useState('');
	const [submitting, setSubmitting] = useState(false);
	const isSignup = mode === 'signup';

	async function handleSubmit(event) {
		event.preventDefault();
		setError('');
		setSubmitting(true);

		try {
			const result = isSignup
				? await authClient.signUp.email({ name, email, password })
				: await authClient.signIn.email({ email, password });

			if (result.error) {
				setError(result.error.message || 'Authentication failed.');
				return;
			}
			navigate('/projects', { replace: true });
		} catch (submitError) {
			setError(submitError.message || 'Authentication failed.');
		} finally {
			setSubmitting(false);
		}
	}

	return (
		<main className="auth-page">
			<section className="panel auth-panel">
				<Link className="brand" to="/projects">Varient</Link>
				<h1>{isSignup ? 'Create your account' : 'Welcome back'}</h1>
				<p className="muted">{isSignup ? 'Start organizing your ideas.' : 'Sign in to continue to your projects.'}</p>
				<form className="stack" onSubmit={handleSubmit}>
					{isSignup && (
						<label>
							Name
							<input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} />
						</label>
					)}
					<label>
						Email
						<input autoComplete="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
					</label>
					<label>
						Password
						<input autoComplete={isSignup ? 'new-password' : 'current-password'} type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} required />
					</label>
					{error && <p className="error" role="alert">{error}</p>}
					<button type="submit" disabled={submitting}>
						{submitting ? 'Please wait…' : isSignup ? 'Create account' : 'Sign in'}
					</button>
				</form>
				<p className="auth-switch">
					{isSignup ? 'Already have an account?' : 'New to Varient?'}{' '}
					<Link to={isSignup ? '/login' : '/signup'}>{isSignup ? 'Sign in' : 'Create an account'}</Link>
				</p>
			</section>
		</main>
	);
}

function ProtectedRoute({ children }) {
	const { data: session, isPending } = authClient.useSession();
	if (isPending) return <main className="centered"><p>Checking your session…</p></main>;
	if (!session) return <Navigate to="/login" replace />;
	return children;
}

function AppHeader({ title, backTo, backLabel }) {
	const { data: session } = authClient.useSession();
	const navigate = useNavigate();
	const [signingOut, setSigningOut] = useState(false);
	const [error, setError] = useState('');

	async function signOut() {
		setSigningOut(true);
		setError('');
		try {
			const result = await authClient.signOut();
			if (result.error) throw new Error(result.error.message || 'Unable to sign out.');
			navigate('/login', { replace: true });
		} catch (signOutError) {
			setError(signOutError.message || 'Unable to sign out.');
			setSigningOut(false);
		}
	}

	return (
		<>
			<header className="app-header">
				<div className="header-title">
					<Link className="brand" to="/projects">Varient</Link>
					{backTo && <Link className="back-link" to={backTo}>{backLabel}</Link>}
					<h1>{title}</h1>
				</div>
				<div className="account-actions">
					<span className="muted">{session?.user?.email}</span>
					<button className="button-secondary" type="button" onClick={signOut} disabled={signingOut}>
						{signingOut ? 'Signing out…' : 'Sign out'}
					</button>
				</div>
			</header>
			{error && <p className="error page-error" role="alert">{error}</p>}
		</>
	);
}

function ProjectsPage() {
	const [projects, setProjects] = useState([]);
	const [name, setName] = useState('');
	const [description, setDescription] = useState('');
	const [error, setError] = useState('');
	const [loading, setLoading] = useState(true);
	const [creating, setCreating] = useState(false);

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

	async function createProject(event) {
		event.preventDefault();
		setCreating(true);
		setError('');
		try {
			const { project } = await apiRequest('/api/v1/projects', {
				method: 'POST',
				body: { name, description: description || undefined },
			});
			setProjects((current) => [project, ...current]);
			setName('');
			setDescription('');
		} catch (createError) {
			setError(createError.message);
		} finally {
			setCreating(false);
		}
	}

	return (
		<div className="page-shell">
			<AppHeader title="Projects" />
			<main className="content">
				<section className="panel">
					<h2>New project</h2>
					<form className="project-form" onSubmit={createProject}>
						<label>
							Project name
							<input value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} />
						</label>
						<label>
							Description <span className="muted">(optional)</span>
							<input value={description} onChange={(event) => setDescription(event.target.value)} maxLength={500} />
						</label>
						<button type="submit" disabled={creating}>{creating ? 'Creating…' : 'Create project'}</button>
					</form>
				</section>

				<section className="section">
					<div className="section-heading">
						<h2>Your projects</h2>
						<span className="muted">{projects.length}</span>
					</div>
					{error && <p className="error" role="alert">{error}</p>}
					{loading ? <p className="muted">Loading projects…</p> : projects.length === 0 ? (
						<p className="empty-state">No projects yet. Create one to get started.</p>
					) : (
						<ul className="card-list">
							{projects.map((project) => (
								<li className="list-card" key={project.id}>
									<Link to={`/projects/${project.id}`}>
										<strong>{project.name}</strong>
										{project.description && <span className="muted">{project.description}</span>}
									</Link>
									<Link className="button-secondary" to={`/projects/${project.id}`}>Open</Link>
								</li>
							))}
						</ul>
					)}
				</section>
			</main>
		</div>
	);
}

function ProjectPage() {
	const { projectId } = useParams();
	const [project, setProject] = useState(null);
	const [documents, setDocuments] = useState([]);
	const [name, setName] = useState('');
	const [error, setError] = useState('');
	const [loading, setLoading] = useState(true);
	const [creating, setCreating] = useState(false);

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
		setError('');
		try {
			const { document } = await apiRequest(`/api/v1/projects/${projectId}/documents`, {
				method: 'POST',
				body: { name },
			});
			setDocuments((current) => [document, ...current]);
			setName('');
		} catch (createError) {
			setError(createError.message);
		} finally {
			setCreating(false);
		}
	}

	return (
		<div className="page-shell">
			<AppHeader title={project?.name || 'Project'} backTo="/projects" backLabel="All projects" />
			<main className="content">
				{loading ? <p className="muted">Loading project…</p> : error && !project ? (
					<p className="error" role="alert">{error}</p>
				) : (
					<>
						{project?.description && <p className="project-description">{project.description}</p>}
						<section className="panel">
							<h2>New document</h2>
							<form className="inline-form" onSubmit={createDocument}>
								<label>
									Document name
									<input value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} />
								</label>
								<button type="submit" disabled={creating}>{creating ? 'Creating…' : 'Create document'}</button>
							</form>
						</section>
						<section className="section">
							<div className="section-heading"><h2>Documents</h2><span className="muted">{documents.length}</span></div>
							{error && <p className="error" role="alert">{error}</p>}
							{documents.length === 0 ? (
								<p className="empty-state">No documents yet. Create one to get started.</p>
							) : (
								<ul className="card-list">
									{documents.map((document) => (
										<li className="list-card" key={document.id}>
											<Link to={`/projects/${projectId}/documents/${document.id}`}>
												<strong>{document.name}</strong>
												<span className="muted">{new Date(document.updatedAt).toLocaleString()}</span>
											</Link>
											<Link className="button-secondary" to={`/projects/${projectId}/documents/${document.id}`}>Open</Link>
										</li>
									))}
								</ul>
							)}
						</section>
					</>
				)}
			</main>
		</div>
	);
}

function DocumentPage() {
	const { projectId, documentId } = useParams();
	const navigate = useNavigate();
	const { data: session } = authClient.useSession();
	const userId = session?.user?.id;
	const [document, setDocument] = useState(null);
	const [name, setName] = useState('');
	const [content, setContent] = useState('');
	const [savedSnapshot, setSavedSnapshot] = useState(null);
	const [conflict, setConflict] = useState(null);
	const [error, setError] = useState('');
	const [storageWarning, setStorageWarning] = useState('');
	const [loading, setLoading] = useState(true);
	const [saveState, setSaveState] = useState('loading');
	const [saveAttempt, setSaveAttempt] = useState(0);
	const [deleting, setDeleting] = useState(false);
	const dirty = savedSnapshot !== null && (name !== savedSnapshot.name || content !== savedSnapshot.content);
	const latestDraft = useRef({ name: '', content: '' });
	const version = useRef(null);
	const saving = useRef(false);
	const activeDocumentId = useRef(`${userId}:${documentId}`);
	activeDocumentId.current = `${userId}:${documentId}`;

	useEffect(() => {
		let active = true;
		setLoading(true);
		setDocument(null);
		setSavedSnapshot(null);
		setConflict(null);
		setError('');
		setStorageWarning('');
		setSaveState('loading');
		if (!userId) return () => { active = false; };

		apiRequest(`/api/v1/documents/${documentId}`)
			.then(({ document: result }) => {
				if (!active) return;
				let draft = null;
				try {
					draft = readLocalDraft(draftKey(userId, documentId));
				} catch {
					setStorageWarning('A local recovery draft could not be read. The saved server version is shown.');
				}

				setDocument(result);
				setSavedSnapshot({ name: result.name, content: result.content });
				version.current = result.updatedAt;

				if (draft && typeof draft.name === 'string' && typeof draft.content === 'string') {
					latestDraft.current = { name: draft.name, content: draft.content };
					setName(draft.name);
					setContent(draft.content);
					const differsFromServer = draft.name !== result.name || draft.content !== result.content;
					if (!differsFromServer) {
						try {
							clearLocalDraft(draftKey(userId, documentId));
						} catch {
							setStorageWarning('The saved local recovery draft could not be cleared.');
						}
					} else if (draft.expectedUpdatedAt !== result.updatedAt) {
						setConflict({ latestDocument: result });
						setSaveState('conflict');
					} else {
						setSaveState('unsaved');
					}
				} else {
					latestDraft.current = { name: result.name, content: result.content };
					setName(result.name);
					setContent(result.content);
					setSaveState('saved');
				}
			})
			.catch((loadError) => {
				if (active) {
					setError(loadError.message);
					setSaveState('failed');
				}
			})
			.finally(() => {
				if (active) setLoading(false);
			});
		return () => { active = false; };
	}, [documentId, userId]);

	function changeDraft(changes) {
		const nextDraft = { ...latestDraft.current, ...changes };
		latestDraft.current = nextDraft;
		if (changes.name !== undefined) setName(changes.name);
		if (changes.content !== undefined) setContent(changes.content);
		setError('');
		try {
			writeLocalDraft(draftKey(userId, documentId), {
				...nextDraft,
				expectedUpdatedAt: version.current,
			});
			setStorageWarning('');
		} catch {
			setStorageWarning('Browser draft recovery is unavailable; wait for the server save before refreshing.');
		}
		setSaveState('unsaved');
	}

	async function saveDocument(draft = latestDraft.current, expectedUpdatedAt = version.current) {
		if (saving.current || !expectedUpdatedAt || !userId) return;
		const target = `${userId}:${documentId}`;
		saving.current = true;
		setSaveState('saving');
		setError('');
		let didSave = false;
		try {
			const { document: updated } = await apiRequest(`/api/v1/documents/${documentId}`, {
				method: 'PATCH',
				body: { ...draft, expectedUpdatedAt },
			});
			if (activeDocumentId.current !== target) return;
			didSave = true;
			version.current = updated.updatedAt;
			setDocument(updated);
			setSavedSnapshot({ name: draft.name, content: draft.content });
			setConflict(null);
			setSaveState('saved');

			if (latestDraft.current.name === draft.name && latestDraft.current.content === draft.content) {
				try {
					clearLocalDraft(draftKey(userId, documentId));
					setStorageWarning('');
				} catch {
					setStorageWarning('Your document is saved, but its local recovery copy could not be cleared.');
				}
			} else {
				try {
					writeLocalDraft(draftKey(userId, documentId), {
						...latestDraft.current,
						expectedUpdatedAt: updated.updatedAt,
					});
				} catch {
					setStorageWarning('Browser draft recovery is unavailable; wait for the server save before refreshing.');
				}
			}
		} catch (saveError) {
			if (activeDocumentId.current !== target) return;
			if (saveError.status === 409 && saveError.body?.error?.code === 'VERSION_CONFLICT') {
				setConflict({ latestDocument: saveError.body.error.latestDocument });
				setSaveState('conflict');
				setError(saveError.message);
				return;
			}
			setError(saveError.message);
			setSaveState('failed');
		} finally {
			saving.current = false;
			if (didSave && activeDocumentId.current === target
				&& (latestDraft.current.name !== draft.name || latestDraft.current.content !== draft.content)) {
				setSaveAttempt((attempt) => attempt + 1);
			}
		}
	}

	useEffect(() => {
		if (loading || !document || !dirty || conflict) return undefined;
		const timer = window.setTimeout(() => {
			void saveDocument({ name, content }, version.current);
		}, 800);
		return () => window.clearTimeout(timer);
	}, [name, content, dirty, loading, document, conflict, saveAttempt]);

	function useServerVersion() {
		const latest = conflict?.latestDocument;
		if (!latest) return;
		version.current = latest.updatedAt;
		const nextDraft = { name: latest.name, content: latest.content };
		latestDraft.current = nextDraft;
		setDocument(latest);
		setName(latest.name);
		setContent(latest.content);
		setSavedSnapshot(nextDraft);
		setConflict(null);
		setError('');
		setSaveState('saved');
		try {
			clearLocalDraft(draftKey(userId, documentId));
			setStorageWarning('');
		} catch {
			setStorageWarning('The local recovery draft could not be cleared.');
		}
	}

	function overwriteWithDraft() {
		const latest = conflict?.latestDocument;
		if (!latest) return;
		version.current = latest.updatedAt;
		setConflict(null);
		setError('');
		void saveDocument(latestDraft.current, latest.updatedAt);
	}

	async function deleteDocument() {
		if (!window.confirm(`Delete “${document?.name}”? This cannot be undone.`)) return;
		setDeleting(true);
		setError('');
		try {
			await apiRequest(`/api/v1/documents/${documentId}`, { method: 'DELETE' });
			navigate(`/projects/${projectId}`, { replace: true });
		} catch (deleteError) {
			setError(deleteError.message);
			setDeleting(false);
		}
	}

	return (
		<div className="page-shell">
			<AppHeader title={document?.name || 'Document'} backTo={`/projects/${projectId}`} backLabel="Back to documents" />
			<main className="content editor-content">
				{loading ? <p className="muted">Loading document…</p> : !document ? (
					<p className="error" role="alert">{error || 'Document not found.'}</p>
				) : (
					<form className="document-form" onSubmit={(event) => {
						event.preventDefault();
						void saveDocument({ name, content }, version.current);
					}}>
						<div className="editor-toolbar">
							<label className="document-name">
								Document name
								<input value={name} onChange={(event) => changeDraft({ name: event.target.value })} required maxLength={100} />
							</label>
							<div className="editor-actions">
								<span className={`save-status save-${saveState}`} role="status">
									{saveState === 'saving' ? 'Saving…' : conflict ? 'Version conflict' : saveState === 'failed' ? 'Save failed' : dirty ? 'Unsaved changes' : 'Saved'}
								</span>
								<button type="button" onClick={() => void saveDocument()} disabled={!dirty || saveState === 'saving' || Boolean(conflict)}>
									{saveState === 'failed' ? 'Retry save' : 'Save now'}
								</button>
								<button className="button-danger" type="button" onClick={deleteDocument} disabled={deleting || saveState === 'saving'}>
									{deleting ? 'Deleting…' : 'Delete'}
								</button>
							</div>
						</div>
						{error && <p className="error" role="alert">{error}</p>}
						{storageWarning && <p className="warning" role="status">{storageWarning}</p>}
						{conflict && (
							<div className="conflict-panel" role="alert">
								<p>This document was changed elsewhere. Your local draft is preserved. Choose which version to keep.</p>
								<div className="editor-actions">
									<button className="button-secondary" type="button" onClick={useServerVersion}>Load latest server version</button>
									<button type="button" onClick={overwriteWithDraft}>Keep my draft and overwrite</button>
								</div>
							</div>
						)}
						<label className="editor-label">Markdown content</label>
						<Suspense fallback={<p className="muted">Loading Markdown editor…</p>}>
							<MarkdownEditor value={content} onChange={(value) => changeDraft({ content: value })} />
						</Suspense>
					</form>
				)}
			</main>
		</div>
	);
}

export default function App() {
	return (
		<BrowserRouter>
			<Routes>
				<Route path="/login" element={<AuthForm mode="login" />} />
				<Route path="/signup" element={<AuthForm mode="signup" />} />
				<Route path="/projects" element={<ProtectedRoute><ProjectsPage /></ProtectedRoute>} />
				<Route path="/projects/:projectId" element={<ProtectedRoute><ProjectPage /></ProtectedRoute>} />
				<Route path="/projects/:projectId/documents/:documentId" element={<ProtectedRoute><DocumentPage /></ProtectedRoute>} />
				<Route path="*" element={<Navigate to="/projects" replace />} />
			</Routes>
		</BrowserRouter>
	);
}
