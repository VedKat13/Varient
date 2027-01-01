import { supabase } from '../lib/supabase.js';

const CACHE_PREFIX = 'varient:api:v1:';
const MAX_CACHED_RESPONSE_BYTES = 256 * 1024;
const cache = new Map();
const fetchStates = new Map();
const listeners = new Set();
const pendingRequests = new Map();
const cacheEpochs = new Map();
let activeRequestCount = 0;

function notifyRequestState() {
	listeners.forEach((listener) => listener());
}

export function getPendingRequestCount() {
	return activeRequestCount;
}

export function subscribeRequestState(listener) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function getApiFetchState(path, userId) {
	const key = cacheKey(path, userId);
	return fetchStates.get(key) ?? { status: 'idle', fetchedAt: null };
}

function cacheKey(path, userId) {
	return `${CACHE_PREFIX}${encodeURIComponent(userId)}:${path}`;
}

function readCachedResponse(key) {
	if (cache.has(key)) return cache.get(key);
	try {
		const serialized = localStorage.getItem(key);
		if (!serialized) return null;
		const entry = JSON.parse(serialized);
		if (entry.status !== 'success' || !Object.hasOwn(entry, 'data')) return null;
		cache.set(key, entry);
		fetchStates.set(key, { status: 'success', fetchedAt: entry.fetchedAt, source: 'cache' });
		return entry;
	} catch {
		return null;
	}
}

function writeCachedResponse(key, data) {
	const serialized = JSON.stringify({ status: 'success', fetchedAt: Date.now(), data });
	if (serialized.length > MAX_CACHED_RESPONSE_BYTES) return;
	const entry = JSON.parse(serialized);
	cache.set(key, entry);
	fetchStates.set(key, { status: 'success', fetchedAt: entry.fetchedAt, source: 'network' });
	try {
		localStorage.setItem(key, serialized);
	} catch {
		try {
			const oldEntries = [];
			for (let index = 0; index < localStorage.length; index += 1) {
				const oldKey = localStorage.key(index);
				if (!oldKey?.startsWith(CACHE_PREFIX) || oldKey === key) continue;
				const oldEntry = JSON.parse(localStorage.getItem(oldKey) || 'null');
				oldEntries.push({ key: oldKey, fetchedAt: oldEntry?.fetchedAt ?? 0 });
			}
			oldEntries.sort((a, b) => a.fetchedAt - b.fetchedAt);
			for (const oldEntry of oldEntries) {
				localStorage.removeItem(oldEntry.key);
				try {
					localStorage.setItem(key, serialized);
					break;
				} catch {}
			}
		} catch {
			// Keep the in-memory cache when browser storage is unavailable.
		}
	}
}

function clearUserCache(userId) {
	const prefix = `${CACHE_PREFIX}${encodeURIComponent(userId)}:`;
	cacheEpochs.set(userId, (cacheEpochs.get(userId) ?? 0) + 1);
	for (const key of cache.keys()) {
		if (key.startsWith(prefix)) cache.delete(key);
	}
	for (const key of fetchStates.keys()) {
		if (key.startsWith(prefix)) fetchStates.delete(key);
	}
	try {
		for (let index = localStorage.length - 1; index >= 0; index -= 1) {
			const key = localStorage.key(index);
			if (key?.startsWith(prefix)) localStorage.removeItem(key);
		}
	} catch {
		// Storage can be disabled by browser policy.
	}
}

export function invalidateApiCache(userId) {
	if (userId) clearUserCache(userId);
}

if (typeof window !== 'undefined') {
	window.addEventListener('storage', (event) => {
		if (event.key?.startsWith(CACHE_PREFIX)) {
			let userKey = event.key.slice(CACHE_PREFIX.length).split(':', 1)[0];
			try { userKey = decodeURIComponent(userKey); } catch {}
			cacheEpochs.set(userKey, (cacheEpochs.get(userKey) ?? 0) + 1);
			cache.delete(event.key);
			fetchStates.delete(event.key);
		}
	});
}

function startRequest(key, method) {
	activeRequestCount += 1;
	fetchStates.set(key, { status: 'loading', startedAt: Date.now(), method });
	notifyRequestState();
}

function finishRequest(key, state) {
	activeRequestCount = Math.max(0, activeRequestCount - 1);
	fetchStates.set(key, state);
	notifyRequestState();
}

function logLatency(method, path, duration, response) {
	if (duration < 1000) return;
	const timing = response?.headers?.get('server-timing') || 'unavailable';
	console.warn(`[api latency] ${method} ${path}: ${duration.toFixed(0)}ms total; server timing: ${timing}`);
}

export async function apiRequest(path, { method = 'GET', body, cacheResponse = true } = {}) {
	const normalizedMethod = method.toUpperCase();
	let sessionData;
	try {
		const { data, error: sessionError } = await supabase.auth.getSession();
		if (sessionError) throw sessionError;
		sessionData = data;
	} catch (sessionError) {
		await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
		const error = new Error(sessionError.message || 'Unable to read the current session.');
		error.status = 401;
		throw error;
	}

	const userId = sessionData.session?.user?.id;
	const key = userId ? cacheKey(path, userId) : null;
	const cacheableGet = cacheResponse && normalizedMethod === 'GET' && key && !path.startsWith('/api/v1/me');
	if (cacheableGet) {
		const cached = readCachedResponse(key);
		if (cached) return cached.data;
		if (pendingRequests.has(key)) return pendingRequests.get(key);
	}

	const headers = body === undefined ? {} : { 'Content-Type': 'application/json' };
	if (sessionData.session?.access_token) {
		headers.Authorization = `Bearer ${sessionData.session.access_token}`;
	}

	const stateKey = normalizedMethod === 'GET' && key
		? key
		: `${normalizedMethod}:${key ?? path}`;
	const requestEpoch = userId ? cacheEpochs.get(userId) ?? 0 : 0;
	startRequest(stateKey, normalizedMethod);
	const startedAt = performance.now();
	let latencyResponse;
	const requestPromise = (async () => {
		let response;
		try {
			response = await fetch(path, {
				method: normalizedMethod,
				headers,
				body: body === undefined ? undefined : JSON.stringify(body),
				cache: 'no-store',
			});
			latencyResponse = response;
		} catch {
			throw new Error('Unable to reach the server. Check your connection and try again.');
		}

		if (response.status === 204) {
			if (userId && isWriteMethod(normalizedMethod, path)) clearUserCache(userId);
			return null;
		}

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
				if (userId) clearUserCache(userId);
				await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
			}
			throw error;
		}

		if (cacheableGet && (cacheEpochs.get(userId) ?? 0) === requestEpoch) {
			writeCachedResponse(key, result);
		} else if (userId && isWriteMethod(normalizedMethod, path)) {
			clearUserCache(userId);
		}
		return result;
	})();

	if (cacheableGet) pendingRequests.set(key, requestPromise);
	try {
		const result = await requestPromise;
		const duration = performance.now() - startedAt;
		logLatency(normalizedMethod, path, duration, latencyResponse);
		finishRequest(stateKey, {
			status: 'success',
			fetchedAt: Date.now(),
			durationMs: duration,
			source: 'network',
		});
		return result;
	} catch (error) {
		logLatency(normalizedMethod, path, performance.now() - startedAt, latencyResponse);
		finishRequest(stateKey, { status: 'error', finishedAt: Date.now(), error: error.message });
		throw error;
	} finally {
		if (cacheableGet) pendingRequests.delete(key);
	}
}

function isWriteMethod(method, path) {
	return !['GET', 'HEAD', 'OPTIONS'].includes(method) && !path.endsWith('/merge-preview');
}
