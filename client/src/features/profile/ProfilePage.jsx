import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import AppShell from '../../components/layout/AppShell.jsx';
import ActionIconButton from '../../components/ui/ActionIconButton.jsx';
import { useSupabaseSession } from '../../hooks/useSupabaseSession.js';
import { signOutOtherSessions, supabase, updatePasswordAndSignOutOtherSessions } from '../../lib/supabase.js';
import { apiRequest, invalidateApiCache } from '../../services/api.js';
import { downloadBlob } from '../../lib/download.js';
import PasswordInput from '../auth/PasswordInput.jsx';
import PasswordRequirements, { getPasswordIssues } from '../auth/PasswordRequirements.jsx';

export default function ProfilePage() {
	const { session } = useSupabaseSession();
	const navigate = useNavigate();
	const user = session?.user;
	const avatarInput = useRef(null);
	const [savedName, setSavedName] = useState('');
	const [name, setName] = useState('');
	const [firstName, setFirstName] = useState('');
	const [lastName, setLastName] = useState('');
	const [profileUpdateVersion, setProfileUpdateVersion] = useState('');
	const [profileStatus, setProfileStatus] = useState('loading');
	const [acknowledged, setAcknowledged] = useState(false);
	const [saving, setSaving] = useState(false);
	const [saveError, setSaveError] = useState('');
	const [saveStatus, setSaveStatus] = useState('');
	const [newPassword, setNewPassword] = useState('');
	const [confirmPassword, setConfirmPassword] = useState('');
	const [passwordSaving, setPasswordSaving] = useState(false);
	const [retryingOtherSessionSignOut, setRetryingOtherSessionSignOut] = useState(false);
	const [otherSessionSignOutRequired, setOtherSessionSignOutRequired] = useState(false);
	const [passwordError, setPasswordError] = useState('');
	const [passwordStatus, setPasswordStatus] = useState('');
	const [avatarUrl, setAvatarUrl] = useState('');
	const [avatarFailed, setAvatarFailed] = useState(false);
	const [avatarSaving, setAvatarSaving] = useState(false);
	const [avatarError, setAvatarError] = useState('');
	const [avatarStatus, setAvatarStatus] = useState('');
	const [exporting, setExporting] = useState(false);
	const [exportError, setExportError] = useState('');
	const [exportStatus, setExportStatus] = useState('');
	const [deleteConfirmation, setDeleteConfirmation] = useState('');
	const [deleteOtp, setDeleteOtp] = useState('');
	const [deleteOtpSent, setDeleteOtpSent] = useState(false);
	const [deleting, setDeleting] = useState(false);
	const [deleteError, setDeleteError] = useState('');
	const [deleteStatus, setDeleteStatus] = useState('');
	const metadataAvatarUrl = user?.user_metadata?.avatar_url ?? user?.user_metadata?.picture ?? '';

	useEffect(() => {
		let active = true;
		apiRequest('/api/v1/me')
			.then(async ({ user: profile, profileUpdateRequired, profileUpdateVersion: version }) => {
				if (!active) return;
				setFirstName(profile.firstName ?? '');
				setLastName(profile.lastName ?? '');
				if (profile.name) {
					setName(profile.name);
					setSavedName(profile.name);
				}
				setProfileUpdateVersion(version);
				setProfileStatus(profileUpdateRequired ? 'required' : 'complete');
				setAvatarUrl(metadataAvatarUrl);
				if (!profileUpdateRequired && profile.image) {
					try {
						const { avatarUrl: signedAvatarUrl } = await apiRequest('/api/v1/profile/avatar-url', { cacheResponse: false });
						if (active) setAvatarUrl(signedAvatarUrl ?? '');
					} catch (avatarLoadError) {
						if (active) setAvatarError(avatarLoadError.message || 'Unable to load the saved profile image.');
					}
				}
			})
			.catch((loadError) => {
				if (!active) return;
				setSaveError(loadError.message);
				setProfileStatus('error');
			});
		return () => { active = false; };
	}, [user?.id, metadataAvatarUrl]);

	useEffect(() => {
		const current = user?.user_metadata?.full_name
			?? user?.user_metadata?.name
			?? [user?.user_metadata?.first_name, user?.user_metadata?.last_name].filter(Boolean).join(' ')
			?? '';
		setName(current);
		setSavedName(current);
	}, [user?.id]);

	const providers = useMemo(() => {
		const configured = user?.app_metadata?.providers;
		if (Array.isArray(configured) && configured.length) return configured;
		return user?.app_metadata?.provider ? [user.app_metadata.provider] : [];
	}, [user?.app_metadata]);
	const hasPasswordLogin = providers.includes('email') || providers.length === 0;
	const initials = (savedName || user?.email || 'U')
		.trim()
		.split(/\s+/)
		.slice(0, 2)
		.map((part) => part[0]?.toUpperCase() ?? '')
		.join('');

	async function uploadAvatar(event) {
		const file = event.target.files?.[0];
		event.target.value = '';
		setAvatarError('');
		setAvatarStatus('');
		if (!file) return;
		const acceptedTypes = ['image/jpeg', 'image/png', 'image/webp'];
		if (!acceptedTypes.includes(file.type)) {
			setAvatarError('Choose a PNG, JPEG, or WebP image.');
			return;
		}
		if (file.size > 2 * 1024 * 1024) {
			setAvatarError('Profile images must be 2 MB or smaller.');
			return;
		}
		setAvatarSaving(true);
		try {
			const bucket = import.meta.env.VITE_SUPABASE_STORAGE_BUCKET || 'varient-content';
			const imagePath = `${user.id}/avatar`;
			const { error: uploadError } = await supabase.storage.from(bucket).upload(imagePath, file, {
				cacheControl: '3600',
				contentType: file.type,
				upsert: true,
			});
			if (uploadError) throw uploadError;
			const { avatarUrl: signedAvatarUrl } = await apiRequest('/api/v1/profile/avatar', {
				method: 'PUT',
				body: { imagePath },
			});
			setAvatarUrl(signedAvatarUrl);
			setAvatarFailed(false);
			window.dispatchEvent(new CustomEvent('varient:profile-avatar-updated', {
				detail: { avatarUrl: signedAvatarUrl },
			}));
			setAvatarStatus('Profile image updated.');
		} catch (uploadError) {
			setAvatarError(uploadError.message || 'Unable to upload the profile image.');
		} finally {
			setAvatarSaving(false);
		}
	}

	async function exportAccountData() {
		setExportError('');
		setExportStatus('');
		setExporting(true);
		try {
			const data = await apiRequest('/api/v1/profile/export', { cacheResponse: false });
			const date = new Date().toISOString().slice(0, 10);
			downloadBlob(`varient-data-export-${date}.json`, new Blob([JSON.stringify(data, null, 2)], {
				type: 'application/json',
			}));
			setExportStatus('Your account data has been downloaded.');
		} catch (requestError) {
			setExportError(requestError.message || 'Unable to export account data.');
		} finally {
			setExporting(false);
		}
	}

	async function deleteAccount() {
		setDeleteError('');
		setDeleting(true);
		try {
			if (!deleteOtpSent) {
				const { error: otpError } = await supabase.auth.signInWithOtp({
					email: user.email,
					options: { shouldCreateUser: false },
				});
				if (otpError) throw otpError;
				setDeleteOtpSent(true);
				setDeleteStatus(`A verification code was sent to ${user.email}.`);
				return;
			}
			const { error: verifyError } = await supabase.auth.verifyOtp({
				email: user.email,
				token: deleteOtp.trim(),
				type: 'email',
			});
			if (verifyError) throw verifyError;
			await apiRequest('/api/v1/profile', {
				method: 'DELETE',
				body: { confirmation: deleteConfirmation },
			});
			const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
			if (signOutError) throw signOutError;
			navigate('/login', { replace: true });
		} catch (requestError) {
			setDeleteError(requestError.message || 'Unable to delete your account.');
		} finally {
			setDeleting(false);
		}
	}

	async function saveProfile(event) {
		event.preventDefault();
		const fullName = name.trim();
		if (!fullName) {
			setSaveError('Display name cannot be empty.');
			setSaveStatus('');
			return;
		}
		setSaving(true);
		setSaveError('');
		setSaveStatus('');
		try {
			await apiRequest('/api/v1/profile/display-name', {
				method: 'PATCH',
				body: { name: fullName },
			});
			invalidateApiCache(user.id);
			setName(fullName);
			setSavedName(fullName);
			setSaveStatus('Profile saved.');
		} catch (requestError) {
			setSaveError(requestError.message || 'Unable to save profile.');
		} finally {
			setSaving(false);
		}
	}

	async function savePassword(event) {
		event.preventDefault();
		setPasswordError('');
		setPasswordStatus('');
		const passwordIssues = getPasswordIssues(newPassword);
		if (passwordIssues.length) {
			setPasswordError(`Password must include: ${passwordIssues.join(', ').toLowerCase()}.`);
			return;
		}
		if (newPassword !== confirmPassword) {
			setPasswordError('The passwords do not match.');
			return;
		}
		setPasswordSaving(true);
		try {
			const { signOutError } = await updatePasswordAndSignOutOtherSessions(newPassword);
			setNewPassword('');
			setConfirmPassword('');
			if (signOutError) {
				setOtherSessionSignOutRequired(true);
				setPasswordError(`Password updated, but other sessions could not be signed out: ${signOutError.message || 'Please retry.'}`);
			} else {
				setOtherSessionSignOutRequired(false);
				setPasswordStatus('Password updated. Other sessions signed out.');
			}
		} catch (requestError) {
			setPasswordError(requestError.message || 'Unable to update password.');
		} finally {
			setPasswordSaving(false);
		}
	}

	async function retrySignOutOtherSessions() {
		setRetryingOtherSessionSignOut(true);
		setPasswordError('');
		try {
			const { error: signOutError } = await signOutOtherSessions();
			if (signOutError) throw signOutError;
			setOtherSessionSignOutRequired(false);
			setPasswordStatus('Other sessions signed out.');
		} catch (requestError) {
			setPasswordError(requestError.message || 'Other sessions could not be signed out.');
		} finally {
			setRetryingOtherSessionSignOut(false);
		}
	}

	async function completeProfileUpdate(event) {
		event.preventDefault();
		setSaving(true);
		setSaveError('');
		setSaveStatus('');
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
			setSaveStatus('Profile saved.');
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
							<div className="profile-heading">
								<div className="profile-avatar" role="img" aria-label={`${displayName} profile avatar`}>
									<span aria-hidden="true">{initials}</span>
									{avatarUrl && !avatarFailed && <img src={avatarUrl} alt="" onError={() => setAvatarFailed(true)} />}
								</div>
								<div>
									<h1>Hello {displayName}!</h1>
									<p>
										{user.email}
										{user.created_at && ` · Joined ${new Date(user.created_at).toLocaleDateString()}`}
									</p>
									<button
										className="profile-save-button profile-avatar-button"
										type="button"
										onClick={() => avatarInput.current?.click()}
										disabled={avatarSaving || profileStatus !== 'complete'}
									>
										{avatarSaving ? 'Uploading…' : 'Upload profile image'}
									</button>
									<input
										ref={avatarInput}
										className="profile-file-input"
										type="file"
										accept="image/png,image/jpeg,image/webp"
										aria-label="Choose a profile image"
										tabIndex={-1}
										onChange={(event) => void uploadAvatar(event)}
									/>
									<p className="muted profile-image-hint">PNG, JPEG, or WebP; up to 2 MB.</p>
									{avatarError && <p className="error" role="alert">{avatarError}</p>}
									{avatarStatus && <p className="success" role="status">{avatarStatus}</p>}
								</div>
							</div>
						</div>

						{profileStatus === 'loading' && <p className="muted">Checking profile requirements…</p>}
						{profileStatus === 'error' && <p className="error" role="alert">{saveError}</p>}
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
											<input
												value={name}
												onChange={(event) => {
													setName(event.target.value);
													setSaveError('');
													setSaveStatus('');
												}}
												required
												maxLength={100}
												aria-describedby={saveStatus ? 'profile-save-status' : undefined}
											/>
										</label>
										{saveError && <p className="error" role="alert">{saveError}</p>}
										{saveStatus && <p id="profile-save-status" className="muted" role="status">{saveStatus}</p>}
										<button
											className="button-secondary profile-save-button"
											type="submit"
											disabled={saving || !name.trim() || name.trim() === savedName}
										>
											{saving ? 'Saving…' : 'Save changes'}
										</button>
									</form>
								</section>

								<section className="section">
									<div className="section-heading"><h2>Security</h2></div>
									<div className="profile-security-provider">
										<strong>Connected sign-in</strong>
										<span>
											{providers.length
												? providers.map((provider) => provider === 'email'
													? 'Email and password'
													: provider.charAt(0).toUpperCase() + provider.slice(1)).join(', ')
												: 'Email and password'}
										</span>
									</div>
									{hasPasswordLogin ? (
										<form className="stack profile-security-form" onSubmit={(event) => void savePassword(event)}>
											<label>
												New password
												<PasswordInput
													id="profile-new-password"
													autoComplete="new-password"
													value={newPassword}
													onChange={(event) => {
														setNewPassword(event.target.value);
														setPasswordError('');
														setPasswordStatus('');
													}}
												/>
											</label>
											<PasswordRequirements password={newPassword} />
											<label>
												Confirm new password
												<PasswordInput
													id="profile-confirm-password"
													autoComplete="new-password"
													value={confirmPassword}
													onChange={(event) => {
														setConfirmPassword(event.target.value);
														setPasswordError('');
														setPasswordStatus('');
													}}
												/>
											</label>
											{passwordError && <p className="error" role="alert">{passwordError}</p>}
											{passwordStatus && <p className="success" role="status">{passwordStatus}</p>}
											{otherSessionSignOutRequired && (
												<button className="button-secondary" type="button" onClick={() => void retrySignOutOtherSessions()} disabled={retryingOtherSessionSignOut}>
													{retryingOtherSessionSignOut ? 'Signing out other sessions…' : 'Retry signing out other sessions'}
												</button>
											)}
											<ActionIconButton
												icon="save"
												className="profile-save-button"
												label={passwordSaving ? 'Updating password' : 'Update password'}
												type="submit"
												disabled={passwordSaving || !newPassword || !confirmPassword}
											/>
										</form>
									) : (
										<p className="muted">Password changes are managed by your connected sign-in provider.</p>
									)}
									<p className="muted">Log out using the profile menu in the top bar.</p>
								</section>

								<section className="section profile-danger-zone" aria-labelledby="profile-danger-title">
									<div className="section-heading"><h2 id="profile-danger-title">Danger Zone</h2></div>
									<div className="profile-danger-action">
										<div>
											<h3>Export my data</h3>
											<p className="muted">Download your profile, projects, document and branch history, and Catch items as JSON.</p>
										</div>
										<ActionIconButton icon="download" label={exporting ? 'Preparing account export' : 'Export account data'} className="profile-save-button" onClick={() => void exportAccountData()} disabled={exporting} />
									</div>
									{exportError && <p className="error" role="alert">{exportError}</p>}
									{exportStatus && <p className="success" role="status">{exportStatus}</p>}
									<div className="profile-danger-action profile-delete-action">
										<div>
											<h3>Delete account</h3>
											<p className="muted">Permanently delete your profile, projects, document history, private files, and Catch items. This cannot be undone.</p>
										</div>
										<form className="stack" onSubmit={(event) => { event.preventDefault(); void deleteAccount(); }}>
											<label>
												Type <code>DELETE</code> to confirm
												<input
													autoComplete="off"
													value={deleteConfirmation}
													onChange={(event) => {
														setDeleteConfirmation(event.target.value);
														setDeleteError('');
													}}
													aria-describedby="profile-delete-help"
													required
												/>
											</label>
											<p id="profile-delete-help" className="muted">This action is permanent and cannot be reversed.</p>
											{deleteOtpSent && <label>
												Email verification code
												<input
													autoComplete="one-time-code"
													inputMode="numeric"
													value={deleteOtp}
													onChange={(event) => { setDeleteOtp(event.target.value); setDeleteError(''); }}
													aria-label="Email verification code"
													required
												/>
											</label>}
											{deleteStatus && <p className="success" role="status">{deleteStatus}</p>}
											{deleteError && <p className="error" role="alert">{deleteError}</p>}
											<ActionIconButton icon="delete" label={deleting ? (deleteOtpSent ? 'Verifying and deleting' : 'Sending code') : (deleteOtpSent ? 'Verify code and delete account' : 'Delete account')} className="profile-delete-button" type="submit" disabled={deleting || deleteConfirmation !== 'DELETE' || (deleteOtpSent && !deleteOtp.trim())} />
										</form>
									</div>
								</section>
							</>
						)}
					</>
				)}
			</main>
		</AppShell>
	);
}
