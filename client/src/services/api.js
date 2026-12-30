import { supabase } from '../lib/supabase.js';

export async function apiRequest(path, { method = 'GET', body } = {}) {
	const headers = body === undefined ? {} : { 'Content-Type': 'application/json' };
	const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
	if (sessionError) {
		await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
		const error = new Error(sessionError.message || 'Unable to read the current session.');
		error.status = 401;
		throw error;
	}
	if (sessionData.session?.access_token) {
		headers.Authorization = `Bearer ${sessionData.session.access_token}`;
	}

	let response;
	try {
		response = await fetch(path, {
			method,
			headers,
			body: body === undefined ? undefined : JSON.stringify(body),
		});
	} catch {
		throw new Error('Unable to reach the server. Check your connection and try again.');
	}

	if (response.status === 204) return null;

	let result;
	try {
		result = await response.json();
	} catch {
		throw new Error('The server returned an invalid response.');
	}
	if (!response.ok) {
		const error = new Error(result.error?.message || 'The request could not be completed.');
		error.status = response.status;
		error.body = result;
		if (response.status === 401) {
			await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
		}
		throw error;
	}
	return result;
}
