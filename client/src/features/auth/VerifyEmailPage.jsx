import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase.js';

export default function VerifyEmailPage() {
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
			setNotice('If this address has a pending account, a new confirmation email is on its way.Check you inbox and spam folder.');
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
							{sending ? 'Sending…' : 'Resend confirmation email.Check your inbox and spam folder.'}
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
