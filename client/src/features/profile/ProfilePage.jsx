import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AppShell from '../../components/layout/AppShell.jsx';
import { useSupabaseSession } from '../../hooks/useSupabaseSession.js';
import { formatRelativeTime } from '../../lib/formatTime.js';
import { supabase } from '../../lib/supabase.js';
import { apiRequest, invalidateApiCache } from '../../services/api.js';

export default function ProfilePage() {
	const { session } = useSupabaseSession();
	const user = session?.user;
	const [savedName, setSavedName] = useState('');
	const [projects, setProjects] = useState([]);
	const [name, setName] = useState('');
	const [saving, setSaving] = useState(false);
	const [projectsError, setProjectsError] = useState('');
	const [saveError, setSaveError] = useState('');
	const [saved, setSaved] = useState(false);

	useEffect(() => {
		let active = true;
		apiRequest('/api/v1/projects')
			.then((result) => { if (active) setProjects(result.projects); })
			.catch((loadError) => { if (active) setProjectsError(loadError.message); });
		return () => { active = false; };
	}, []);

	useEffect(() => {
		const current = user?.user_metadata?.full_name ?? user?.user_metadata?.name ?? '';
		setName(current);
		setSavedName(current);
	}, [user?.id]);

	async function saveProfile(event) {
		event.preventDefault();
		setSaving(true);
		setSaveError('');
		setSaved(false);
		try {
			const fullName = name.trim();
			const { error: updateError } = await supabase.auth.updateUser({ data: { full_name: fullName } });
			if (updateError) throw updateError;
			invalidateApiCache(user.id);
			setName(fullName);
			setSavedName(fullName);
			setSaved(true);
		} catch (requestError) {
			setSaveError(requestError.message);
		} finally {
			setSaving(false);
		}
	}

	const displayName = savedName || user?.email || 'Your profile';

	return (
		<AppShell breadcrumbs={[{ label: 'Projects', to: '/projects' }, { label: 'Profile' }]}>
			<main className="page-body">
				{!user ? (
					<p className="muted">Loading profile…</p>
				) : (
					<>
						<div className="page-intro">
							<div>
								<h1>Hello {displayName}!</h1>
								<p>
									{user.email}
									{user.created_at && ` · Joined ${new Date(user.created_at).toLocaleDateString()}`}
								</p>
							</div>
						</div>

						<section className="section">
							<div className="section-heading"><h2>Account</h2></div>
							<form className="stack" onSubmit={(event) => void saveProfile(event)}>
								<label>
									Display name
									<input value={name} onChange={(event) => { setName(event.target.value); setSaved(false); }} required maxLength={100} />
								</label>
								{saveError && <p className="error" role="alert">{saveError}</p>}
								{saved && <p className="muted" role="status">Profile saved.</p>}
								<button type="submit" disabled={saving || !name.trim() || name.trim() === savedName}>
									{saving ? 'Saving…' : 'Save changes'}
								</button>
							</form>
						</section>

						<section className="section">
							<div className="section-heading">
								<h2>Your projects</h2>
								<span className="hash-chip">{projects.length}</span>
							</div>
							{projectsError ? (
								<p className="error" role="alert">{projectsError}</p>
							) : projects.length === 0 ? (
								<p className="empty-state">No projects yet.</p>
							) : (
								<ul className="card-list">
									{projects.map((project) => (
										<li className="list-card" key={project.id}>
											<Link className="list-card-link" to={`/projects/${project.id}`}>
												<strong>{project.name}</strong>
												<span className="muted">Updated {formatRelativeTime(project.updatedAt)}</span>
											</Link>
										</li>
									))}
								</ul>
							)}
						</section>
					</>
				)}
			</main>
		</AppShell>
	);
}
