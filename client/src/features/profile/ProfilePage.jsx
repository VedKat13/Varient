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
	const [firstName, setFirstName] = useState('');
	const [lastName, setLastName] = useState('');
	const [profileUpdateVersion, setProfileUpdateVersion] = useState('');
	const [profileStatus, setProfileStatus] = useState('loading');
	const [acknowledged, setAcknowledged] = useState(false);
	const [saving, setSaving] = useState(false);
	const [projectsError, setProjectsError] = useState('');
	const [saveError, setSaveError] = useState('');
	const [saved, setSaved] = useState(false);

	useEffect(() => {
		let active = true;
		apiRequest('/api/v1/me')
			.then(({ user: profile, profileUpdateRequired, profileUpdateVersion: version }) => {
				if (!active) return;
				setFirstName(profile.firstName ?? '');
				setLastName(profile.lastName ?? '');
				setProfileUpdateVersion(version);
				setProfileStatus(profileUpdateRequired ? 'required' : 'complete');
			})
			.catch((loadError) => {
				if (!active) return;
				setProjectsError(loadError.message);
				setProfileStatus('error');
			});
		return () => { active = false; };
	}, [user?.id]);

	useEffect(() => {
		if (profileStatus !== 'complete') return undefined;
		let active = true;
		apiRequest('/api/v1/projects')
			.then((result) => { if (active) setProjects(result.projects); })
			.catch((loadError) => { if (active) setProjectsError(loadError.message); });
		return () => { active = false; };
	}, [profileStatus]);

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

	async function completeProfileUpdate(event) {
		event.preventDefault();
		setSaving(true);
		setSaveError('');
		setSaved(false);
		try {
			const { error: updateError } = await supabase.auth.updateUser({
				data: {
					first_name: firstName.trim(),
					last_name: lastName.trim(),
					name: `${firstName.trim()} ${lastName.trim()}`,
				},
			});
			if (updateError) throw updateError;
			await apiRequest('/api/v1/profile', {
				method: 'PUT',
				body: {
					firstName: firstName.trim(),
					lastName: lastName.trim(),
					acknowledgedVersion: profileUpdateVersion,
				},
			});
			invalidateApiCache(user.id);
			setFirstName(firstName.trim());
			setLastName(lastName.trim());
			const fullName = `${firstName.trim()} ${lastName.trim()}`;
			setName(fullName);
			setSavedName(fullName);
			setProfileStatus('complete');
			setAcknowledged(false);
			setSaved(true);
		} catch (requestError) {
			setSaveError(requestError.message || 'Unable to save the required profile information.');
		} finally {
			setSaving(false);
		}
	}

	const displayName = savedName || user?.email || 'Your profile';
	const needsRequiredUpdate = profileStatus === 'required';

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

						{profileStatus === 'loading' && <p className="muted">Checking profile requirements…</p>}
						{profileStatus === 'error' && <p className="error" role="alert">{projectsError}</p>}
						{needsRequiredUpdate && (
							<section className="section profile-update-required" aria-labelledby="profile-update-title">
								<div className="section-heading">
									<h2 id="profile-update-title">Profile update required</h2>
								</div>
								<p>
									We now store first and last names separately. Add both fields and acknowledge this update
									to continue using your account.
								</p>
								<form className="stack" onSubmit={(event) => void completeProfileUpdate(event)}>
									<div className="auth-name-fields">
										<label>
											First name
											<input
												autoComplete="given-name"
												value={firstName}
												onChange={(event) => setFirstName(event.target.value)}
												required
												minLength={1}
												maxLength={50}
											/>
										</label>
										<label>
											Last name
											<input
												autoComplete="family-name"
												value={lastName}
												onChange={(event) => setLastName(event.target.value)}
												required
												minLength={1}
												maxLength={50}
											/>
										</label>
									</div>
									<label className="profile-update-acknowledgement">
										<input
											type="checkbox"
											checked={acknowledged}
											onChange={(event) => setAcknowledged(event.target.checked)}
											required
										/>
										I’ve updated my profile and acknowledge this update.
									</label>
									{saveError && <p className="error" role="alert">{saveError}</p>}
									<button type="submit" disabled={saving || !firstName.trim() || !lastName.trim() || !acknowledged}>
										{saving ? 'Saving…' : 'Save and continue'}
									</button>
								</form>
							</section>
						)}

						{profileStatus === 'complete' && (
							<>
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
					</>
				)}
			</main>
		</AppShell>
	);
}
