import { useEffect, useState } from 'react';
import {
	BrowserRouter,
	Navigate,
	Route,
	Routes,
	Link,
	useNavigate,
} from 'react-router-dom';
import { authClient } from './lib/auth-client.js';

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
		<main>
			<h1>{isSignup ? 'Create account' : 'Sign in'}</h1>
			<form onSubmit={handleSubmit}>
				{isSignup && (
					<label>
						Name
						<input value={name} onChange={(event) => setName(event.target.value)} required />
					</label>
				)}
				<label>
					Email
					<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
				</label>
				<label>
					Password
					<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} required />
				</label>
				{error && <p role="alert">{error}</p>}
				<button type="submit" disabled={submitting}>{submitting ? 'Please wait…' : isSignup ? 'Create account' : 'Sign in'}</button>
			</form>
			<p>
				{isSignup ? 'Already have an account?' : 'New to Varient?'}{' '}
				<Link to={isSignup ? '/login' : '/signup'}>{isSignup ? 'Sign in' : 'Create account'}</Link>
			</p>
		</main>
	);
}

function ProtectedRoute({ children }) {
	const { data: session, isPending } = authClient.useSession();

	if (isPending) return <main>Loading…</main>;
	if (!session) return <Navigate to="/login" replace />;
	return children;
}

function ProjectsPage() {
	const { data: session } = authClient.useSession();
	const [projects, setProjects] = useState([]);
	const [name, setName] = useState('');
	const [error, setError] = useState('');
	const [loading, setLoading] = useState(true);

	async function loadProjects() {
		setLoading(true);
		setError('');
		try {
			const response = await fetch('/api/v1/projects', { credentials: 'include' });
			const body = await response.json();
			if (!response.ok) throw new Error(body.error?.message || 'Unable to load projects.');
			setProjects(body.projects);
		} catch (loadError) {
			setError(loadError.message);
		} finally {
			setLoading(false);
		}
	}

	useEffect(() => {
		loadProjects();
	}, []);

	async function createProject(event) {
		event.preventDefault();
		setError('');
		try {
			const response = await fetch('/api/v1/projects', {
				method: 'POST',
				credentials: 'include',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ name }),
			});
			const body = await response.json();
			if (!response.ok) throw new Error(body.error?.message || 'Unable to create project.');
			setName('');
			setProjects((current) => [body.project, ...current]);
		} catch (createError) {
			setError(createError.message);
		}
	}

	async function logout() {
		await authClient.signOut();
		window.location.assign('/login');
	}

	return (
		<main>
			<header>
				<h1>Projects</h1>
				<p>{session?.user?.email}</p>
				<button type="button" onClick={logout}>Sign out</button>
			</header>
			<form onSubmit={createProject}>
				<label>
					Project name
					<input value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} />
				</label>
				<button type="submit">Create project</button>
			</form>
			{error && <p role="alert">{error}</p>}
			{loading ? <p>Loading…</p> : (
				<ul>
					{projects.map((project) => <li key={project.id}>{project.name}</li>)}
				</ul>
			)}
		</main>
	);
}

export default function App() {
	return (
		<BrowserRouter>
			<Routes>
				<Route path="/login" element={<AuthForm mode="login" />} />
				<Route path="/signup" element={<AuthForm mode="signup" />} />
				<Route
					path="/projects"
					element={<ProtectedRoute><ProjectsPage /></ProtectedRoute>}
				/>
				<Route path="*" element={<Navigate to="/projects" replace />} />
			</Routes>
		</BrowserRouter>
	);
}
