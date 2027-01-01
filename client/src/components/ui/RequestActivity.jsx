import { useSyncExternalStore } from 'react';
import { getPendingRequestCount, subscribeRequestState } from '../../services/api.js';

export default function RequestActivity() {
	const pending = useSyncExternalStore(subscribeRequestState, getPendingRequestCount, () => 0);
	if (pending === 0) return null;

	return (
		<div className="request-activity" role="status" aria-live="polite" aria-label={`${pending} request${pending === 1 ? '' : 's'} in progress`}>
			<span className="request-activity-spinner" aria-hidden="true" />
			<span className="request-activity-label">Working…</span>
		</div>
	);
}
