import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useSupabaseSession } from '../../hooks/useSupabaseSession.js';
import { supabase } from '../../lib/supabase.js';
import { apiRequest } from '../../services/api.js';
import { ActionIcon } from '../ui/ActionIconButton.jsx';
import TopBar from './TopBar.jsx';
import PwaInstallInstructions from './PwaInstallControl.jsx';

export default function AppShell({
	projectId,
	documentId,
	branchName = 'main',
	historyCount,
	breadcrumbs = [],
	branchMenu = null,
	topBarActions = null,
	topBarStatus = null,
	topBarStatusLabel = '',
	solidBackground = false,
	focusMode = false,
	children,
}) {
	const { session } = useSupabaseSession();
	const navigate = useNavigate();
	const location = useLocation();
	const showTrash = location.pathname === '/projects'
		&& new URLSearchParams(location.search).get('view') === 'trash';
	const [projects, setProjects] = useState([]);
	const [sidebarOpen, setSidebarOpen] = useState(false);
	const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
	const [signingOut, setSigningOut] = useState(false);
	const [signOutError, setSignOutError] = useState('');
	const [online, setOnline] = useState(() => navigator.onLine);
	const [profileAvatarUrl, setProfileAvatarUrl] = useState(
		session?.user?.user_metadata?.avatar_url ?? session?.user?.user_metadata?.picture ?? '',
	);
	const profileName = session?.user?.user_metadata?.full_name
		?? session?.user?.user_metadata?.name
		?? session?.user?.name
		?? session?.user?.email
		?? '';
	const profileInitials = profileName.trim().split(/\s+/).slice(0, 2)
		.map((part) => part[0]?.toUpperCase() ?? '').join('');

	useEffect(() => {
		setProfileAvatarUrl(
			session?.user?.user_metadata?.avatar_url
				?? session?.user?.user_metadata?.picture
				?? '',
		);
	}, [session?.user?.id, session?.user?.user_metadata?.avatar_url, session?.user?.user_metadata?.picture]);

	useEffect(() => {
		let active = true;
		if (!session?.user?.id) return () => { active = false; };
		apiRequest('/api/v1/me')
			.then(async ({ user: profile }) => {
				if (!active || !profile.image) return;
				const { avatarUrl } = await apiRequest('/api/v1/profile/avatar-url', { cacheResponse: false });
				if (active && avatarUrl) setProfileAvatarUrl(avatarUrl);
			})
			.catch(() => {
				// Keep the auth-provider picture or initials if the app avatar is unavailable.
			});
		return () => { active = false; };
	}, [session?.user?.id]);

	useEffect(() => {
		const updateAvatar = (event) => {
			if (typeof event.detail?.avatarUrl === 'string') setProfileAvatarUrl(event.detail.avatarUrl);
		};
		window.addEventListener('varient:profile-avatar-updated', updateAvatar);
		return () => window.removeEventListener('varient:profile-avatar-updated', updateAvatar);
	}, []);

	useEffect(() => {
		const markOnline = () => setOnline(true);
		const markOffline = () => setOnline(false);
		window.addEventListener('online', markOnline);
		window.addEventListener('offline', markOffline);
		return () => {
			window.removeEventListener('online', markOnline);
			window.removeEventListener('offline', markOffline);
		};
	}, []);

	useEffect(() => {
		let active = true;
		apiRequest('/api/v1/projects')
			.then(({ projects: result }) => {
				if (active) setProjects(result);
			})
			.catch(() => {
				// Sidebar list is secondary navigation; primary view reports load errors.
			});
		return () => { active = false; };
	}, [projectId]);

	async function signOut() {
		setSigningOut(true);
		setSignOutError('');
		try {
			const { error } = await supabase.auth.signOut();
			if (error) throw new Error(error.message || 'Unable to sign out.');
			navigate('/login', { replace: true });
		} catch (error) {
			setSignOutError(error.message || 'Unable to sign out.');
			setSigningOut(false);
		}
	}

	const docBase = projectId && documentId
		? `/projects/${projectId}/documents/${documentId}`
		: null;
	const branchQuery = branchName && branchName !== 'main'
		? `?branch=${encodeURIComponent(branchName)}`
		: '';

	return (
		<div className={`app-shell${sidebarOpen ? ' sidebar-open' : ''}${sidebarCollapsed ? ' sidebar-collapsed' : ''}${solidBackground ? ' app-shell--editor' : ''}${focusMode ? ' app-shell--focus-mode' : ''}`}>
			<div className="sidebar-backdrop" onClick={() => setSidebarOpen(false)} aria-hidden="true" />
			<aside className="app-sidebar" aria-label="Workspace navigation">
				<div className="sidebar-brand">
					<Link className="brand-wordmark" to="/projects" onClick={() => setSidebarOpen(false)}>
						<span className="brand-mark" aria-hidden="true" />
						<span className="sidebar-brand-name">Varient</span>
					</Link>
					<button
						className="btn-flat sidebar-toggle"
						type="button"
						onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
						aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
						title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
					>
						<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
							<rect x="3.5" y="4" width="17" height="16" rx="2" />
							<path d="M9 4v16m4-11 2.5 3L13 15" strokeLinecap="round" strokeLinejoin="round" />
						</svg>
					</button>
					<button
						className="btn-flat sidebar-toggle sidebar-close"
						type="button"
						onClick={() => setSidebarOpen(false)}
						aria-label="Collapse sidebar"
						title="Collapse sidebar"
					>
						<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
							<rect x="3.5" y="4" width="17" height="16" rx="2" />
							<path d="M9 4v16m4-11 2.5 3L13 15" strokeLinecap="round" strokeLinejoin="round" />
						</svg>
					</button>
				</div>
				<nav className="sidebar-rail-actions" aria-label="Project tools">
					<Link
						className={`sidebar-trash-button${showTrash ? ' is-active' : ''}`}
						to={showTrash ? '/projects' : '/projects?view=trash'}
						aria-label={showTrash ? 'Return to projects' : 'Open Trash'}
						title={showTrash ? 'Return to projects' : 'Open Trash'}
						onClick={() => setSidebarOpen(false)}
					>
						<ActionIcon icon={showTrash ? 'back' : 'trash'} />
						<span>{showTrash ? 'Back to projects' : 'Trash'}</span>
					</Link>
				</nav>
				<nav className="sidebar-help-links" aria-label="Help">
					<NavLink
						to="/help"
						className={({ isActive }) => `sidebar-help-link${isActive ? ' is-active' : ''}`}
						aria-label="How to use"
						title="How to use"
						onClick={() => setSidebarOpen(false)}
					>
						<ActionIcon icon="help" />
						<span>How to use</span>
					</NavLink>
				</nav>

				{docBase && (
					<nav className="sidebar-section" aria-label="Document sections">
						<div className="sidebar-label">Document</div>
						<NavLink
							end
							to={`${docBase}${branchQuery}`}
							className={({ isActive }) => `sidebar-link${isActive ? ' is-active' : ''}`}
							onClick={() => setSidebarOpen(false)}
						>
							<span>Write</span>
						</NavLink>
						<NavLink
							to={`${docBase}/history${branchQuery}`}
							className={({ isActive }) => `sidebar-link${isActive ? ' is-active' : ''}`}
							onClick={() => setSidebarOpen(false)}
						>
							<span>History</span>
							{typeof historyCount === 'number' && <span className="sidebar-badge">{historyCount}</span>}
						</NavLink>
						<NavLink
							to={`${docBase}/compare${branchQuery}`}
							className={({ isActive }) => `sidebar-link${isActive ? ' is-active' : ''}`}
							onClick={() => setSidebarOpen(false)}
						>
							<span>Compare</span>
						</NavLink>
						<NavLink
							to={`${docBase}/merge${branchQuery}`}
							className={({ isActive }) => `sidebar-link${isActive ? ' is-active' : ''}`}
							onClick={() => setSidebarOpen(false)}
						>
							<span>Merge</span>
						</NavLink>
						<NavLink
							to={`${docBase}/branches${branchQuery}`}
							className={({ isActive }) => `sidebar-link${isActive ? ' is-active' : ''}`}
							onClick={() => setSidebarOpen(false)}
						>
							<span>Branches</span>
						</NavLink>
					</nav>
				)}

				<nav className="sidebar-section" aria-label="Projects">
					<div className="sidebar-label">Projects</div>
					<NavLink
						end
						to="/projects"
						className={({ isActive }) => `sidebar-link${isActive ? ' is-active' : ''}`}
						onClick={() => setSidebarOpen(false)}
					>
						<span>All projects</span>
					</NavLink>
					{projects.map((project) => (
						<Link
							key={project.id}
							to={`/projects/${project.id}`}
							className={`sidebar-link${project.id === projectId && !docBase ? ' is-active' : ''}`}
							onClick={() => setSidebarOpen(false)}
						>
							<span>{project.name}</span>
						</Link>
					))}
				</nav>

				<div className="sidebar-footer">
					<PwaInstallInstructions />
					<div className="sidebar-email">{session?.user?.name}</div>
				</div>
			</aside>

			<div className={`app-main${solidBackground ? ' app-main--solid' : ' app-main--grid'}`}>
				<TopBar
					breadcrumbs={breadcrumbs}
					branchMenu={branchMenu}
					actions={topBarActions}
					status={topBarStatus}
					statusLabel={topBarStatusLabel}
					onOpenSidebar={() => setSidebarOpen(true)}
					onSignOut={() => void signOut()}
					signingOut={signingOut}
					signOutError={signOutError}
					profileAvatarUrl={profileAvatarUrl}
					profileInitials={profileInitials}
				/>
				{!online && (
					<div className="offline-banner" role="status">
						You’re offline. Catch and server changes need a connection; reconnect to sync.
					</div>
				)}
				{children}
			</div>
		</div>
	);
}
