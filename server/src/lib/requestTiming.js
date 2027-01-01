import { AsyncLocalStorage } from 'node:async_hooks';
import { performance } from 'node:perf_hooks';

const requestContext = new AsyncLocalStorage();

export function recordDatabaseQuery(durationMs) {
	const context = requestContext.getStore();
	if (!context) return;
	context.dbMs += Number(durationMs) || 0;
	context.dbQueries += 1;
}

export function recordExternalTiming(name, durationMs) {
	const context = requestContext.getStore();
	if (!context) return;
	context.externalMs[name] = (context.externalMs[name] ?? 0) + (Number(durationMs) || 0);
}

export function requestTimingMiddleware(request, response, next) {
	const context = { startedAt: performance.now(), dbMs: 0, dbQueries: 0, externalMs: {} };
	requestContext.run(context, () => {
		const originalEnd = response.end;
		response.end = function endWithTiming(...args) {
			if (!this.headersSent) {
				const serverMs = performance.now() - context.startedAt;
				this.setHeader(
					'Server-Timing',
					`app;dur=${serverMs.toFixed(1)}, db;dur=${context.dbMs.toFixed(1)}, storage;dur=${(context.externalMs.storage ?? 0).toFixed(1)}, redis;dur=${(context.externalMs.redis ?? 0).toFixed(1)}`,
				);
			}
			return originalEnd.apply(this, args);
		};

		response.on('finish', () => {
			const serverMs = performance.now() - context.startedAt;
			const path = request.route?.path
				? `${request.baseUrl}${request.route.path}`
				: request.path;
			console.info(JSON.stringify({
				type: 'request_timing',
				method: request.method,
				path,
				status: response.statusCode,
				serverMs: Number(serverMs.toFixed(1)),
				dbMs: Number(context.dbMs.toFixed(1)),
				dbQueries: context.dbQueries,
				storageMs: Number((context.externalMs.storage ?? 0).toFixed(1)),
				redisMs: Number((context.externalMs.redis ?? 0).toFixed(1)),
			}));
		});
		next();
	});
}
