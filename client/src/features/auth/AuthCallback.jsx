import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useSupabaseSession } from '../../hooks/useSupabaseSession.js';

export default function AuthCallback() {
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
