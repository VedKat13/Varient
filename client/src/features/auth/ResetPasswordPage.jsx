import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useSupabaseSession } from '../../hooks/useSupabaseSession.js';
import { clearPasswordRecoverySession, hasPasswordRecoverySession, supabase } from '../../lib/supabase.js';
import PasswordInput from './PasswordInput.jsx';
import PasswordRequirements, { getPasswordIssues } from './PasswordRequirements.jsx';

export default function ResetPasswordPage() {
	const navigate = useNavigate();
	const { session, isPending, error: sessionError, event } = useSupabaseSession();
	const [recoveryReady, setRecoveryReady] = useState(hasPasswordRecoverySession);
	const [password, setPassword] = useState('');
	const [confirmPassword, setConfirmPassword] = useState('');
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
		const passwordIssues = getPasswordIssues(password);
		if (passwordIssues.length) {
			setError(`Password must include: ${passwordIssues.join(', ').toLowerCase()}.`);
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
						<PasswordInput
							id="new-password"
							autoComplete="new-password"
							value={password}
							onChange={(event) => setPassword(event.target.value)}
						/>
					</label>
					<PasswordRequirements password={password} />
					<label>
						Confirm new password
						<PasswordInput
							id="confirm-new-password"
							autoComplete="new-password"
							value={confirmPassword}
							onChange={(event) => setConfirmPassword(event.target.value)}
						/>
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
