import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.js';

export function useSupabaseSession() {
	const [authState, setAuthState] = useState({ session: null, isPending: true, error: null, event: null });

	useEffect(() => {
		let active = true;
		const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
			if (active) setAuthState({ session, isPending: false, error: null, event });
		});
		supabase.auth.getSession()
			.then(({ data, error }) => {
				if (active) setAuthState((current) => ({ ...current, session: data.session, isPending: false, error }));
			})
			.catch((error) => {
				if (active) setAuthState((current) => ({ ...current, session: null, isPending: false, error }));
			});
		return () => {
			active = false;
			subscription.unsubscribe();
		};
	}, []);

	return authState;
}
