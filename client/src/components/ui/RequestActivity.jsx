import { useSyncExternalStore } from 'react';
import { getPendingRequestCount, subscribeRequestState } from '../../services/api.js';

export default function RequestActivity() {
	const pending = useSyncExternalStore(subscribeRequestState, getPendingRequestCount, () => 0);
	if (pending === 0) return null;

	return (
		<div className="request-activity" role="progressbar" aria-label="Request in progress">
			<span />
		</div>
	);
}
