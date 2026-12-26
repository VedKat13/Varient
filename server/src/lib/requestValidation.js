import { validationError, versionRequiredError } from './httpError.js';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateUuidParam(parameter) {
	return (request, _response, next, value) => {
		if (!uuidPattern.test(value)) {
			next(validationError(`${parameter} must be a valid UUID.`));
			return;
		}
		next();
	};
}

export function requireObjectBody(body) {
	if (!body || typeof body !== 'object' || Array.isArray(body)) {
		throw validationError('Request body must be a JSON object.');
	}
	return body;
}

export function validateAllowedFields(body, allowedFields) {
	const unexpectedField = Object.keys(body).find((field) => !allowedFields.includes(field));
	if (unexpectedField) {
		throw validationError(`Unexpected field: ${unexpectedField}.`);
	}
}

export function validateName(value, label) {
	if (typeof value !== 'string') {
		throw validationError(`${label} must be a string.`);
	}

	const name = value.trim();
	if (!name || name.length > 100) {
		throw validationError(`${label} must be 1-100 characters.`);
	}
	return name;
}

export function parseExpectedUpdatedAt(value) {
	if (typeof value !== 'string') throw versionRequiredError();
	const timestamp = new Date(value);
	if (Number.isNaN(timestamp.getTime()) || timestamp.toISOString() !== value) {
		throw validationError('expectedUpdatedAt must be a valid ISO timestamp.');
	}
	return timestamp;
}
