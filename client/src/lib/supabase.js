import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
	throw new Error('VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are required.');
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
	auth: {
		autoRefreshToken: true,
		detectSessionInUrl: true,
		persistSession: true,
	},
});

const passwordRecoveryKey = 'varient:password-recovery';
let passwordRecoveryActive = window.sessionStorage.getItem(passwordRecoveryKey) === 'true';

supabase.auth.onAuthStateChange((event) => {
	if (event === 'PASSWORD_RECOVERY') {
		passwordRecoveryActive = true;
		window.sessionStorage.setItem(passwordRecoveryKey, 'true');
	} else if (event === 'SIGNED_OUT') {
		passwordRecoveryActive = false;
		window.sessionStorage.removeItem(passwordRecoveryKey);
	}
});

export function hasPasswordRecoverySession() {
	return passwordRecoveryActive;
}

export function clearPasswordRecoverySession() {
	passwordRecoveryActive = false;
	window.sessionStorage.removeItem(passwordRecoveryKey);
}

export async function signOutOtherSessions() {
	return supabase.auth.signOut({ scope: 'others' });
}

export async function updatePasswordAndSignOutOtherSessions(password) {
	const { error } = await supabase.auth.updateUser({ password });
	if (error) throw error;
	const { error: signOutError } = await signOutOtherSessions();
	return { signOutError };
}
