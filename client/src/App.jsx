import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
	createBrowserRouter,
	createRoutesFromElements,
	Link,
	Navigate,
	Route,
	RouterProvider,
	useNavigate,
	useParams,
	useSearchParams,
	useBlocker,
} from 'react-router-dom';
import { clearPasswordRecoverySession, hasPasswordRecoverySession, supabase } from './lib/supabase.js';
import './styles.css';

const MarkdownEditor = lazy(() => import('./components/MarkdownEditor.jsx'));

async function apiRequest(path, { method = 'GET', body } = {}) {
	const headers = body === undefined ? {} : { 'Content-Type': 'application/json' };
	const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
	if (sessionError) throw new Error(sessionError.message || 'Unable to read the current session.');
	if (sessionData.session?.access_token) {
		headers.Authorization = `Bearer ${sessionData.session.access_token}`;
	}

	let response;
	try {
		response = await fetch(path, {
			method,
			headers,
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

function useSupabaseSession() {
	const [authState, setAuthState] = useState({ session: null, isPending: true, error: null, event: null });

	useEffect(() => {
		let active = true;
		const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
			if (active) setAuthState({ session, isPending: false, error: null, event });
		});
		supabase.auth.getSession()
			.then(({ data, error }) => {
				if (active) setAuthState((current) => ({ ...current, session: data.session, isPending: false, error }));
			})
			.catch((error) => {
				if (active) setAuthState((current) => ({ ...current, session: null, isPending: false, error }));
			});
		return () => {
			active = false;
			subscription.unsubscribe();
		};
	}, []);

	return authState;
}

function draftKey(userId, documentId, branchName = 'main') {
	return `varient:draft:${userId}:${documentId}:${branchName}`;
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

function downloadMarkdown(name, content) {
	const blob = new Blob([content ?? ''], { type: 'text/markdown;charset=utf-8' });
	const url = URL.createObjectURL(blob);
	const link = window.document.createElement('a');
	link.href = url;
	link.download = `${name.replace(/[\\/:*?"<>|]/g, '_') || 'document'}.md`;
	link.click();
	window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function AuthForm({ mode }) {
	const navigate = useNavigate();
	const { session, isPending, error: sessionError } = useSupabaseSession();
	const [name, setName] = useState('');
	const [email, setEmail] = useState('');
	const [password, setPassword] = useState('');
	const [showPassword, setShowPassword] = useState(false);
	const [error, setError] = useState('');
	const [notice, setNotice] = useState('');
	const [submitting, setSubmitting] = useState(false);
	const isSignup = mode === 'signup';

	useEffect(() => {
		if (!isPending && session?.user?.email_confirmed_at) navigate('/projects', { replace: true });
	}, [isPending, session, navigate]);

	async function handleSubmit(event) {
		event.preventDefault();
		setError('');
		setNotice('');
		setSubmitting(true);

		try {
			if (isSignup) {
				const { data, error: signupError } = await supabase.auth.signUp({
					email,
					password,
					options: {
						data: { name },
						emailRedirectTo: `${window.location.origin}/auth/callback`,
					},
				});
				if (signupError) throw signupError;
				if (data.session?.user.email_confirmed_at) {
					navigate('/projects', { replace: true });
				} else {
					setNotice(`Check ${email} for the confirmation email to finish creating your account.`);
				}
			} else {
				const { data, error: signInError } = await supabase.auth.signInWithPassword({ email, password });
				if (signInError?.code === 'email_not_confirmed') {
					setNotice('Verify your email address before signing in.');
					return;
				}
				if (signInError) throw signInError;
				if (!data.user.email_confirmed_at) {
					setNotice('Verify your email address before signing in.');
					return;
				}
				navigate('/projects', { replace: true });
			}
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
						<span className="auth-password-control">
							<input autoComplete={isSignup ? 'new-password' : 'current-password'} type={showPassword ? 'text' : 'password'} value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} required />
							<button className="button-secondary" type="button" aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)}>
								{showPassword ? 'Hide' : 'Show'}
							</button>
						</span>
					</label>
					{sessionError && <p className="error" role="alert">{sessionError.message}</p>}
					{error && <p className="error" role="alert">{error}</p>}
					{notice && (
						<p className="success" role="status">
							{notice} <Link to={`/verify-email?email=${encodeURIComponent(email)}`}>Resend confirmation email</Link>
						</p>
					)}
					{!isSignup && <Link to={`/forgot-password?email=${encodeURIComponent(email)}`}>Forgot password?</Link>}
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

function AuthCallback() {
	const navigate = useNavigate();
	const { session, isPending, error } = useSupabaseSession();
	const callbackParams = new URLSearchParams(window.location.hash.slice(1));
	const callbackError = callbackParams.get('error_description')
		?? new URLSearchParams(window.location.search).get('error_description');

	useEffect(() => {
		if (!isPending && session?.user?.email_confirmed_at) navigate('/projects', { replace: true });
	}, [isPending, session, navigate]);

	if (isPending) return <main className="centered"><p>Confirming your email…</p></main>;
	return (
		<main className="auth-page">
			<section className="panel auth-panel">
				<h1>Email confirmation</h1>
				<p className="error" role="alert">
					{error?.message || callbackError || 'This confirmation link is invalid or has expired. Request a new email and try again.'}
				</p>
				<Link to="/login">Continue to sign in</Link>
			</section>
		</main>
	);
}

function VerifyEmailPage() {
	const [searchParams] = useSearchParams();
	const email = searchParams.get('email') ?? '';
	const [notice, setNotice] = useState('');
	const [error, setError] = useState('');
	const [sending, setSending] = useState(false);

	async function resendVerification() {
		setSending(true);
		setError('');
		setNotice('');
		try {
			const { error: resendError } = await supabase.auth.resend({
				type: 'signup',
				email,
				options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
			});
			if (resendError) throw resendError;
			setNotice('If this address has a pending account, a new confirmation email is on its way.');
		} catch (resendError) {
			setError(resendError.message || 'Unable to resend the confirmation email.');
		} finally {
			setSending(false);
		}
	}

	return (
		<main className="auth-page">
			<section className="panel auth-panel">
				<h1>Verify your email</h1>
				<p className="muted">Confirm your email address before accessing Varient.</p>
				{email ? (
					<>
						<p>{email}</p>
						<button type="button" onClick={() => void resendVerification()} disabled={sending}>
							{sending ? 'Sending…' : 'Resend confirmation email'}
						</button>
					</>
				) : <p className="muted">Sign up again to request a confirmation email.</p>}
				{notice && <p className="success" role="status">{notice}</p>}
				{error && <p className="error" role="alert">{error}</p>}
				<p className="auth-switch"><Link to="/login">Back to sign in</Link></p>
			</section>
		</main>
	);
}

function ForgotPasswordPage() {
	const [searchParams] = useSearchParams();
	const [email, setEmail] = useState(searchParams.get('email') ?? '');
	const [notice, setNotice] = useState('');
	const [error, setError] = useState('');
	const [submitting, setSubmitting] = useState(false);

	async function sendResetEmail(event) {
		event.preventDefault();
		setSubmitting(true);
		setError('');
		setNotice('');
		try {
			const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
				redirectTo: `${window.location.origin}/reset-password`,
			});
			if (resetError) throw resetError;
			setNotice('If an account exists for this address, a password reset email is on its way.');
		} catch (resetError) {
			setError(resetError.message || 'Unable to send a password reset email.');
		} finally {
			setSubmitting(false);
		}
	}

	return (
		<main className="auth-page">
			<section className="panel auth-panel">
				<h1>Forgot password?</h1>
				<p className="muted">Enter your email and we’ll send a secure reset link.</p>
				<form className="stack" onSubmit={sendResetEmail}>
					<label>
						Email
						<input autoComplete="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
					</label>
					{error && <p className="error" role="alert">{error}</p>}
					{notice && <p className="success" role="status">{notice}</p>}
					<button type="submit" disabled={submitting}>
						{submitting ? 'Sending…' : 'Send reset email'}
					</button>
				</form>
				<p className="auth-switch"><Link to="/login">Back to sign in</Link></p>
			</section>
		</main>
	);
}

function ResetPasswordPage() {
	const navigate = useNavigate();
	const { session, isPending, error: sessionError, event } = useSupabaseSession();
	const [recoveryReady, setRecoveryReady] = useState(hasPasswordRecoverySession);
	const [password, setPassword] = useState('');
	const [confirmPassword, setConfirmPassword] = useState('');
	const [showPassword, setShowPassword] = useState(false);
	const [error, setError] = useState('');
	const [submitting, setSubmitting] = useState(false);

	useEffect(() => {
		if (event === 'PASSWORD_RECOVERY') setRecoveryReady(true);
		if (event === 'SIGNED_OUT') setRecoveryReady(false);
	}, [event]);

	async function updatePassword(event) {
		event.preventDefault();
		setError('');
		if (password !== confirmPassword) {
			setError('The passwords do not match.');
			return;
		}
		setSubmitting(true);
		try {
			const { error: updateError } = await supabase.auth.updateUser({ password });
			if (updateError) throw updateError;
			clearPasswordRecoverySession();
			navigate('/projects', { replace: true });
		} catch (updateError) {
			setError(updateError.message || 'Unable to update your password.');
		} finally {
			setSubmitting(false);
		}
	}

	if (isPending) return <main className="centered"><p>Checking your reset link…</p></main>;
	if (sessionError) return <main className="centered"><p className="error" role="alert">{sessionError.message}</p></main>;
	if (!session || !recoveryReady) {
		return (
			<main className="auth-page">
				<section className="panel auth-panel">
					<h1>Reset link unavailable</h1>
					<p className="error" role="alert">This reset link is invalid or has expired. Request a new one to continue.</p>
					<Link to="/forgot-password">Request another reset link</Link>
				</section>
			</main>
		);
	}

	return (
		<main className="auth-page">
			<section className="panel auth-panel">
				<h1>Choose a new password</h1>
				<form className="stack" onSubmit={updatePassword}>
					<label>
						New password
						<span className="auth-password-control">
							<input type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} required />
							<button className="button-secondary" type="button" aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)}>
								{showPassword ? 'Hide' : 'Show'}
							</button>
						</span>
					</label>
					<label>
						Confirm new password
						<input type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={8} required />
					</label>
					{error && <p className="error" role="alert">{error}</p>}
					<button type="submit" disabled={submitting}>
						{submitting ? 'Updating…' : 'Update password'}
					</button>
				</form>
			</section>
		</main>
	);
}

