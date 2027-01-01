import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useSupabaseSession } from '../../hooks/useSupabaseSession.js';
import { apiRequest } from '../../services/api.js';

export default function ProtectedRoute({ children, allowProfileUpdate = false }) {
	const { session, isPending, error } = useSupabaseSession();
	const [profileStatus, setProfileStatus] = useState('checking');
	const [profileError, setProfileError] = useState('');

	useEffect(() => {
		if (!session || allowProfileUpdate) {
			setProfileStatus('complete');
			return undefined;
		}
		let active = true;
		apiRequest('/api/v1/me')
			.then((result) => {
				if (active) setProfileStatus(result.profileUpdateRequired ? 'required' : 'complete');
			})
			.catch((requestError) => {
				if (!active) return;
				if (requestError.status === 401) {
					setProfileStatus('complete');
					return;
				}
				setProfileError(requestError.message || 'Unable to verify profile requirements.');
				setProfileStatus('error');
			});
		return () => { active = false; };
	}, [session, allowProfileUpdate]);

	if (isPending) return <main className="centered"><p>Checking your session…</p></main>;
	if (error && !session) return <Navigate to="/login" replace />;
	if (error) return <main className="centered"><p className="error" role="alert">{error.message}</p></main>;
	if (!session) return <Navigate to="/login" replace />;
	if (!session.user.email_confirmed_at) {
		return <Navigate to={`/verify-email?email=${encodeURIComponent(session.user.email ?? '')}`} replace />;
	}
	if (!allowProfileUpdate && profileStatus === 'checking') {
		return <main className="centered"><p>Checking your profile…</p></main>;
	}
	if (!allowProfileUpdate && profileStatus === 'error') {
		return <main className="centered"><p className="error" role="alert">{profileError}</p></main>;
	}
	if (!allowProfileUpdate && profileStatus === 'required') {
		return <Navigate to="/profile" replace />;
	}
	return children;
}
