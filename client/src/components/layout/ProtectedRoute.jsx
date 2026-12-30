import { Navigate } from 'react-router-dom';
import { useSupabaseSession } from '../../hooks/useSupabaseSession.js';

export default function ProtectedRoute({ children }) {
	const { session, isPending, error } = useSupabaseSession();
	if (isPending) return <main className="centered"><p>Checking your session…</p></main>;
	if (error && !session) return <Navigate to="/login" replace />;
	if (error) return <main className="centered"><p className="error" role="alert">{error.message}</p></main>;
	if (!session) return <Navigate to="/login" replace />;
	if (!session.user.email_confirmed_at) {
		return <Navigate to={`/verify-email?email=${encodeURIComponent(session.user.email ?? '')}`} replace />;
	}
	return children;
}
