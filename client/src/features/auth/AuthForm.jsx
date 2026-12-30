import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useSupabaseSession } from '../../hooks/useSupabaseSession.js';
import { supabase } from '../../lib/supabase.js';
import DocumentBranchStory from '../../components/DocumentBranchStory.jsx';

export default function AuthForm({ mode }) {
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
					setNotice(`Check ${email} for the confirmation email to finish creating your account.Check your spam folder if you don't see it.`);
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
			<DocumentBranchStory />
			<section className="panel auth-panel">
				<Link className="brand-wordmark" to="/projects">
					<span className="brand-mark" aria-hidden="true" />
					<span>Varient</span>
				</Link>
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
