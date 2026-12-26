import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase.js';

export default function ForgotPasswordPage() {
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
