import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useSupabaseSession } from '../../hooks/useSupabaseSession.js';
import { supabase } from '../../lib/supabase.js';

export default function AppHeader({ title, backTo, backLabel }) {
	const { session } = useSupabaseSession();
	const navigate = useNavigate();
	const [signingOut, setSigningOut] = useState(false);
	const [error, setError] = useState('');

	async function signOut() {
		setSigningOut(true);
		setError('');
		try {
			const { error: signOutError } = await supabase.auth.signOut();
			if (signOutError) throw new Error(signOutError.message || 'Unable to sign out.');
			navigate('/login', { replace: true });
		} catch (signOutError) {
			setError(signOutError.message || 'Unable to sign out.');
			setSigningOut(false);
		}
	}

	return (
		<>
			<header className="app-header">
				<div className="header-title">
					<Link className="brand" to="/projects">Varient</Link>
					{backTo && <Link className="back-link" to={backTo}>{backLabel}</Link>}
					<h1>{title}</h1>
				</div>
				<div className="account-actions">
					<Link className="muted" to="/profile">{session?.user?.email}</Link>
					<button className="button-secondary" type="button" onClick={signOut} disabled={signingOut}>
						{signingOut ? 'Signing out…' : 'Sign out'}
					</button>
				</div>
			</header>
			{error && <p className="error page-error" role="alert">{error}</p>}
		</>
	);
}