function ProtectedRoute({ children }) {
	const { session, isPending, error } = useSupabaseSession();
	if (isPending) return <main className="centered"><p>Checking your session…</p></main>;
	if (error) return <main className="centered"><p className="error" role="alert">{error.message}</p></main>;
	if (!session) return <Navigate to="/login" replace />;
	if (!session.user.email_confirmed_at) {
		return <Navigate to={`/verify-email?email=${encodeURIComponent(session.user.email ?? '')}`} replace />;
	}
	return children;
}

function AppHeader({ title, backTo, backLabel }) {
	const { session } = useSupabaseSession();
	const navigate = useNavigate();
	const [signingOut, setSigningOut] = useState(false);
	const [error, setError] = useState('');

	async function signOut() {
		setSigningOut(true);
		setError('');
		try {
			const { error: signOutError } = await supabase.auth.signOut();
			if (signOutError) throw new Error(signOutError.message || 'Unable to sign out.');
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
									<Link className="list-card-link" to={`/projects/${project.id}`}>
										<strong>{project.name}</strong>
										{project.description && <span className="muted">{project.description}</span>}
									</Link>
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
	const navigate = useNavigate();
	const [project, setProject] = useState(null);
	const [documents, setDocuments] = useState([]);
	const [name, setName] = useState('');
	const [documentSearch, setDocumentSearch] = useState('');
	const [documentSort, setDocumentSort] = useState('updated');
	const [editingDocumentId, setEditingDocumentId] = useState(null);
	const [documentRename, setDocumentRename] = useState('');
	const [documentActionId, setDocumentActionId] = useState(null);
	const [error, setError] = useState('');
	const [loading, setLoading] = useState(true);
	const [creating, setCreating] = useState(false);
	const [deletingProject, setDeletingProject] = useState(false);
	const [editingProject, setEditingProject] = useState(false);
	const [savingProject, setSavingProject] = useState(false);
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

	async function deleteDocumentFromProject(document) {
		if (!window.confirm(`Delete “${document.name}” and its branches and commit history? This cannot be undone.`)) return;
		setDocumentActionId(document.id);
		setError('');
		try {
			await apiRequest(`/api/v1/documents/${document.id}`, { method: 'DELETE' });
			setDocuments((current) => current.filter((entry) => entry.id !== document.id));
		} catch (deleteError) {
			setError(deleteError.message);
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

	function exportDocument(document) {
		downloadMarkdown(document.name, document.content);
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

	async function deleteProject() {
		if (!window.confirm(`Delete “${project?.name}” and all of its documents? This cannot be undone.`)) return;
		setDeletingProject(true);
		setError('');
		try {
			await apiRequest(`/api/v1/projects/${projectId}`, { method: 'DELETE' });
			navigate('/projects', { replace: true });
		} catch (deleteError) {
			setError(deleteError.message);
			setDeletingProject(false);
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
						{error && <p className="error" role="alert">{error}</p>}
						{editingProject ? (
							<section className="panel">
								<h2>Edit project</h2>
								<form className="stack" onSubmit={saveProject}>
									<label>
										Project name
										<input value={projectName} onChange={(event) => setProjectName(event.target.value)} required maxLength={100} />
									</label>
									<label>
										Description <span className="muted">(optional)</span>
										<input value={projectDescription} onChange={(event) => setProjectDescription(event.target.value)} maxLength={500} />
									</label>
									<div className="editor-actions">
										<button type="submit" disabled={savingProject}>{savingProject ? 'Saving…' : 'Save project'}</button>
										<button className="button-secondary" type="button" onClick={() => setEditingProject(false)} disabled={savingProject}>Cancel</button>
									</div>
								</form>
							</section>
						) : (
							<div className="project-overview">
								{project?.description && <p className="project-description">{project.description}</p>}
								<div className="editor-actions">
									<button className="button-secondary" type="button" onClick={startProjectEdit}>Edit project</button>
									<button
										className="button-danger"
										type="button"
										onClick={() => void deleteProject()}
										disabled={deletingProject}
									>
										{deletingProject ? 'Deleting project…' : 'Delete project'}
									</button>
								</div>
							</div>
						)}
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
							<div className="section-heading document-list-heading">
								<h2>Documents</h2>
								<span className="muted">{visibleDocuments.length} of {documents.length}</span>
							</div>
							{documents.length > 0 && (
								<div className="document-list-controls">
									<label>
										Search documents
										<input
											type="search"
											value={documentSearch}
											onChange={(event) => setDocumentSearch(event.target.value)}
											placeholder="Search names and Markdown content"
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
							{error && <p className="error" role="alert">{error}</p>}
							{documents.length === 0 ? (
								<p className="empty-state">No documents yet. Create one to get started.</p>
							) : visibleDocuments.length === 0 ? (
								<div className="empty-state">
									<p>No documents match “{documentSearch}”.</p>
									<button className="button-secondary" type="button" onClick={() => setDocumentSearch('')}>Clear search</button>
								</div>
							) : (
								<ul className="card-list">
									{visibleDocuments.map((document) => (
										<li className="list-card" key={document.id}>
											<div className="document-list-row">
												<Link className="list-card-link" to={`/projects/${projectId}/documents/${document.id}`}>
													<strong>{document.name}</strong>
													<span className="muted">{new Date(document.updatedAt).toLocaleString()}</span>
												</Link>
												<details className="document-actions-menu">
													<summary aria-label={`Actions for ${document.name}`}>Actions</summary>
													<div className="document-actions-options">
														<button type="button" onClick={() => {
															setDocumentRename(document.name);
															setEditingDocumentId(document.id);
															setError('');
														}}>Rename</button>
														<button type="button" onClick={() => void duplicateDocument(document)} disabled={documentActionId !== null}>Duplicate</button>
														<button type="button" onClick={() => exportDocument(document)}>Download Markdown</button>
														<button className="button-danger" type="button" onClick={() => void deleteDocumentFromProject(document)} disabled={documentActionId !== null}>Delete</button>
													</div>
												</details>
											</div>
											{editingDocumentId === document.id && (
												<form className="document-rename-form" onSubmit={(event) => void renameDocument(event, document)}>
													<label>
														Document name
														<input value={documentRename} onChange={(event) => setDocumentRename(event.target.value)} required maxLength={100} />
													</label>
													<button type="submit" disabled={documentActionId === document.id}>
														{documentActionId === document.id ? 'Saving…' : 'Save name'}
													</button>
													<button className="button-secondary" type="button" onClick={() => setEditingDocumentId(null)} disabled={documentActionId === document.id}>Cancel</button>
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
		</div>
	);
}

function DocumentPage() {
	const { projectId, documentId } = useParams();
	const navigate = useNavigate();
	const [searchParams, setSearchParams] = useSearchParams();
	const { session } = useSupabaseSession();
	const [userId, setUserId] = useState(null);
	const [document, setDocument] = useState(null);
	const [branches, setBranches] = useState([]);
	const [branchName, setBranchName] = useState(() => searchParams.get('branch') || 'main');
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
	const [commitMessage, setCommitMessage] = useState('');
	const [committing, setCommitting] = useState(false);
	const [commits, setCommits] = useState([]);
	const [historyLoading, setHistoryLoading] = useState(true);
	const [historyError, setHistoryError] = useState('');
	const [selectedCommit, setSelectedCommit] = useState(null);
	const [snapshotLoading, setSnapshotLoading] = useState(false);
	const [restoreCandidate, setRestoreCandidate] = useState(null);
	const [restoringCommitId, setRestoringCommitId] = useState(null);
	const [fromCommitId, setFromCommitId] = useState('');
	const [toCommitId, setToCommitId] = useState('');
	const [comparison, setComparison] = useState(null);
	const [comparisonLoading, setComparisonLoading] = useState(false);
	const editorLocked = committing || restoringCommitId !== null;
	const dirty = savedSnapshot !== null && (name !== savedSnapshot.name || content !== savedSnapshot.content);
	const hasPendingDraft = dirty || saveState === 'saving' || saveState === 'failed' || Boolean(conflict);
	const blocker = useBlocker(({ currentLocation, nextLocation }) =>
		hasPendingDraft
		&& (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search));
	const latestDraft = useRef({ name: '', content: '' });
	const version = useRef(null);
	const documentVersion = useRef(null);
	const saving = useRef(false);
	const commitForm = useRef(null);
	const commitMessageInput = useRef(null);
	const historySection = useRef(null);
	const activeDocumentId = useRef(`${userId}:${documentId}:${branchName}`);
	activeDocumentId.current = `${userId}:${documentId}:${branchName}`;

	useEffect(() => {
		if (!hasPendingDraft) return undefined;
		function warnBeforeUnload(event) {
			event.preventDefault();
			event.returnValue = '';
		}
		window.addEventListener('beforeunload', warnBeforeUnload);
		return () => window.removeEventListener('beforeunload', warnBeforeUnload);
	}, [hasPendingDraft]);

	useEffect(() => {
		setBranchName(searchParams.get('branch') || 'main');
	}, [documentId]);

	useEffect(() => {
		if (searchParams.get('branch') !== branchName) {
			setSearchParams(branchName === 'main' ? {} : { branch: branchName }, { replace: true });
		}
	}, [branchName, searchParams, setSearchParams]);

	useEffect(() => {
		let active = true;
		if (!session?.user?.id) {
			setUserId(null);
			return () => { active = false; };
		}

		setUserId(null);
		apiRequest('/api/v1/me')
			.then(({ user }) => {
				if (active) setUserId(user.id);
			})
			.catch((loadError) => {
				if (active) {
					setError(loadError.message);
					setLoading(false);
				}
			});
		return () => { active = false; };
	}, [session?.user?.id]);

	useEffect(() => {
		let active = true;
		setLoading(true);
		setDocument(null);
		setSavedSnapshot(null);
		setConflict(null);
		setError('');
		setSelectedCommit(null);
		setStorageWarning('');
		setSaveState('loading');
		if (!userId) return () => { active = false; };

		Promise.all([
			apiRequest(`/api/v1/documents/${documentId}`),
			apiRequest(`/api/v1/documents/${documentId}/branches/${encodeURIComponent(branchName)}`),
			apiRequest(`/api/v1/documents/${documentId}/branches`),
		])
			.then(([{ document: baseDocument }, { document: branchDraft }, { branches: branchList }]) => {
				if (!active) return;
				let draft = null;
				try {
					draft = readLocalDraft(draftKey(userId, documentId, branchName));
				} catch {
					setStorageWarning('A local recovery draft could not be read. The saved server version is shown.');
				}

				const result = { ...baseDocument, content: branchDraft.content, updatedAt: branchDraft.updatedAt, branchName };
				setDocument(result);
				setBranches(branchList);
				setSavedSnapshot({ name: result.name, content: result.content });
				version.current = result.updatedAt;
				documentVersion.current = baseDocument.updatedAt;

				if (draft && typeof draft.name === 'string' && typeof draft.content === 'string') {
					latestDraft.current = { name: draft.name, content: draft.content };
					setName(draft.name);
					setContent(draft.content);
					const differsFromServer = draft.name !== result.name || draft.content !== result.content;
					if (!differsFromServer) {
						try {
							clearLocalDraft(draftKey(userId, documentId, branchName));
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
	}, [documentId, userId, branchName]);

	useEffect(() => {
		let active = true;
		setHistoryLoading(true);
		setHistoryError('');
		apiRequest(`/api/v1/documents/${documentId}/commits`)
			.then(({ commits: result }) => {
				if (active) setCommits(result.filter((commit) => commit.branchName === branchName));
			})
			.catch((loadError) => {
				if (active) setHistoryError(loadError.message);
			})
			.finally(() => {
				if (active) setHistoryLoading(false);
			});
		return () => { active = false; };
	}, [documentId, branchName]);

	useEffect(() => {
		if (commits.length === 0) {
			setFromCommitId('');
			setToCommitId('');
			return;
		}
		setFromCommitId((current) => commits.some(({ id }) => id === current)
			? current
			: (commits[1] ?? commits[0]).id);
		setToCommitId((current) => commits.some(({ id }) => id === current) ? current : commits[0].id);
		setComparison(null);
	}, [commits]);

	async function refreshHistory() {
		setHistoryError('');
		try {
			const { commits: result } = await apiRequest(`/api/v1/documents/${documentId}/commits`);
			setCommits(result.filter((commit) => commit.branchName === branchName));
		} catch (loadError) {
			setHistoryError(loadError.message);
		}
	}

	async function inspectCommit(commitId) {
		setSelectedCommit(null);
		setSnapshotLoading(true);
		setHistoryError('');
		try {
			const { commit } = await apiRequest(`/api/v1/documents/${documentId}/commits/${commitId}`);
			setSelectedCommit(commit);
			return commit;
		} catch (loadError) {
			setHistoryError(loadError.message);
			return null;
		} finally {
			setSnapshotLoading(false);
		}
	}

	async function compareSelectedCommits() {
		if (!fromCommitId || !toCommitId) return;
		setComparisonLoading(true);
		setHistoryError('');
		setComparison(null);
		try {
			const query = new URLSearchParams({ fromCommitId, toCommitId });
			const { comparison: result } = await apiRequest(
				`/api/v1/documents/${documentId}/compare?${query}`,
			);
			setComparison(result);
		} catch (compareError) {
			setHistoryError(compareError.message);
		} finally {
			setComparisonLoading(false);
		}
	}

	function changeDraft(changes) {
		const nextDraft = { ...latestDraft.current, ...changes };
		latestDraft.current = nextDraft;
		if (changes.name !== undefined) setName(changes.name);
		if (changes.content !== undefined) setContent(changes.content);
		setError('');
		try {
			writeLocalDraft(draftKey(userId, documentId, branchName), {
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
		const target = `${userId}:${documentId}:${branchName}`;
		saving.current = true;
		setSaveState('saving');
		setError('');
		let didSave = false;
		try {
			let updatedName = document?.name;
			if (draft.name !== updatedName) {
				const { document: renamed } = await apiRequest(`/api/v1/documents/${documentId}`, {
					method: 'PATCH',
					body: { name: draft.name, expectedUpdatedAt: documentVersion.current },
				});
				documentVersion.current = renamed.updatedAt;
				updatedName = renamed.name;
			}
			const { document: branchUpdated } = await apiRequest(
				`/api/v1/documents/${documentId}/branches/${encodeURIComponent(branchName)}`,
				{ method: 'PATCH', body: { content: draft.content, expectedUpdatedAt } },
			);
			const updated = {
				...document,
				name: updatedName,
				content: branchUpdated.content,
				updatedAt: branchUpdated.updatedAt,
				branchName,
			};
			if (activeDocumentId.current !== target) return;
			documentVersion.current = branchUpdated.documentUpdatedAt;
			didSave = true;
			version.current = updated.updatedAt;
			setDocument(updated);
			setSavedSnapshot({ name: draft.name, content: draft.content });
			setConflict(null);
			setSaveState('saved');

			if (latestDraft.current.name === draft.name && latestDraft.current.content === draft.content) {
				try {
					clearLocalDraft(draftKey(userId, documentId, branchName));
					setStorageWarning('');
				} catch {
					setStorageWarning('Your document is saved, but its local recovery copy could not be cleared.');
				}
			} else {
				try {
					writeLocalDraft(draftKey(userId, documentId, branchName), {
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
	}, [name, content, dirty, loading, document, conflict, saveAttempt, branchName]);

	useEffect(() => {
		function handleEditorShortcut(event) {
			const key = event.key.toLowerCase();
			const hasCommandModifier = event.metaKey || event.ctrlKey;
			if (hasCommandModifier && !event.altKey && key === 's') {
				event.preventDefault();
				if (dirty && saveState !== 'saving' && !conflict) void saveDocument();
				return;
			}

			const activeElement = window.document.activeElement;
			const isFormField = activeElement instanceof HTMLElement
				&& activeElement.matches('input, textarea, select');
			if (!event.ctrlKey && !event.metaKey && event.altKey && event.shiftKey && key === 'h') {
				if (isFormField) return;
				event.preventDefault();
				historySection.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
				historySection.current?.focus({ preventScroll: true });
				return;
			}

			if (!hasCommandModifier || event.altKey || event.shiftKey || key !== 'enter') return;
			if (isFormField && !activeElement.closest('.commit-form')) return;
			event.preventDefault();
			if (!commitMessage.trim()) {
				commitMessageInput.current?.focus();
				return;
			}
			commitForm.current?.requestSubmit();
		}

		window.addEventListener('keydown', handleEditorShortcut);
		return () => window.removeEventListener('keydown', handleEditorShortcut);
	}, [commitMessage, conflict, dirty, saveState, saveDocument]);

	async function commitDraft(event) {
		event.preventDefault();
		if (dirty || saveState !== 'saved' || !version.current) {
			setError('Wait for the draft to finish saving before creating a commit.');
			return;
		}
		setCommitting(true);
		setError('');
		try {
			const { document: updated, branch } = await apiRequest(`/api/v1/documents/${documentId}/commits`, {
				method: 'POST',
				body: {
					message: commitMessage,
					expectedUpdatedAt: version.current,
					branchName,
				},
			});
			version.current = updated.updatedAt;
			documentVersion.current = updated.documentUpdatedAt ?? documentVersion.current;
			setDocument(updated);
			setBranches((current) => current.map((entry) => entry.name === branchName
				? { ...entry, headCommitId: branch.headCommitId }
				: entry));
			setSavedSnapshot({ name: updated.name, content: updated.content });
			latestDraft.current = { name: updated.name, content: updated.content };
			setCommitMessage('');
			setSaveState('saved');
			try {
				clearLocalDraft(draftKey(userId, documentId, branchName));
			} catch {
				setStorageWarning('Commit created, but the local recovery copy could not be cleared.');
			}
			await refreshHistory();
		} catch (commitError) {
			setError(commitError.message);
			if (commitError.status === 409) setSaveState('conflict');
		} finally {
			setCommitting(false);
		}
	}

	async function previewRestore(commit) {
		const snapshot = await inspectCommit(commit.id);
		if (snapshot) setRestoreCandidate(snapshot);
	}

	async function restoreSnapshot() {
		const commit = restoreCandidate;
		if (!commit) return;
		if (dirty || saveState !== 'saved' || conflict) {
			setHistoryError('Save or resolve your current draft before restoring a snapshot.');
			return;
		}
		setRestoringCommitId(commit.id);
		setHistoryError('');
		try {
			const { document: restored, branch } = await apiRequest(
				`/api/v1/documents/${documentId}/commits/${commit.id}/restore`,
				{
					method: 'POST',
					body: { expectedUpdatedAt: version.current, branchName },
				},
			);
			version.current = restored.updatedAt;
			documentVersion.current = restored.documentUpdatedAt ?? documentVersion.current;
			setBranches((current) => current.map((entry) => entry.name === branchName
				? { ...entry, headCommitId: branch.headCommitId }
				: entry));
			const restoredDraft = { name: restored.name, content: restored.content };
			latestDraft.current = restoredDraft;
			setDocument(restored);
			setName(restored.name);
			setContent(restored.content);
			setSavedSnapshot(restoredDraft);
			setConflict(null);
			setError('');
			setSaveState('saved');
			setSelectedCommit(null);
			setRestoreCandidate(null);
			try {
				clearLocalDraft(draftKey(userId, documentId, branchName));
				setStorageWarning('');
			} catch {
				setStorageWarning('Snapshot restored, but the local recovery copy could not be cleared.');
			}
			await refreshHistory();
		} catch (restoreError) {
			setHistoryError(restoreError.message);
			if (restoreError.status === 409) setSaveState('conflict');
		} finally {
			setRestoringCommitId(null);
		}
	}

	async function useServerVersion() {
		const latest = conflict?.latestDocument;
		if (!latest) return;
		let branchLatest = latest;
		try {
			const result = await apiRequest(
				`/api/v1/documents/${documentId}/branches/${encodeURIComponent(branchName)}`,
			);
			branchLatest = result.document;
		} catch (loadError) {
			setError(loadError.message);
			return;
		}
		documentVersion.current = branchLatest.documentUpdatedAt ?? latest.updatedAt ?? documentVersion.current;
		version.current = branchLatest.updatedAt;
		const nextDraft = { name: latest.name, content: branchLatest.content };
		latestDraft.current = nextDraft;
		setDocument({ ...document, ...latest, content: branchLatest.content, updatedAt: branchLatest.updatedAt, branchName });
		setName(nextDraft.name);
		setContent(nextDraft.content);
		setSavedSnapshot(nextDraft);
		setConflict(null);
		setError('');
		setSaveState('saved');
		try {
			clearLocalDraft(draftKey(userId, documentId, branchName));
			setStorageWarning('');
		} catch {
			setStorageWarning('The local recovery draft could not be cleared.');
		}
	}

	async function overwriteWithDraft() {
		const latest = conflict?.latestDocument;
		if (!latest) return;
		try {
			const { document: latestBranch } = await apiRequest(
				`/api/v1/documents/${documentId}/branches/${encodeURIComponent(branchName)}`,
			);
			version.current = latestBranch.updatedAt;
			documentVersion.current = latestBranch.documentUpdatedAt;
		} catch (loadError) {
			setError(loadError.message);
			return;
		}
		setConflict(null);
		setError('');
		void saveDocument(latestDraft.current, version.current);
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
					<>
						<form className="document-form" onSubmit={(event) => {
							event.preventDefault();
							void saveDocument({ name, content }, version.current);
						}}>
							<div className="branch-toolbar panel">
								<label>
									Branch
									<select
										value={branchName}
										onChange={(event) => setBranchName(event.target.value)}
										disabled={dirty || saveState === 'saving' || saveState === 'loading' || Boolean(conflict) || editorLocked}
									>
										{branches.map((branch) => (
											<option key={branch.id} value={branch.name}>{branch.name}</option>
										))}
									</select>
								</label>
								<Link
									className="button-secondary"
									to={`/projects/${projectId}/documents/${documentId}/branches?branch=${encodeURIComponent(branchName)}`}
									aria-disabled={editorLocked}
									onClick={(event) => {
										if (editorLocked) event.preventDefault();
									}}
								>
									Manage branches
								</Link>
								<span className="muted">Save the current draft before switching branches.</span>
							</div>
							<div className="editor-toolbar">
								<label className="document-name">
									Document name
									<input value={name} onChange={(event) => changeDraft({ name: event.target.value })} required maxLength={100} disabled={editorLocked} />
								</label>
								<div className="editor-actions">
									<span className={`save-status save-${saveState}`} role="status">
										{saveState === 'saving' ? 'Saving…' : conflict ? 'Version conflict' : saveState === 'failed' ? 'Save failed' : dirty ? 'Unsaved changes' : 'Saved'}
									</span>
									<button type="button" onClick={() => void saveDocument()} disabled={!dirty || saveState === 'saving' || Boolean(conflict)} aria-keyshortcuts="Control+S Meta+S" title="Save draft (Ctrl/⌘+S)">
										{saveState === 'failed' ? 'Retry save' : 'Save now'}
									</button>
									<button className="button-secondary" type="button" onClick={() => downloadMarkdown(name || 'document', content)}>
										Download Markdown
									</button>
									<button className="button-danger" type="button" onClick={deleteDocument} disabled={deleting || saveState === 'saving' || editorLocked}>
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
								<MarkdownEditor value={content} onChange={(value) => changeDraft({ content: value })} editable={!editorLocked} />
							</Suspense>
						</form>

						<section className="panel commit-panel">
							<div className="section-heading">
								<h2>Create commit</h2>
								<span className="muted">{branchName} branch</span>
							</div>
							<form className="commit-form" ref={commitForm} onSubmit={commitDraft}>
								<label>
									Commit message
									<input
										ref={commitMessageInput}
										value={commitMessage}
										onChange={(event) => setCommitMessage(event.target.value)}
										maxLength={500}
										required
										placeholder="Describe this version"
									/>
								</label>
								<button type="submit" disabled={committing || dirty || saveState !== 'saved' || Boolean(conflict)} aria-keyshortcuts="Control+Enter Meta+Enter" title="Commit saved draft (Ctrl/⌘+Enter)">
									{committing ? 'Committing…' : 'Commit saved draft'}
								</button>
							</form>
						</section>

						<section className="section history-section" ref={historySection} tabIndex={-1}>
							<div className="section-heading">
								<h2>Commit history</h2>
								<span className="muted">{commits.length} · Alt+Shift+H to jump here</span>
							</div>
							{historyError && <p className="error" role="alert">{historyError}</p>}
							{commits.length > 0 && (
								<div className="compare-controls panel">
									<label>
										Compare from
										<select value={fromCommitId} onChange={(event) => setFromCommitId(event.target.value)}>
											{commits.map((commit) => (
												<option key={commit.id} value={commit.id}>
													{commit.message} · {new Date(commit.createdAt).toLocaleString()}
												</option>
											))}
										</select>
									</label>
									<label>
										Compare to
										<select value={toCommitId} onChange={(event) => setToCommitId(event.target.value)}>
											{commits.map((commit) => (
												<option key={commit.id} value={commit.id}>
													{commit.message} · {new Date(commit.createdAt).toLocaleString()}
												</option>
											))}
										</select>
									</label>
									<button type="button" onClick={() => void compareSelectedCommits()} disabled={comparisonLoading}>
										{comparisonLoading ? 'Comparing…' : 'Compare'}
									</button>
								</div>
							)}
							{comparisonLoading && <p className="muted">Comparing snapshots…</p>}
							{comparison && <CommitDiffViewer comparison={comparison} />}
							{historyLoading ? <p className="muted">Loading history…</p> : commits.length === 0 ? (
								<p className="empty-state">No commits yet.</p>
							) : (
								<ul className="commit-list">
									{commits.map((commit) => (
										<li className="commit-item" key={commit.id}>
											<div className="commit-summary">
												<strong>{commit.message}</strong>
												<span className="commit-meta">
													{commit.authorName} · {new Date(commit.createdAt).toLocaleString()} · <span className="commit-hash"><code>{commit.hash.trim()}</code><CopyHashButton hash={commit.hash} /></span>
												</span>
											</div>
											<div className="editor-actions">
												<button className="button-secondary" type="button" onClick={() => void inspectCommit(commit.id)}>
													Inspect
												</button>
												<button
													className="button-secondary"
													type="button"
													onClick={() => void previewRestore(commit)}
													disabled={dirty || saveState !== 'saved' || Boolean(conflict) || restoringCommitId !== null}
												>
													{restoringCommitId === commit.id ? 'Restoring…' : 'Preview restore'}
												</button>
											</div>
										</li>
									))}
								</ul>
							)}
							{snapshotLoading && <p className="muted">Loading snapshot…</p>}
							{selectedCommit && (
								<div className="snapshot-preview">
									<div className="section-heading">
										<h3>{selectedCommit.message}</h3>
										<button className="button-secondary" type="button" onClick={() => setSelectedCommit(null)}>Close snapshot</button>
									</div>
									<p className="commit-meta">
										{selectedCommit.authorName} · {new Date(selectedCommit.createdAt).toLocaleString()} · <span className="commit-hash"><code>{selectedCommit.hash.trim()}</code><CopyHashButton hash={selectedCommit.hash} /></span>
									</p>
									<pre>{selectedCommit.content}</pre>
								</div>
							)}
							{restoreCandidate && (
								<div className="navigation-confirm-backdrop">
									<section className="panel restore-preview" role="alertdialog" aria-modal="true" aria-labelledby="restore-preview-title">
										<h2 id="restore-preview-title">Restore “{restoreCandidate.message}”?</h2>
										<p className="commit-meta">
											{restoreCandidate.authorName} · {new Date(restoreCandidate.createdAt).toLocaleString()} · <span className="commit-hash"><code>{restoreCandidate.hash.trim()}</code><CopyHashButton hash={restoreCandidate.hash} /></span>
										</p>
										<p>Restoring will create a new commit on <strong>{branchName}</strong>. Existing history will remain unchanged.</p>
										<div className="restore-preview-content">
											<div>
												<strong>Current saved draft</strong>
												<pre>{document?.content ?? ''}</pre>
											</div>
											<div>
												<strong>Selected snapshot</strong>
												<pre>{restoreCandidate.content}</pre>
											</div>
										</div>
										<div className="editor-actions">
											<button className="button-secondary" type="button" onClick={() => setRestoreCandidate(null)} disabled={restoringCommitId !== null}>Cancel</button>
											<button type="button" onClick={() => void restoreSnapshot()} disabled={restoringCommitId !== null}>
												{restoringCommitId === restoreCandidate.id ? 'Restoring…' : 'Create restore commit'}
											</button>
										</div>
									</section>
								</div>
							)}
						</section>
					</>
				)}
			</main>
			{blocker.state === 'blocked' && (
				<div className="navigation-confirm-backdrop">
					<section className="panel navigation-confirm" role="alertdialog" aria-modal="true" aria-labelledby="unsaved-navigation-title">
						<h2 id="unsaved-navigation-title">Leave with unsaved changes?</h2>
						<p>Your latest edits may not have reached the server. A recovery draft may be available in this browser.</p>
						<div className="editor-actions">
							<button className="button-secondary" type="button" onClick={() => blocker.reset()}>Stay on page</button>
							<button type="button" onClick={() => blocker.proceed()}>Leave page</button>
						</div>
					</section>
				</div>
			)}
		</div>
	);
}

function BranchesPage() {
	const { projectId, documentId } = useParams();
	const navigate = useNavigate();
	const [searchParams] = useSearchParams();
	const basePath = `/projects/${projectId}/documents/${documentId}`;
	const returnBranch = searchParams.get('branch') || 'main';
	const [document, setDocument] = useState(null);
	const [branches, setBranches] = useState([]);
	const [commits, setCommits] = useState([]);
	const [sourceBranchName, setSourceBranchName] = useState('main');
	const [sourceCommitId, setSourceCommitId] = useState('');
	const [newBranchName, setNewBranchName] = useState('');
	const [editingBranchId, setEditingBranchId] = useState(null);
	const [branchRenameName, setBranchRenameName] = useState('');
	const [savingBranchId, setSavingBranchId] = useState(null);
	const [deletingBranchId, setDeletingBranchId] = useState(null);
	const [fromBranchName, setFromBranchName] = useState('main');
	const [fromCommitId, setFromCommitId] = useState('');
	const [toBranchName, setToBranchName] = useState('main');
	const [toCommitId, setToCommitId] = useState('');
	const [comparison, setComparison] = useState(null);
	const [mergeSourceName, setMergeSourceName] = useState('');
	const [mergeTargetName, setMergeTargetName] = useState('main');
	const [mergePreview, setMergePreview] = useState(null);
	const [mergeChoices, setMergeChoices] = useState({});
	const [mergeMessage, setMergeMessage] = useState('');
	const [loading, setLoading] = useState(true);
	const [creating, setCreating] = useState(false);
	const [comparing, setComparing] = useState(false);
	const [previewingMerge, setPreviewingMerge] = useState(false);
	const [merging, setMerging] = useState(false);
	const [mergeNotice, setMergeNotice] = useState('');
	const [error, setError] = useState('');

	useEffect(() => {
		let active = true;
		setLoading(true);
		setError('');
		Promise.all([
			apiRequest(`/api/v1/documents/${documentId}`),
			apiRequest(`/api/v1/documents/${documentId}/branches`),
			apiRequest(`/api/v1/documents/${documentId}/commits`),
		])
			.then(([documentResult, branchResult, commitResult]) => {
				if (!active) return;
				setDocument(documentResult.document);
				setBranches(branchResult.branches);
				setCommits(commitResult.commits);
			})
			.catch((loadError) => {
				if (active) setError(loadError.message);
			})
			.finally(() => {
				if (active) setLoading(false);
			});
		return () => { active = false; };
	}, [documentId]);

	useEffect(() => {
		if (!branches.length) return;
		const initialBranch = branches.find(({ name }) => name === 'main') ?? branches[0];
		setSourceBranchName((name) => branches.some((branch) => branch.name === name) ? name : initialBranch.name);
		setFromBranchName((name) => branches.some((branch) => branch.name === name) ? name : initialBranch.name);
		setToBranchName((name) => branches.some((branch) => branch.name === name) ? name : initialBranch.name);
		setMergeSourceName((name) => branches.some((branch) => branch.name === name)
			? name
			: branches.find((branch) => branch.name !== 'main')?.name ?? '');
		setMergeTargetName((name) => branches.some((branch) => branch.name === name) ? name : initialBranch.name);
	}, [branches]);

	const sourceBranch = branches.find(({ name }) => name === sourceBranchName);
	const sourceCommits = getBranchHistory(sourceBranch, commits);
	const fromBranch = branches.find(({ name }) => name === fromBranchName);
	const fromCommits = getBranchHistory(fromBranch, commits);
	const toBranch = branches.find(({ name }) => name === toBranchName);
	const toCommits = getBranchHistory(toBranch, commits);
	const mergeResultContent = getMergePreviewContent(mergePreview, mergeChoices);

	useEffect(() => {
		setSourceCommitId((current) => sourceCommits.some(({ id }) => id === current)
			? current
			: sourceBranch?.headCommitId ?? sourceCommits[0]?.id ?? '');
	}, [sourceBranch?.headCommitId, sourceBranchName, commits]);

	useEffect(() => {
		setFromCommitId((current) => fromCommits.some(({ id }) => id === current)
			? current
			: fromBranch?.headCommitId ?? fromCommits[0]?.id ?? '');
	}, [fromBranch?.headCommitId, fromBranchName, commits]);

	useEffect(() => {
		setToCommitId((current) => toCommits.some(({ id }) => id === current)
			? current
			: toBranch?.headCommitId ?? toCommits[0]?.id ?? '');
	}, [toBranch?.headCommitId, toBranchName, commits]);

	async function refreshBranchData() {
		const [branchResult, commitResult] = await Promise.all([
			apiRequest(`/api/v1/documents/${documentId}/branches`),
			apiRequest(`/api/v1/documents/${documentId}/commits`),
		]);
		setBranches(branchResult.branches);
		setCommits(commitResult.commits);
	}

	async function createBranch(event) {
		event.preventDefault();
		if (!sourceBranch || !sourceCommitId) return;
		setCreating(true);
		setError('');
		try {
			await apiRequest(`/api/v1/documents/${documentId}/branches`, {
				method: 'POST',
				body: {
					name: newBranchName,
					fromBranchName: sourceBranchName,
					fromCommitId: sourceCommitId,
				},
			});
			setNewBranchName('');
			await refreshBranchData();
		} catch (createError) {
			setError(createError.message);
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
			setMergePreview(null);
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

	async function deleteBranch(branch) {
		if (branch.name === 'main') return;
		if (!window.confirm(`Delete branch “${branch.name}” and its branch-specific commits? Shared history is preserved. This cannot be undone.`)) return;
		setDeletingBranchId(branch.id);
		setError('');
		try {
			await apiRequest(`/api/v1/documents/${documentId}/branches/${encodeURIComponent(branch.name)}`, {
				method: 'DELETE',
			});
			setMergePreview(null);
			await refreshBranchData();
			if (returnBranch === branch.name) {
				navigate(`${basePath}?branch=main`, { replace: true });
			}
		} catch (deleteError) {
			setError(deleteError.message);
		} finally {
			setDeletingBranchId(null);
		}
	}

	async function compareCommits() {
		if (!fromCommitId || !toCommitId) return;
		setComparing(true);
		setError('');
		setComparison(null);
		try {
			const query = new URLSearchParams({ fromCommitId, toCommitId });
			const { comparison: result } = await apiRequest(
				`/api/v1/documents/${documentId}/compare?${query}`,
			);
			setComparison(result);
		} catch (compareError) {
			setError(compareError.message);
		} finally {
			setComparing(false);
		}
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
		if (!mergePreview || mergePreview.status === 'UP_TO_DATE' || mergePreview.tooLarge) return;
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
			setMergeNotice(`Created merge commit ${result.commit.hash.trim().slice(0, 12)}.`);
			setMergePreview(null);
			await refreshBranchData();
		} catch (mergeError) {
			setError(mergeError.message);
		} finally {
			setMerging(false);
		}
	}

	return (
		<div className="page-shell">
			<AppHeader
				title={`${document?.name || 'Document'} branches`}
				backTo={`${basePath}?branch=${encodeURIComponent(returnBranch)}`}
				backLabel="Back to editor"
			/>
			<main className="content editor-content">
				{error && <p className="error" role="alert">{error}</p>}
				{mergeNotice && <p className="success" role="status">{mergeNotice}</p>}
				{loading ? <p className="muted">Loading branches…</p> : (
					<>
						<section className="panel branch-create-panel">
							<h2>Create branch</h2>
							<form className="branch-create-form" onSubmit={createBranch}>
								<label>
									Branch name
									<input
										value={newBranchName}
										onChange={(event) => setNewBranchName(event.target.value)}
										required
										maxLength={100}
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
												{commit.message} · {commit.branchName} · {commit.hash.trim().slice(0, 12)}
											</option>
										))}
									</select>
								</label>
								<button type="submit" disabled={creating || !sourceCommitId}>
									{creating ? 'Creating…' : 'Create branch'}
								</button>
							</form>
						</section>

						<section className="section">
							<div className="section-heading">
								<h2>Branches</h2>
								<span className="muted">{branches.length}</span>
							</div>
							{branches.length === 0 ? <p className="empty-state">No branches found.</p> : (
								<div className="branch-list">
									{branches.map((branch) => {
										const history = getBranchHistory(branch, commits);
										const origin = branch.createdFromCommit;
										return (
											<article className="panel branch-card" key={branch.id}>
												<div className="branch-card-heading">
													<div>
														<h3>{branch.name}</h3>
														<p className="commit-meta">
															Head: {branch.headCommit?.message ?? 'No commit'} · {branch.headCommit?.hash?.trim().slice(0, 12) ?? '—'}
															{branch.headCommit && <> <CopyHashButton hash={branch.headCommit.hash} /></>}
														</p>
														{origin && (
															<p className="commit-meta">
																Started from {branch.createdFromBranch?.name ?? origin.branch.name} · {origin.message} · {origin.hash.trim().slice(0, 12)}
																{' '}<CopyHashButton hash={origin.hash} />
															</p>
														)}
													</div>
													<button
														className="button-secondary"
														type="button"
														onClick={() => navigate(`${basePath}?branch=${encodeURIComponent(branch.name)}`)}
													>
														Switch to branch
													</button>
												</div>
												{branch.name !== 'main' && (
													<div className="branch-management-actions">
														{editingBranchId === branch.id ? (
															<form className="branch-rename-form" onSubmit={(event) => void saveBranchRename(event, branch)}>
																<label>
																	New branch name
																	<input
																		value={branchRenameName}
																		onChange={(event) => setBranchRenameName(event.target.value)}
																		required
																		maxLength={100}
																	/>
																</label>
																<button type="submit" disabled={savingBranchId === branch.id}>
																	{savingBranchId === branch.id ? 'Saving…' : 'Save name'}
																</button>
																<button className="button-secondary" type="button" onClick={() => setEditingBranchId(null)} disabled={savingBranchId === branch.id}>Cancel</button>
															</form>
														) : (
															<>
																<button
																	className="button-secondary"
																	type="button"
																	onClick={() => {
																		setBranchRenameName(branch.name);
																		setEditingBranchId(branch.id);
																		setError('');
																	}}
																>
																	Rename branch
																</button>
																<button
																	className="button-danger"
																	type="button"
																	onClick={() => void deleteBranch(branch)}
																	disabled={deletingBranchId === branch.id}
																>
																	{deletingBranchId === branch.id ? 'Deleting…' : 'Delete branch'}
																</button>
															</>
														)}
													</div>
												)}
												<h4>Reachable commit history</h4>
												{history.length === 0 ? <p className="muted">No commits on this branch yet.</p> : (
													<ul className="branch-commit-list">
														{history.map((commit) => (
															<li key={commit.id} className={commit.isInherited ? 'inherited-commit' : 'unique-commit'}>
																<strong>{commit.message}</strong>
																<span className="commit-meta">
																	{commit.isInherited ? 'Inherited' : 'Unique to this branch'} · {commit.branchName} · {commit.authorName} · {new Date(commit.createdAt).toLocaleString()}
																</span>
																<span className="commit-hash"><code>{commit.hash.trim()}</code><CopyHashButton hash={commit.hash} /></span>
															</li>
														))}
													</ul>
												)}
											</article>
										);
									})}
								</div>
							)}
						</section>

						<section className="section">
							<div className="section-heading"><h2>Merge branches</h2></div>
							<div className="panel merge-panel">
								<div className="compare-controls">
									<label>
										Source branch
										<select value={mergeSourceName} onChange={(event) => {
											setMergeSourceName(event.target.value);
											setMergePreview(null);
										}}>
											{branches.filter((branch) => branch.name !== mergeTargetName)
												.map((branch) => <option key={branch.id} value={branch.name}>{branch.name}</option>)}
										</select>
									</label>
									<label>
										Target branch
										<select value={mergeTargetName} onChange={(event) => {
											setMergeTargetName(event.target.value);
											setMergePreview(null);
										}}>
											{branches.filter((branch) => branch.name !== mergeSourceName)
												.map((branch) => <option key={branch.id} value={branch.name}>{branch.name}</option>)}
										</select>
									</label>
									<button type="button" onClick={() => void previewBranchMerge()}
										disabled={previewingMerge || !mergeSourceName || !mergeTargetName}>
										{previewingMerge ? 'Preparing…' : 'Preview merge'}
									</button>
								</div>
								{mergePreview && (
									<div className="merge-preview">
										<p>
											<strong>{mergePreview.source.name}</strong> → <strong>{mergePreview.target.name}</strong>
											{' · '}
											{mergePreview.status === 'UP_TO_DATE'
												? 'No merge needed'
												: mergePreview.baseCommitIds.length
													? `${mergePreview.baseCommitIds.length} common base${mergePreview.baseCommitIds.length === 1 ? '' : 's'}`
													: 'No common ancestor; using an empty base'}
										</p>
										{mergePreview.degradedBase && (
											<p className="error">Multiple common ancestors required a conservative virtual-base fallback.</p>
										)}
										{mergePreview.status === 'UP_TO_DATE' ? (
											<p className="muted">The source branch is already included in the target.</p>
										) : !mergePreview.target.headCommitId || !mergePreview.source.headCommitId ? (
											<p className="error">Both branches need a commit before they can be merged.</p>
										) : mergePreview.tooLarge ? (
											<p className="error">This document or its changes exceed the safe merge limits.</p>
										) : mergePreview.clean ? (
											<p className="success">No conflicting edits. The merge can be completed automatically.</p>
										) : mergePreview.regions.length === 0 ? (
											<p className="error">Both branches need a commit before they can be merged.</p>
										) : (
											<>
												<p className="muted">Resolve each conflict. The target branch is “ours”; the source branch is “theirs”.</p>
												{mergePreview.regions.map((region, index) => region.type !== 'conflict' ? null : (
													<fieldset className="merge-conflict" key={index}>
														<legend>Conflict {index + 1}</legend>
														<div className="merge-conflict-sides">
															<div><strong>Common base</strong><pre>{region.base.join('\n') || '(empty)'}</pre></div>
															<div><strong>Target (ours)</strong><pre>{region.ours.join('\n') || '(empty)'}</pre></div>
															<div><strong>Source (theirs)</strong><pre>{region.theirs.join('\n') || '(empty)'}</pre></div>
														</div>
														<label>
															Resolution
															<select
																value={mergeChoices[index]?.type ?? ''}
																onChange={(event) => setMergeChoices((current) => ({
																	...current,
																	[index]: { ...current[index], type: event.target.value },
																}))}
															>
																<option value="">Choose a resolution</option>
																<option value="OURS">Use target</option>
																<option value="THEIRS">Use source</option>
																<option value="BOTH">Keep both</option>
																<option value="BASE">Use common base</option>
																<option value="CUSTOM">Enter custom text</option>
															</select>
														</label>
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
										{mergeResultContent !== null && (
											<section className="merge-result-preview" aria-label="Proposed merged result">
												<h3>Proposed merged result</h3>
												<p className="muted">Review the exact content that will be saved in the merge commit.</p>
												<pre>{mergeResultContent || '(empty document)'}</pre>
											</section>
										)}
										{mergePreview.status !== 'UP_TO_DATE'
											&& mergePreview.target.headCommitId && mergePreview.source.headCommitId
											&& !mergePreview.tooLarge
											&& (mergePreview.clean || mergePreview.regions.some((region) => region.type === 'conflict')) && (
												<>
													<label>
														Merge commit message
														<input value={mergeMessage} onChange={(event) => setMergeMessage(event.target.value)} maxLength={500} required />
													</label>
													<button type="button" onClick={() => void applyBranchMerge()} disabled={merging || mergeResultContent === null}>
														{merging ? 'Merging…' : 'Create merge commit'}
													</button>
												</>
											)}
									</div>
								)}
							</div>
						</section>

						<section className="section">
							<div className="section-heading"><h2>Compare commits across branches</h2></div>
							<div className="compare-controls panel cross-branch-compare">
								<label>
									Source branch
									<select value={fromBranchName} onChange={(event) => setFromBranchName(event.target.value)}>
										{branches.map((branch) => <option key={branch.id} value={branch.name}>{branch.name}</option>)}
									</select>
								</label>
								<label>
									Source commit
									<select value={fromCommitId} onChange={(event) => setFromCommitId(event.target.value)}>
										{fromCommits.map((commit) => (
											<option key={commit.id} value={commit.id}>{commit.message} · {commit.hash.trim().slice(0, 12)}</option>
										))}
									</select>
								</label>
								<label>
									Target branch
									<select value={toBranchName} onChange={(event) => setToBranchName(event.target.value)}>
										{branches.map((branch) => <option key={branch.id} value={branch.name}>{branch.name}</option>)}
									</select>
								</label>
								<label>
									Target commit
									<select value={toCommitId} onChange={(event) => setToCommitId(event.target.value)}>
										{toCommits.map((commit) => (
											<option key={commit.id} value={commit.id}>{commit.message} · {commit.hash.trim().slice(0, 12)}</option>
										))}
									</select>
								</label>
								<button type="button" onClick={() => void compareCommits()} disabled={comparing || !fromCommitId || !toCommitId}>
									{comparing ? 'Comparing…' : 'Compare'}
								</button>
							</div>
							{comparison && <CommitDiffViewer comparison={comparison} />}
						</section>
					</>
				)}
			</main>
		</div>
	);
}

function assembleMergePreview(preview, choices) {
	const lines = [];
	preview.regions.forEach((region, index) => {
		if (region.type !== 'conflict') {
			lines.push(...region.lines);
			return;
		}
		const choice = choices[index];
		if (!choice?.type) throw new Error(`Choose a resolution for conflict ${index + 1}.`);
		if (choice.type === 'OURS') lines.push(...region.ours);
		else if (choice.type === 'THEIRS') lines.push(...region.theirs);
		else if (choice.type === 'BOTH') lines.push(...region.ours, ...region.theirs);
		else if (choice.type === 'BASE') lines.push(...region.base);
		else if (choice.type === 'CUSTOM' && choice.text) lines.push(...choice.text.replace(/\r\n?/g, '\n').split('\n'));
	});
	return lines.join('\n');
}

function getMergePreviewContent(preview, choices) {
	if (!preview || preview.tooLarge || preview.status === 'UP_TO_DATE'
		|| !preview.target.headCommitId || !preview.source.headCommitId) return null;
	if (preview.clean) return preview.content;
	if (!preview.regions.some((region) => region.type === 'conflict')) return null;
	if (preview.regions.some((region, index) => region.type === 'conflict' && !choices[index]?.type)) return null;
	return assembleMergePreview(preview, choices);
}

function getBranchHistory(branch, commits) {
	if (!branch?.headCommitId) return [];
	const commitById = new Map(commits.map((commit) => [commit.id, commit]));
	const reachable = new Set();
	const pending = [branch.headCommitId];
	while (pending.length) {
		const id = pending.pop();
		if (!id || reachable.has(id)) continue;
		const commit = commitById.get(id);
		if (!commit) continue;
		reachable.add(id);
		pending.push(commit.firstParentId, commit.secondParentId);
	}
	return commits
		.filter((commit) => reachable.has(commit.id))
		.map((commit) => ({ ...commit, isInherited: commit.branchName !== branch.name }));
}

function CopyHashButton({ hash }) {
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
			setError('Clipboard access failed.');
		}
	}

	return (
		<span className="copy-hash-control">
			<button className="button-secondary" type="button" onClick={() => void copyHash()} aria-label={`Copy commit hash ${hash.trim()}`}>
				{copied ? 'Copied' : 'Copy hash'}
			</button>
			{error && <span className="copy-hash-error" role="alert">{error}</span>}
		</span>
	);
}

function CommitDiffViewer({ comparison }) {
	return (
		<div className="diff-viewer" aria-label="Commit comparison">
			<div className="diff-summary">
				<strong>{comparison.from.branchName}: {comparison.from.message}</strong>
				<span>→</span>
				<strong>{comparison.to.branchName}: {comparison.to.message}</strong>
				<span className="diff-counts">
					<span className="diff-added-count">+{comparison.addedLines}</span>
					<span className="diff-removed-count">−{comparison.removedLines}</span>
				</span>
			</div>
			<div className="diff-commits">
				<span>From <code>{comparison.from.hash.trim()}</code> <CopyHashButton hash={comparison.from.hash} /></span>
				<span>To <code>{comparison.to.hash.trim()}</code> <CopyHashButton hash={comparison.to.hash} /></span>
			</div>
			{comparison.parts.length === 0 ? (
				<p className="empty-state">The snapshots are identical.</p>
			) : (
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
			)}
		</div>
	);
}

const router = createBrowserRouter(createRoutesFromElements(
	<>
		<Route path="/login" element={<AuthForm mode="login" />} />
		<Route path="/signup" element={<AuthForm mode="signup" />} />
		<Route path="/auth/callback" element={<AuthCallback />} />
		<Route path="/verify-email" element={<VerifyEmailPage />} />
		<Route path="/forgot-password" element={<ForgotPasswordPage />} />
		<Route path="/reset-password" element={<ResetPasswordPage />} />
		<Route path="/projects" element={<ProtectedRoute><ProjectsPage /></ProtectedRoute>} />
		<Route path="/projects/:projectId" element={<ProtectedRoute><ProjectPage /></ProtectedRoute>} />
		<Route path="/projects/:projectId/documents/:documentId/branches" element={<ProtectedRoute><BranchesPage /></ProtectedRoute>} />
		<Route path="/projects/:projectId/documents/:documentId" element={<ProtectedRoute><DocumentPage /></ProtectedRoute>} />
		<Route path="*" element={<Navigate to="/projects" replace />} />
	</>,
));

export default function App() {
	return <RouterProvider router={router} />;
}
