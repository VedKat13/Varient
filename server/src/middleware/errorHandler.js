import { HttpError } from '../lib/httpError.js';

export function errorHandler(error, _request, response, _next) {
	if (error instanceof HttpError) {
		response.status(error.status).json({
			error: {
				code: error.code,
				message: error.message,
				...error.details,
			},
		});
		return;
	}

	if (error?.code === 'P2002') {
		response.status(409).json({
			error: { code: 'NAME_TAKEN', message: 'A record with this name already exists.' },
		});
		return;
	}

	if (error?.type === 'entity.parse.failed') {
		response.status(400).json({
			error: { code: 'INVALID_JSON', message: 'Request body must contain valid JSON.' },
		});
		return;
	}

	if (error?.status === 413) {
		response.status(413).json({
			error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body exceeds the 1 MB limit.' },
		});
		return;
	}

	console.error(error);
	response.status(500).json({
		error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' },
	});
}
